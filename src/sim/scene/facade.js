// 파사드 셰이더: PBR(Standard) 재질에 층·창·커튼월·발코니 무늬를 그린다 (텍스처 없이 미터 단위 좌표로 계산).
// 유리 부분은 거칠기를 낮추고 금속성을 조금 주어 하늘이 비친다.
// 멀리서 보면 무늬가 평균색으로 자연스럽게 바뀌어 깜빡임(모아레)이 없다.
import * as THREE from 'three';

// 무늬 번호
export const PAT = { none: 0, res: 1, curtain: 2, store: 3, punched: 4, louvre: 5, house: 6, ind: 7 };

// 모든 파사드 재질이 함께 쓰는 값 (테마가 바뀌면 여기만 고친다)
export const FACADE_U = {
  uGlass: { value: new THREE.Color(0x8fa3ae) },
  uGlassP: { value: new THREE.Color(0x4f7088) }, // 계획 건물 유리 (주변보다 짙고 푸르게)
  uFilm: { value: new THREE.Color(0x8fc7c0) },
  uInterior: { value: new THREE.Color(0xf1ead9) },
  uLit: { value: new THREE.Color(0xffcf8a) },
  uNight: { value: 0 },
  uFrame: { value: new THREE.Color(0x4a4d50) },
};

const GLSL = /* glsl */`
uniform vec3 uGlass; uniform vec3 uGlassP; uniform vec3 uFilm; uniform vec3 uInterior; uniform vec3 uLit; uniform float uNight; uniform vec3 uFrame;
float fbox(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
float fh21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// m: 파사드 좌표(m, x 가로 · y 높이), pat 무늬, fh 층고, sd 건물 난수, fw 화소당 m
// 반환 x 유리, y 불 켜짐, z 슬래브·띠, w 스팬드럴(불투명 유리)
vec4 facadeMask(vec2 m, float pat, float fh, float sd, vec2 fw) {
  if (pat < 0.5) return vec4(0.0);
  float fl = floor(m.y / fh); float y = m.y - fl * fh;
  // 건물 난수로 칸 폭·창 비율·띠창 여부·1층 상가를 바꾼다 (같은 종류라도 건물마다 다르게)
  float v1 = fract(sd * 7.13 + 0.11), v2 = fract(sd * 3.71 + 0.37), v3 = fract(sd * 11.9 + 0.73);
  float pp = pat;
  if (fl < 0.5 && ((pat > 3.5 && pat < 4.5 && v2 < 0.62) || (pat > 0.5 && pat < 1.5 && v2 < 0.22) || (pat > 5.5 && pat < 6.5 && v2 < 0.2))) pp = 3.0;
  float bay = 3.0, g = 0.0, band = 0.0, spd = 0.0, avg = 0.4, bavg = 0.1;
  float wx = fw.x * 0.75 + 0.015, wy = fw.y * 0.75 + 0.015;
  if (pp < 1.5) {            // 공동주택: 발코니 통창 + 세대 경계벽 + 슬래브 띠
    bay = 2.6 + 0.9 * v1; float u = mod(m.x, bay);
    float pier = 1.0 - fbox(mod(m.x + 0.3, bay * (3.0 + floor(v2 * 3.0))), 0.0, 0.6, wx);
    g = fbox(u, 0.12, bay - 0.12, wx) * fbox(y, 0.34 + 0.5 * step(0.55, v3), fh - 0.3, wy) * pier;
    band = 1.0 - fbox(y, 0.24, fh + 1.0, wy); avg = 0.5 + 0.08 * (1.0 - step(0.55, v3)); bavg = 0.08;
  } else if (pp < 2.5) {     // 커튼월: 멀리언(1.2~1.8m), 바닥 쪽 스팬드럴, 일부는 세로 핀
    bay = 1.2 + 0.6 * v1; float u = mod(m.x, bay); float sp = 0.6 + 0.6 * v2;
    float mull = fbox(u, 0.05, bay - 0.05, wx);
    g = mull * fbox(y, sp, fh - 0.1, wy); spd = mull * fbox(y, 0.1, sp, wy);
    band = 1.0 - fbox(y, 0.1, fh + 1.0, wy);
    if (v3 > 0.62) band = max(band, 1.0 - fbox(mod(m.x, bay * 2.0), 0.0, bay * 2.0 - 0.14, wx));
    avg = 0.62; bavg = 0.06;
  } else if (pp < 3.5) {     // 상가 쇼윈도 + 간판 띠
    bay = 3.0 + 1.6 * v3; float u = mod(m.x, bay);
    g = fbox(u, 0.08, bay - 0.08, wx) * fbox(y, 0.15, fh - 1.05, wy);
    band = 1.0 - fbox(y, 0.0, fh - 0.95, wy); avg = 0.6; bavg = 0.2;
  } else if (pp < 4.5) {     // 창 (오피스텔·상업): 낱창 또는 띠창
    if (v3 < 0.3) { bay = 1.5; float u = mod(m.x, bay); g = fbox(u, 0.05, bay - 0.05, wx) * fbox(y, 0.85, fh - 0.5, wy); avg = 0.48; }
    else { bay = 2.0 + 1.2 * v1; float u = mod(m.x, bay), ww = (0.45 + 0.35 * v2) * bay; g = fbox(u, (bay - ww) * 0.5, (bay + ww) * 0.5, wx) * fbox(y, 0.8 + 0.3 * v2, fh - 0.42, wy); avg = 0.28 + 0.12 * v2; }
    band = 1.0 - fbox(y, 0.22, fh + 1.0, wy); bavg = 0.07;
  } else if (pp < 5.5) {     // 루버 (기계실·피난층)
    bay = 1.0; band = fbox(fract(m.y / 0.42), 0.0, 0.45, wy / 0.42); avg = 0.0; bavg = 0.45;
  } else if (pp < 6.5) {     // 저층 주택
    bay = 3.2 + 1.2 * v1; float u = mod(m.x + v2 * 2.0, bay), w0 = 0.7 + 0.5 * v3;
    g = fbox(u, w0, w0 + 1.2 + 0.5 * v2, wx) * fbox(y, 0.95, fh - 0.55, wy); band = 0.0; avg = 0.17; bavg = 0.0;
  } else {                    // 공장·창고: 높은 띠창
    bay = 6.0; float u = mod(m.x, bay);
    g = fbox(u, 0.3, bay - 0.3, wx) * fbox(y, fh - 1.8, fh - 0.7, wy); avg = 0.15; bavg = 0.0;
  }
  float k = clamp(1.6 - max(fw.x / bay, fw.y / fh) * 3.2, 0.0, 1.0);
  float lit = step(0.56, fh21(vec2(floor(m.x / bay), fl) + sd * 17.13));
  return vec4(mix(avg, g, k), mix(0.16, lit, k), mix(bavg, band, k), mix(avg * 0.25, spd, k));
}
// 간판: 상가 층 간판 띠 + 상업 건물 1~3층 세로·가로 간판 (색 판 + 흰 글자 덩어리). 반환 rgb, a
vec4 signMask(vec2 m, float pat, float fh, float sd, vec2 fw) {
  if (pat < 0.5 || pat > 6.5 || (pat > 4.5 && pat < 5.5)) return vec4(0.0);
  float fl = floor(m.y / fh); float y = m.y - fl * fh;
  float v2 = fract(sd * 3.71 + 0.37), v4 = fract(sd * 5.31 + 0.19);
  bool store = fl < 0.5 && ((pat > 3.5 && pat < 4.5 && v2 < 0.62) || (pat > 0.5 && pat < 1.5 && v2 < 0.22) || (pat > 5.5 && pat < 6.5 && v2 < 0.2) || (pat > 2.5 && pat < 3.5));
  bool tenant = pat > 3.5 && pat < 4.5 && fl > 0.5 && fl < 3.5 && v4 < 0.7; // 근린상가 2~4층: 학원·병원·부동산 간판
  if (!store && !tenant) return vec4(0.0);
  float bay = store ? 3.0 + 1.6 * fract(sd * 11.9 + 0.73) : 4.0 + 2.0 * v4;
  float cell = floor(m.x / bay), u = m.x - cell * bay;
  float h = fh21(vec2(cell, fl) + sd * 5.7);
  if (tenant && h < 0.35) return vec4(0.0);
  float a; vec2 tq;
  if (store) { a = fbox(y, fh - 0.92, fh - 0.12, fw.y) * fbox(u, 0.15, bay - 0.15, fw.x); tq = vec2(u - 0.15, y - (fh - 0.92)); }
  else if (h > 0.72) { a = fbox(u, bay * 0.5 - 0.35, bay * 0.5 + 0.35, fw.x) * fbox(y, 0.3, fh - 0.25, fw.y); tq = vec2(u - bay * 0.5 + 0.35, y - 0.3); } // 세로 간판
  else { a = fbox(y, fh * 0.62, fh - 0.2, fw.y) * fbox(u, 0.2, bay - 0.2, fw.x); tq = vec2(u - 0.2, y - fh * 0.62); }
  if (a < 0.01) return vec4(0.0);
  float c = fh21(vec2(cell * 1.7, fl + 3.1) + sd);
  vec3 col = c < 0.18 ? vec3(0.78, 0.1, 0.14) : c < 0.34 ? vec3(0.12, 0.36, 0.7) : c < 0.48 ? vec3(0.05, 0.45, 0.32) : c < 0.6 ? vec3(0.93, 0.66, 0.12) : c < 0.72 ? vec3(0.94, 0.93, 0.9) : c < 0.84 ? vec3(0.45, 0.25, 0.55) : vec3(0.12, 0.12, 0.13);
  vec3 ink = c > 0.6 && c < 0.72 ? vec3(0.15, 0.2, 0.55) : vec3(0.97);
  // 글자 덩어리: 0.55m 칸에 획 모양 상자들
  vec2 q = tq / 0.55; vec2 ci = floor(q), cf = fract(q);
  float ch = step(0.3, fh21(ci + vec2(cell, fl) * 3.3 + sd)) * fbox(cf.x, 0.14, 0.86, 0.05) * fbox(cf.y, 0.18, 0.82, 0.05);
  float stroke = max(fbox(cf.y, 0.45, 0.58, 0.04), step(0.5, fh21(ci * 1.3 + sd)) * fbox(cf.x, 0.42, 0.56, 0.04));
  float t = ch * stroke * step(0.5, ci.x) * step(ci.x, floor((store ? bay - 0.3 : bay) / 0.55) - 1.5);
  float far = clamp(max(fw.x, fw.y) * 6.0, 0.0, 1.0);
  return vec4(mix(mix(col, ink, t), mix(col, ink, 0.25), far), a);
}
// 세월: 창 밑 빗물 자국 · 아래쪽 때 · 칠 얼룩 · 옥상 밑 검은 줄. 반환 0(새것)~1(어둡게)
float ageMask(vec2 m, float fh, float sd) {
  float age = fract(sd * 13.37 + 0.21); age = age * age;
  float col = fh21(vec2(floor(m.x / 0.9), sd * 3.0));
  float streak = step(0.55, col) * smoothstep(0.0, 1.0, fract(m.y / fh)) * (0.5 + 0.5 * fh21(vec2(floor(m.x / 0.3), floor(m.y / fh))));
  float blot = smoothstep(0.55, 0.9, fh21(floor(m / vec2(5.0, 3.5)) + sd * 1.3)) * 0.6;
  float ground = 1.0 - smoothstep(0.0, 1.6, m.y);
  return clamp(age * (streak * 0.55 + blot) + ground * 0.6, 0.0, 1.0);
}
`;

// 외피 색 섞기 (fragment): diffuseColor를 바꾸고 야간 불빛을 더한다
const MIX = /* glsl */`
  float facGlass = 0.0;
  {
    vec4 FM = facadeMask(vFm.xy, vFac.x, vFac.y, vFac.w, fwidth(vFm.xy));
    FM *= vFm.z;
    float st = vFac.z;                         // 상태: 4 필름 · 5 내부 마감 · 6 준공
    vec3 base = diffuseColor.rgb;
    float rnd = fh21(floor(vFm.xy / vec2(2.9, max(vFac.y, 2.5))) + vFac.w * 3.7);
    #ifdef FAC_PROJECT
    // 계획 건물: 유리가 벽보다 어둡고 푸르다 (칸마다 조금씩 다른 반사 · 커튼 친 방은 밝게)
    vec3 glass = uGlassP * (0.78 + 0.4 * rnd);
    glass = mix(glass, uInterior * 0.8, step(0.86, fh21(floor(vFm.xy / vec2(2.9, max(vFac.y, 2.5))) + vFac.w * 9.1)) * 0.5);
    #else
    vec3 glass = uGlass * (0.86 + 0.26 * rnd);
    glass = mix(glass, base * 0.75 + uGlass * 0.25, 0.28);
    #endif
    if (st > 3.5 && st < 4.5) glass = uFilm * (0.9 + 0.15 * rnd);
    if (st > 4.5 && st < 5.5) glass = mix(glass, uInterior, 0.45);
    vec3 wall = mix(base, base * 0.8 + uFrame * 0.08, FM.z);
    vec3 col = mix(wall, glass, clamp(FM.x, 0.0, 1.0));
    col = mix(col, glass * 0.62 + base * 0.12, clamp(FM.w, 0.0, 1.0));
    #ifndef FAC_PROJECT
    if (st < 4.5) {
      // 오래된 건물: 빗물 자국·때·얼룩 (유리는 덜)
      float ag = ageMask(vFm.xy, max(vFac.y, 2.5), vFac.w) * vFm.z;
      col *= 1.0 - ag * mix(0.22, 0.06, clamp(FM.x, 0.0, 1.0));
      col = mix(col, col * vec3(1.02, 0.98, 0.9), ag * 0.4);
      vec4 SG = signMask(vFm.xy, vFac.x, max(vFac.y, 2.5), vFac.w, fwidth(vFm.xy)) * vFm.z;
      col = mix(col, SG.rgb, SG.a);
      totalEmissiveRadiance += SG.rgb * SG.a * (0.06 + uNight * 0.9);
      FM.x *= 1.0 - SG.a;
    }
    #endif
    diffuseColor.rgb = col;
    // 유리: 매끈하고 하늘을 비춘다 (커튼월은 더 강하게). 벽은 무광 도장
    float gl = clamp(FM.x + FM.w * 0.6, 0.0, 1.0);
    float cw = step(1.5, vFac.x) * step(vFac.x, 2.5);
    facGlass = gl;
    roughnessFactor = mix(roughnessFactor, 0.14, gl);
    metalnessFactor = mix(metalnessFactor, mix(0.32, 0.55, cw), gl);
    roughnessFactor = mix(roughnessFactor, 0.6, clamp(FM.z, 0.0, 1.0) * (1.0 - gl));
    float on = uNight * FM.y * FM.x * step(4.5, st);
    totalEmissiveRadiance += uLit * on * 0.34;
  }
`;

// 램버트 재질에 파사드 무늬를 입힌다.
// instanced=true: 상자(가로·세로·깊이 = 인스턴스 크기) 한 개가 한 층. iFac = (무늬, 상태, 창 있는 면 비트, 난수)
//                  면 비트: 남(+z)=1, 북(-z)=2, 동(+x)=4, 서(-x)=8. 위·아래 면은 무늬 없음
// instanced=false: 정점 속성 aFm = (가로 m, 높이 m, 무늬 켬 0/1), aFac = (무늬, 층고, 상태, 난수)
export function facadeMaterial(params = {}, { instanced = true, project = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, ...params });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FACADE_U);
    const vDecl = instanced
      ? 'attribute vec4 iFac;\nvarying vec3 vFm;\nvarying vec4 vFac;\n'
      : 'attribute vec3 aFm;\nattribute vec4 aFac;\nvarying vec3 vFm;\nvarying vec4 vFac;\n';
    const vBody = instanced ? /* glsl */`
      {
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        float face = 0.0, fu = 0.0;
        if (abs(normal.y) > 0.5) { face = 0.0; }
        else if (abs(normal.z) > 0.5) { fu = (normal.z > 0.0 ? position.x + 0.5 : 0.5 - position.x) * sc.x; face = normal.z > 0.0 ? 1.0 : 2.0; }
        else { fu = (normal.x > 0.0 ? 0.5 - position.z : position.z + 0.5) * sc.z; face = normal.x > 0.0 ? 4.0 : 8.0; }
        float has = face > 0.5 ? mod(floor(iFac.z / face), 2.0) : 0.0;
        vFm = vec3(fu, position.y * sc.y, has);
        vFac = vec4(iFac.x, sc.y, iFac.y, iFac.w);
      }
    ` : /* glsl */`
      vFm = aFm; vFac = vec4(aFac.x, aFac.y, aFac.z, aFac.w);
    `;
    sh.vertexShader = vDecl + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vBody);
    sh.fragmentShader = 'varying vec3 vFm;\nvarying vec4 vFac;\n' + GLSL + sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + MIX)
      // 유리는 하늘 반사를 더 강하게 (환경광 전체를 키우면 벽까지 밝아지므로 유리 반사만)
      // 계획 건물 유리는 비스듬히 볼수록 하늘이 더 비친다 (정면은 어둡게 안이 들여다보이는 느낌)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\n' + (project
        ? 'radiance *= mix(1.0, mix(0.9, 3.2, pow(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0), 2.0)), facGlass);'
        : 'radiance *= mix(1.0, 2.6, facGlass);') + '\n#endif');
    if (project) sh.fragmentShader = '#define FAC_PROJECT\n' + sh.fragmentShader;
  };
  mat.extensions = { derivatives: true };
  mat.customProgramCacheKey = () => 'facade-' + (instanced ? 'i' : 'v') + (project ? 'p' : '');
  return mat;
}

// 단순 색 + 그림자용 재질
export const lambert = (color, extra = {}) => surf({ color: new THREE.Color(color), ...extra });
// 무늬 없는 PBR 재질 (거칠기 기본 0.9, 비금속)
export const surf = (params = {}, roughness = 0.9, metalness = 0) => new THREE.MeshStandardMaterial({ roughness, metalness, ...params });
