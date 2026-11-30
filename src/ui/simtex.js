// 3D 시공 시뮬레이션의 재료 질감: 콘크리트(거푸집 줄눈·폼타이 구멍), 흙(알갱이·자갈), 아스팔트(골재), 보도블록, 철재, 합판, 쇄석.
// 캔버스에 한 번 그려 모든 장면이 같이 쓴다. 상자 크기가 제각각이라 UV 대신 월드 좌표로 세 방향에서 투영(triplanar)해 붙인다.
// 질감은 밝기 지도(흰색 근처)라 재질 색과 곱해진다.
import * as THREE from 'three';
import { NOISE_GLSL } from '../sim/scene/noise.js';

const TX = new Map();
let ANISO = 8;
// 비등방 필터 세기 (소프트웨어 렌더러는 1)
export function simTexAniso(n) { ANISO = n; TX.forEach(t => { if (t.anisotropy !== n) { t.anisotropy = n; t.needsUpdate = true; } }); }

// 이어 붙여도 이음매가 없는 값 노이즈 (period 칸마다 반복)
function vnoise(seed, period) {
  const h = (i, j) => {
    i = ((i % period) + period) % period; j = ((j % period) + period) % period;
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  return (u, v) => {
    const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
    const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
  };
}
// 여러 겹 노이즈: base칸 → 2배씩 잘게. 0~1
function fbm(seed, base, oct = 4) {
  const ns = Array.from({ length: oct }, (_, k) => vnoise(seed + k * 97, base << k));
  return (x, y, N) => { let s = 0, a = 0.5, t = 0; for (let k = 0; k < oct; k++) { s += ns[k](x / N * (base << k), y / N * (base << k)) * a; t += a; a *= 0.5; } return s / t; };
}
function hash2(x, y, s) { let n = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(s, 83492791); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; }

function paint(N, fn) {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N), d = img.data;
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const [r, g, b] = fn(px, py), k = (py * N + px) * 4;
    d[k] = Math.max(0, Math.min(255, r * 255)); d[k + 1] = Math.max(0, Math.min(255, g * 255)); d[k + 2] = Math.max(0, Math.min(255, b * 255)); d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return { c, x };
}
const grey = (v) => [v, v, v];

// 질감 종류: [캔버스 크기, 한 장이 덮는 길이(m), 그리는 함수]
const KINDS = {
  // 노출 콘크리트: 유로폼 1.2 × 2.4m 줄눈, 0.6m 폼타이 구멍, 판마다 다른 얼룩
  conc: [512, 4.8, (N) => {
    const f = fbm(11, 6), f2 = fbm(29, 24, 3);
    const { c, x } = paint(N, (px, py) => {
      const pi = Math.floor(px / 128), pj = Math.floor(py / 256), tone = (hash2(pi, pj, 5) - 0.5) * 0.06;
      let v = 0.9 + (f(px, py, N) - 0.5) * 0.16 + (f2(px, py, N) - 0.5) * 0.08 + tone + (hash2(px, py, 1) - 0.5) * 0.035;
      if (px % 128 < 2 || py % 256 < 2) v *= 0.8;
      return [v, v * 0.995, v * 0.985];
    });
    x.fillStyle = 'rgba(40,40,40,.55)';
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.beginPath(); x.arc(32 + i * 64, 32 + j * 64, 2.6, 0, Math.PI * 2); x.fill(); }
    return c;
  }],
  // 흙: 굵고 잔 알갱이 + 자갈
  soil: [256, 3, (N) => {
    const f = fbm(41, 4), f2 = fbm(43, 32, 2);
    const { c, x } = paint(N, (px, py) => { const v = 0.84 + (f(px, py, N) - 0.5) * 0.22 + (f2(px, py, N) - 0.5) * 0.1 + (hash2(px, py, 3) - 0.5) * 0.08; return [v, v * 0.98, v * 0.95]; });
    for (let i = 0; i < 260; i++) { const r = 0.8 + hash2(i, 1, 7) * 2.6, px = hash2(i, 2, 7) * N, py = hash2(i, 3, 7) * N, l = hash2(i, 4, 7) > 0.5 ? 255 : 70; x.fillStyle = `rgba(${l},${l},${l},${0.12 + hash2(i, 5, 7) * 0.2})`; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill(); }
    return c;
  }],
  // 아스팔트: 검은 결합재 속 밝은 골재 + 바퀴 자국 얼룩
  // + 균열(실금·거북등) · 보수 덧씌움 자국 · 기름 얼룩 · 껌·때 점
  asph: [1024, 12, (N) => {
    const f = fbm(51, 3), f2 = fbm(53, 48, 2);
    const { c, x } = paint(N, (px, py) => { const g = hash2(px, py, 9), spk = g > 0.93 ? 0.18 : g < 0.05 ? -0.12 : 0; const v = 0.86 + (f(px, py, N) - 0.5) * 0.14 + (f2(px, py, N) - 0.5) * 0.08 + spk; return grey(v); });
    const H = (i, k) => hash2(i, k, 211);
    // 보수 자국 (사각 덧씌움: 조금 더 검거나 바랜 색 + 테두리 실런트)
    for (let i = 0; i < 7; i++) { const w = 60 + H(i, 1) * 200, h = 40 + H(i, 2) * 140, X = H(i, 3) * (N - w), Y = H(i, 4) * (N - h), d = H(i, 5) < 0.6; x.fillStyle = d ? 'rgba(18,18,20,.32)' : 'rgba(220,220,215,.12)'; x.fillRect(X, Y, w, h); x.strokeStyle = 'rgba(10,10,10,.5)'; x.lineWidth = 2.2; x.strokeRect(X, Y, w, h); }
    // 기름·물 얼룩
    for (let i = 0; i < 22; i++) { const X = H(i, 11) * N, Y = H(i, 12) * N, r = 6 + H(i, 13) * 34, g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, `rgba(10,10,12,${0.18 + H(i, 14) * 0.25})`); g.addColorStop(1, 'rgba(10,10,12,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(X, Y, r, r * (0.5 + H(i, 15) * 0.6), H(i, 16) * 3, 0, Math.PI * 2); x.fill(); }
    // 균열: 갈라지며 뻗는 실금
    x.lineCap = 'round';
    const crack = (X, Y, a, L, w, k) => { x.beginPath(); x.moveTo(X, Y); let px = X, py = Y; for (let j = 0; j < L; j++) { a += (hash2(k, j, 77) - 0.5) * 0.9; px += Math.cos(a) * 7; py += Math.sin(a) * 7; x.lineTo(px, py); if (hash2(k, j, 79) < 0.06 && w > 0.8) crack(px, py, a + (hash2(k, j, 81) - 0.5) * 2.4, L * 0.4, w * 0.6, k * 31 + j); } x.strokeStyle = `rgba(12,12,12,${0.55})`; x.lineWidth = w; x.stroke(); };
    for (let i = 0; i < 14; i++) crack(H(i, 21) * N, H(i, 22) * N, H(i, 23) * 6.28, 14 + H(i, 24) * 40, 1.2 + H(i, 25) * 1.6, i + 1);
    // 거북등 균열 한 곳
    { const X0 = H(1, 31) * (N - 160), Y0 = H(1, 32) * (N - 120); x.strokeStyle = 'rgba(12,12,12,.45)'; x.lineWidth = 1.1; for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) { const X = X0 + i * 18 + H(i, j) * 8, Y = Y0 + j * 18 + H(j, i) * 8; x.beginPath(); x.moveTo(X, Y); x.lineTo(X + 16 + H(i + 9, j) * 6, Y + (H(i, j + 9) - 0.5) * 8); x.lineTo(X + 10, Y + 18); x.stroke(); } }
    // 껌·때 점
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${H(i, 41) < 0.5 ? '30,30,30' : '200,200,195'},${0.15 + H(i, 42) * 0.25})`; x.beginPath(); x.arc(H(i, 43) * N, H(i, 44) * N, 1 + H(i, 45) * 2.2, 0, 6.3); x.fill(); }
    return c;
  }],
  // 보도블록 0.3m (줄눈 + 블록마다 다른 색)
  // 보도블록 0.2 × 0.3m (엇갈려 깐 인터로킹) · 블록마다 색 · 깨진 블록 · 다시 깐 블록 · 껌·얼룩 · 줄눈 이끼
  paver: [1024, 4.8, (N) => {
    const f = fbm(61, 8), f2 = fbm(63, 3);
    const BW = 64, BH = 43;
    const { c, x } = paint(N, (px, py) => {
      const j = Math.floor(py / BH), o = (j % 2) * BW / 2, i = Math.floor((px + o) / BW), gx = (px + o) % BW, gy = py % BH;
      const h = hash2(i, j, 13), red = hash2(i, j, 17) < 0.12, t = (h - 0.5) * 0.12;
      let v = 0.92 + t + (f(px, py, N) - 0.5) * 0.08 + (hash2(px, py, 2) - 0.5) * 0.05 - (f2(px, py, N) - 0.5) * 0.12;
      if (hash2(i, j, 19) < 0.04) v *= 0.82; // 다시 깐 블록 (색이 다르다)
      let r = v, g = v * 0.985, b = v * 0.965; if (red) { r = v * 0.95; g = v * 0.78; b = v * 0.7; }
      if (gx < 2 || gy < 2) { const m = hash2(px >> 3, py >> 3, 5) < 0.2; r *= 0.66; g *= m ? 0.74 : 0.68; b *= 0.64; } else if (gx > BW - 3 || gy > BH - 3) { r *= 0.92; g *= 0.92; b *= 0.92; }
      return [r, g, b];
    });
    const H = (i, k) => hash2(i, k, 311);
    // 깨진 블록: 갈라진 금 + 이 빠진 모서리
    for (let k = 0; k < 18; k++) { const j = Math.floor(H(k, 1) * (N / BH)), o = (j % 2) * BW / 2, i = Math.floor(H(k, 2) * (N / BW)), X = i * BW - o, Y = j * BH; x.strokeStyle = 'rgba(20,18,16,.6)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(X + H(k, 3) * BW, Y); x.lineTo(X + H(k, 4) * BW, Y + BH * 0.5); x.lineTo(X + H(k, 5) * BW, Y + BH); x.stroke(); if (H(k, 6) < 0.5) { x.fillStyle = 'rgba(40,36,32,.55)'; x.beginPath(); x.moveTo(X, Y); x.lineTo(X + 14, Y); x.lineTo(X, Y + 11); x.fill(); } }
    // 껌 자국 · 물 얼룩 · 낙엽 얼룩
    for (let i = 0; i < 340; i++) { x.fillStyle = `rgba(${H(i, 11) < 0.7 ? '60,58,55' : '235,232,225'},${0.18 + H(i, 12) * 0.25})`; x.beginPath(); x.arc(H(i, 13) * N, H(i, 14) * N, 1.2 + H(i, 15) * 2.6, 0, 6.3); x.fill(); }
    for (let i = 0; i < 10; i++) { const X = H(i, 21) * N, Y = H(i, 22) * N, r = 20 + H(i, 23) * 60, g = x.createRadialGradient(X, Y, 0, X, Y, r); g.addColorStop(0, 'rgba(60,52,40,.22)'); g.addColorStop(1, 'rgba(60,52,40,0)'); x.fillStyle = g; x.beginPath(); x.arc(X, Y, r, 0, 6.3); x.fill(); }
    return c;
  }],
  // 철재: 압연 결 + 얼룩
  steel: [256, 2, (N) => {
    const f = fbm(71, 4), lines = vnoise(73, 128);
    return paint(N, (px, py) => grey(0.9 + (f(px, py, N) - 0.5) * 0.12 + (lines(px / N * 2, py / N * 128) - 0.5) * 0.05)).c;
  }],
  // 합판 거푸집: 나뭇결 + 판 이음
  ply: [512, 2.4, (N) => {
    const f = fbm(81, 4), w = vnoise(83, 8);
    return paint(N, (px, py) => {
      const warp = w(px / N * 8, py / N * 8) * 30, gr = Math.sin((py + warp) * 0.35) * 0.5 + 0.5;
      let v = 0.9 + (gr - 0.5) * 0.07 + (f(px, py, N) - 0.5) * 0.1;
      if (px % 256 < 2 || py % 256 < 2) v *= 0.75;
      return [v, v * 0.97, v * 0.92];
    }).c;
  }],
  // 골판 강판 (ACS 보호 스크린·가설 패널): 세로 골 + 타공 + 1m 패널 이음
  panel: [256, 2, (N) => {
    const f = fbm(97, 4);
    const { c, x } = paint(N, (px, py) => { const r = (px % 32) / 32, rib = r < 0.18 ? 0.78 : r < 0.3 ? 1.06 : r > 0.88 ? 0.86 : 1; let v = (0.92 + (f(px, py, N) - 0.5) * 0.08) * rib; if (py % 128 < 2) v *= 0.7; return [v, v, v * 1.01]; });
    x.fillStyle = 'rgba(20,24,30,.55)'; for (let i = 0; i < 16; i++) for (let j = 0; j < 32; j++) { x.beginPath(); x.arc(16 + i * 16 - (j % 2) * 8, 4 + j * 8, 1.4, 0, Math.PI * 2); x.fill(); }
    return c;
  }],
  // 쇄석·현장 바닥: 촘촘한 여러 색 알갱이
  gravel: [256, 2, (N) => {
    const f = fbm(91, 4);
    return paint(N, (px, py) => { const g = hash2(px >> 1, py >> 1, 17), v = 0.8 + (g - 0.5) * 0.3 + (f(px, py, N) - 0.5) * 0.16; return [v, v * 0.98, v * 0.95]; }).c;
  }],
};

export function simTex(kind) {
  if (TX.has(kind)) return TX.get(kind);
  const K = KINDS[kind]; if (!K || typeof document === 'undefined') return null;
  const t = new THREE.CanvasTexture(K[2](K[0]));
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = ANISO;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.userData.size = K[1]; t.userData.kind = kind;
  TX.set(kind, t);
  return t;
}

// 반복을 깨는 방법 (질감 종류마다): [섞기, 큰 얼룩 세기, 색 얼룩 세기]
// 섞기 2 = 노이즈로 고른 두 가상 타일(어긋난 위치)을 부드럽게 섞어 같은 무늬가 줄지어 보이지 않게 (흙·쇄석·아스팔트처럼 무늬가 불규칙한 것만)
// 섞기 1 = 그대로 (거푸집 줄눈·보도블록처럼 규칙이 있어야 하는 것). 큰 얼룩은 모두: 20m·6m 크기의 밝기 얼룩 + 흙은 젖은·마른 색 얼룩
const NT = { soil: [2, 0.2, 0.06], gravel: [2, 0.18, 0.05], asph: [2, 0.12, 0.015], paver: [1, 0.07, 0.02], conc: [1, 0.08, 0.02], steel: [1, 0.06, 0.02], ply: [1, 0.05, 0.02], panel: [1, 0.04, 0] };
// 월드 좌표 세 방향 투영. 상자를 어떻게 늘려도 질감 크기가 같다 (InstancedMesh도)
export function triplanar(m, size) {
  const s = 1 / (size || (m.map && m.map.userData.size) || 4);
  const [nt, mac, hue] = NT[(m.map && m.map.userData.kind) || ''] || [1, 0, 0];
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTpS = { value: s }; sh.uniforms.uTpM = { value: mac }; sh.uniforms.uTpH = { value: hue };
    sh.vertexShader = 'varying vec3 vTpP;\nvarying vec3 vTpN;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      {
        vec4 tpP = vec4(transformed, 1.0);
        vec3 tpN = objectNormal;
        #ifdef USE_INSTANCING
          tpP = instanceMatrix * tpP;
          tpN = mat3(instanceMatrix) * tpN;
        #endif
        vTpP = (modelMatrix * tpP).xyz;
        vTpN = normalize(mat3(modelMatrix) * tpN);
      }`);
    sh.fragmentShader = `uniform float uTpS;\nuniform float uTpM;\nuniform float uTpH;\nvarying vec3 vTpP;\nvarying vec3 vTpN;\n#define TPNT ${nt}\n` + NOISE_GLSL + sh.fragmentShader.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
      #ifdef USE_MAP
      vec4 tpS(vec2 uv, vec2 dx, vec2 dy) {
      #if __VERSION__ >= 300
        #if TPNT == 2
          float k = nzV(uv * 0.43 + 3.7) * 7.0, i = floor(k), f = fract(k);
          vec2 oa = sin(vec2(3.0, 7.0) * i), ob = sin(vec2(3.0, 7.0) * (i + 1.0));
          vec4 a = textureGrad(map, uv + oa, dx, dy), b = textureGrad(map, uv + ob, dx, dy);
          return mix(a, b, smoothstep(0.2, 0.8, f - 0.1 * dot(a.rgb - b.rgb, vec3(1.0))));
        #else
          return textureGrad(map, uv, dx, dy);
        #endif
      #else
        return texture2D(map, uv);
      #endif
      }
      #endif`).replace('#include <map_fragment>', `#ifdef USE_MAP
        vec3 tpB = pow(abs(vTpN), vec3(4.0)); tpB *= step(vec3(0.02), tpB); tpB /= (tpB.x + tpB.y + tpB.z + 1e-5);
        vec3 tpQ = vTpP * uTpS;
        #if __VERSION__ >= 300
          vec3 tpDx = dFdx(tpQ), tpDy = dFdy(tpQ);
        #else
          vec3 tpDx = vec3(0.0), tpDy = vec3(0.0);
        #endif
        vec4 tpC = vec4(0.0);
        if (tpB.x > 0.0) tpC += tpS(tpQ.zy, tpDx.zy, tpDy.zy) * tpB.x;
        if (tpB.y > 0.0) tpC += tpS(tpQ.xz, tpDx.xz, tpDy.xz) * tpB.y;
        if (tpB.z > 0.0) tpC += tpS(tpQ.xy, tpDx.xy, tpDy.xy) * tpB.z;
        diffuseColor *= tpC;
        if (uTpM > 0.0) {
          vec2 mp = vTpP.xz + vec2(vTpP.y * 0.73, -vTpP.y * 0.41);
          float mk = nzV(mp / 23.0) * 0.62 + nzV(mp / 6.3 + 11.0) * 0.38;
          diffuseColor.rgb *= 1.0 + uTpM * (mk - 0.5) * 2.0;
          diffuseColor.rgb *= mix(vec3(1.0 + uTpH, 1.0, 1.0 - uTpH * 1.4), vec3(1.0 - uTpH * 0.6, 1.0 - uTpH * 0.2, 1.0 + uTpH * 0.5), nzV(mp / 37.0 + 5.0));
        }
      #endif`);
  };
  m.customProgramCacheKey = () => 'tp' + s.toFixed(4) + '|' + nt + '|' + mac + '|' + hue;
  m.userData.tp = s;
  return m;
}
// 복제한 재질에도 같은 투영을 (Material.clone은 onBeforeCompile을 옮기지 않는다)
export function keepTriplanar(src, dst) {
  if (src.userData && src.userData.tp) { dst.onBeforeCompile = src.onBeforeCompile; dst.customProgramCacheKey = src.customProgramCacheKey; dst.userData.tp = src.userData.tp; }
  return dst;
}
