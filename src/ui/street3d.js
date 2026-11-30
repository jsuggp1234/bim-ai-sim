// 가로 디테일 (city3d.js에서 부른다): 실제 한국 도심 가로에서 보이는 것들
//  전신주(콘크리트 주·완철·애자·주상 변압기) · 늘어진 전력선·통신선 다발·인입선 · 길 건너 가로지르는 선
//  쓰레기(종량제 봉투 더미·재활용 봉투·박스·흩어진 컵·캔·전단지) · 휴지통 · 벤치 · 소화전 · 배달 오토바이 ·
//  교통 표지판 · 점자 블록 · 차로 화살표 · 인접 건물의 간판(한글)·실외기·가스 배관·빗물 자국
// 좌표: x 단면 가로, y 높이, z 도로 방향
import * as THREE from 'three';

const SHOP = ['약국', '치과의원', '부동산', '편의점', '수학학원', '한의원', '미용실', '김밥천국', '세탁소', 'PC방', '안경원', '내과의원', '휴대폰', '카페', '정형외과', '영어학원', '태권도', '노래연습장', '중국집', '꽃집', '피부과', '공인중개사', '헬스', '분식', '치킨', '스터디카페'];
const SIGN_BG = ['#c8102e', '#1f5fae', '#0f7f61', '#f0a81a', '#f4f2ec', '#5b2a86', '#1d1d1f', '#e2571e', '#008c95'];

// 한글 간판 텍스처 (판 색 + 글자). 세로 간판(vert)은 글자를 위에서 아래로
function signTex(text, bg, vert, seed) {
  const c = document.createElement('canvas'); const W = vert ? 96 : 384, H = vert ? 384 : 96; c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const light = bg === '#f4f2ec' || bg === '#f0a81a';
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(0,0,0,.18)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = light ? '#1b2a6b' : '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (vert) { const n = text.length, fs = Math.min(70, (H - 30) / n); x.font = `800 ${fs}px "Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif`; [...text].forEach((ch, i) => x.fillText(ch, W / 2, 18 + fs * (i + 0.5))); }
  else { x.font = `800 ${Math.min(60, 300 / Math.max(2, text.length))}px "Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif`; x.fillText(text, W / 2 + 16, H / 2 + 3); x.fillStyle = light ? '#c8102e' : 'rgba(255,255,255,.85)'; x.beginPath(); x.arc(30, H / 2, 16, 0, 6.3); x.fill(); }
  // 세월: 테두리 녹·먼지
  x.strokeStyle = 'rgba(60,50,40,.55)'; x.lineWidth = 6; x.strokeRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) { const r = ((seed * 9301 + i * 49297) % 233280) / 233280; x.fillStyle = `rgba(70,60,50,${0.05 + r * 0.12})`; x.fillRect(r * W, ((r * 7.13) % 1) * H, 2 + r * 8, 1 + r * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildStreetDetail(X, S) {
  const { root, mat, inst, ibox, BOX, CYL } = X;
  const { C, ZC, zx, pd, nb, R, gate } = S;
  const geos = [], mats = [], texs = [], labels = [];
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
  const put = (im, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => { if (i >= im.instanceMatrix.count) return; _p.set(x, y, z); _q.setFromEuler(_e.set(rx, ry, rz)); _s.set(sx, sy, sz); _m.compose(_p, _q, _s); im.setMatrixAt(i, _m); };
  const fin = (im, n) => { im.count = Math.min(n, im.instanceMatrix.count); im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; };
  const urban = C.kind === 'urban';
  const inGate = (z) => z > pd / 2 - 9 && z < pd / 2 + 5;

  // ---------- 전신주 · 전선 ----------
  const poleH = urban ? 13 : 11.5, step = 32;
  const poles = []; // { x, z, h, side }
  for (let z = -ZC + 6; z < ZC - 4; z += step) poles.push({ x: C.sw2[1] - 0.4, z, h: poleH, side: 1 });
  for (let z = -ZC + 6 + step / 2; z < ZC - 4; z += step) if (!inGate(z) && Math.abs(z - zx) > 5) poles.push({ x: C.sw[0] + 0.45, z, h: poleH - 0.5, side: -1 });
  const pcM = mat(0xb9b6ae, { tex: 'conc', rough: 0.9 }), darkM = mat(0x3a3b3e, { metal: 0.4 }), insM = mat(0xdcdad2, { rough: 0.4 }), trM = mat(0x8e959c, { metal: 0.5, rough: 0.45 });
  const poleI = inst(CYL, pcM, poles.length, null), armI = inst(BOX, darkM, poles.length * 2, null), insI = inst(CYL, insM, poles.length * 6, null), trI = inst(CYL, trM, poles.length, null), boxI = inst(BOX, mat(0x9aa0a6, { metal: 0.3 }), poles.length * 2, null), tagI = inst(BOX, mat(0xf2c94c), poles.length, null);
  let na = 0, ni = 0, nt = 0, nb2 = 0;
  poles.forEach((P, i) => {
    put(poleI, i, P.x, P.h / 2, P.z, 0.36, P.h, 0.36);
    // 완철 2단 (도로와 직각, x 방향) + 애자
    [P.h - 0.6, P.h - 1.7].forEach((y, k) => { put(armI, na++, P.x - P.side * 0.3, y, P.z, 2.4, 0.1, 0.1); if (k === 0) [-1, 0, 1].forEach(o => put(insI, ni++, P.x - P.side * 0.3 + o * 1.0, y + 0.14, P.z, 0.12, 0.2, 0.12)); });
    if (i % 3 === 1) put(trI, nt++, P.x + P.side * 0.45, P.h - 3.1, P.z, 0.7, 1.2, 0.7); // 주상 변압기
    put(boxI, nb2++, P.x - P.side * 0.24, 6.6, P.z, 0.25, 0.5, 0.35); // 통신 단자함
    put(tagI, i, P.x - P.side * 0.19, 2.2, P.z, 0.02, 0.35, 0.22); // 전주 번호판
  });
  fin(poleI, poles.length); fin(armI, na); fin(insI, ni); fin(trI, nt); fin(boxI, nb2); fin(tagI, poles.length);
  // 늘어진 선: 현수선(catenary) 근사 포물선
  const wpos = [];
  const sag = (a, b, s, n = 12) => { for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n; const f = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * s * t * (1 - t), a[2] + (b[2] - a[2]) * t]; wpos.push(...f(t0), ...f(t1)); } };
  const bySide = (sd) => poles.filter(p => p.side === sd).sort((a, b) => a.z - b.z);
  [1, -1].forEach(sd => {
    const L = bySide(sd);
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i];
      [-1, 0, 1].forEach(o => sag([a.x - sd * 0.3 + o, a.h - 0.46, a.z], [b.x - sd * 0.3 + o, b.h - 0.46, b.z], 0.45 + 0.1 * Math.abs(o)));
      // 통신선 다발: 높이·처짐이 제각각 (한국 골목의 엉킨 선)
      for (let k = 0; k < (urban ? 5 : 3); k++) { const y = 6.2 + k * 0.22, o = (k % 3 - 1) * 0.12; sag([a.x - sd * 0.24 + o, y, a.z], [b.x - sd * 0.24 + o, y + (R() - 0.5) * 0.3, b.z], 0.7 + R() * 0.9); }
    }
    // 인입선: 전주에서 건물로 (건너편은 x+ 쪽 건물, 이쪽은 인접 건물 대신 현장 가설 분전반)
    L.forEach((p, i) => { if (sd > 0) for (let k = 0; k < 2; k++) sag([p.x, 6.4 + k * 0.3, p.z], [p.x + 4.5 + R() * 4, 4.2 + R() * 3, p.z + (R() - 0.5) * 10], 0.35 + R() * 0.3, 8); else if (i % 2 === 0) sag([p.x, p.h - 1.7, p.z], [p.x - 4.2, 3.2, p.z + 2], 0.3, 8); });
  });
  // 길을 가로지르는 선 (두 군데)
  { const A = bySide(1), B = bySide(-1); [0.3, 0.7].forEach(f => { const a = A[Math.floor(A.length * f)], b = B.reduce((m, q) => (!m || Math.abs(q.z - (a ? a.z : 0)) < Math.abs(m.z - (a ? a.z : 0)) ? q : m), null); if (a && b) for (let k = 0; k < 3; k++) sag([a.x, 6.8 + k * 0.25, a.z], [b.x, 6.8 + k * 0.25, b.z], 1.1 + k * 0.2, 16); }); }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3)); geos.push(wg);
  const wm = new THREE.LineBasicMaterial({ color: 0x18191b, transparent: true, opacity: 0.85 }); mats.push(wm);
  const wires = new THREE.LineSegments(wg, wm); wires.userData.noAO = true; wires.frustumCulled = false; root.add(wires);

  // ---------- 쓰레기 ----------
  // 봉투: 울퉁불퉁하게 눌린 덩어리 + 묶은 매듭 (공 모양이 되지 않게)
  const SPH = (() => { const g = new THREE.IcosahedronGeometry(0.5, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = Math.sin(x * 9.1 + z * 4.3) * Math.cos(y * 7.7 - x * 3.1) * 0.08 + Math.sin(z * 13.0 + y * 5.0) * 0.04; const k = 1 + n, top = y > 0.38 ? 1 - (y - 0.38) * 1.6 : 1; p.setXYZ(i, x * k * top, (y < -0.2 ? -0.2 + (y + 0.2) * 0.35 : y) * k, z * k * top); } g.computeVertexNormals(); return g; })(); geos.push(SPH);
  const bagI = inst(SPH, mat(0xffffff, { rough: 0.45, env: 1.4 }), 90, null), cardI = inst(BOX, mat(0xffffff, { rough: 0.9 }), 40, null), litI = inst(BOX, mat(0xffffff, { rough: 0.7 }), 260, null), canI = inst(CYL, mat(0xffffff, { metal: 0.6, rough: 0.35 }), 80, null);
  const col = new THREE.Color(); let nbag = 0, ncard = 0, nlit = 0, ncan = 0;
  const BAG = [0xece6cf, 0xf1efe6, 0xe4dcc0, 0x1d1e21, 0x6f8fb8, 0xd8d3bf, 0xb7c99a]; // 종량제(흰·누런) · 검정 · 파란 재활용 · 음식물(연두)
  const pile = (x, z, n, dir) => {
    for (let k = 0; k < n; k++) { const s = 0.55 + R() * 0.35, h = s * (0.78 + R() * 0.3), xx = x + (R() - 0.5) * 1.2 * dir, zz = z + (R() - 0.5) * 1.6; put(bagI, nbag, xx, 0.18 + h / 2 + (k > 3 ? 0.35 : 0), zz, s, h, s * (0.8 + R() * 0.4), (R() - 0.5) * 0.4, R() * 6, (R() - 0.5) * 0.4); bagI.setColorAt(nbag++, col.setHex(BAG[Math.floor(R() * BAG.length)])); }
    if (R() < 0.6) { const w = 0.4 + R() * 0.4; put(cardI, ncard, x + 0.6 * dir, 0.18 + w * 0.35, z + 0.9, w, w * 0.7, w * 0.8, 0, R() * 3, 0); cardI.setColorAt(ncard++, col.setHex(R() < 0.8 ? 0xb08a5a : 0xe8e4da)); }
  };
  poles.forEach(p => { if (R() < (urban ? 0.55 : 0.35) && nbag < 80) pile(p.x - p.side * 0.9, p.z + 1.2, 2 + Math.floor(R() * 5), -p.side); });
  // 흩어진 것: 연석 따라 모인 쓰레기(배수 골) · 보도 위 컵·전단지·담배갑 · 캔
  const scatter = (x0, x1, n, onRoad) => {
    for (let k = 0; k < n; k++) {
      const x = x0 + R() * (x1 - x0), z = -ZC + 2 + R() * (2 * ZC - 4), y = onRoad ? 0.1 : 0.18;
      if (R() < 0.7) { const w = 0.08 + R() * 0.22; put(litI, nlit, x, y + 0.006, z, w, 0.012, w * (0.6 + R() * 0.8), 0, R() * 6, 0); litI.setColorAt(nlit++, col.setHex([0xf4f2ee, 0xe9e4d6, 0xd94a3a, 0x3d6fb6, 0xf2d04a, 0x8a8f99][Math.floor(R() * 6)])); }
      else { const lying = R() < 0.75, r = 0.065 + R() * 0.02, h = 0.12 + R() * 0.04; put(canI, ncan, x, y + (lying ? r : h / 2), z, r * 2, h, r * 2, lying ? Math.PI / 2 : 0, R() * 6, 0); canI.setColorAt(ncan++, col.setHex([0xc8c9cc, 0xd0021b, 0x2a62c9, 0xf3f1ea, 0x1f7a3a][Math.floor(R() * 5)])); }
    }
  };
  scatter(C.curb + 0.05, C.curb + 0.45, urban ? 50 : 25, true); scatter(C.road[1] - 0.45, C.road[1] - 0.05, urban ? 50 : 25, true);
  scatter(C.sw2[0] + 0.3, C.sw2[1] - 0.3, urban ? 70 : 30, false); scatter(C.sw[0] + 0.3, C.sw[1] - 0.6, urban ? 40 : 20, false);
  fin(bagI, nbag); fin(cardI, ncard); fin(litI, nlit); fin(canI, ncan);

  // ---------- 가로 시설물 ----------
  const binI = inst(BOX, mat(0x2f5d50, { metal: 0.3, rough: 0.5 }), 12, null), lidI = inst(BOX, mat(0x8a8f99, { metal: 0.6 }), 12, null), benchI = inst(BOX, mat(0x8b6a48, { tex: 'ply' }), 12, null), legI = inst(BOX, mat(0x3a3b3e, { metal: 0.5 }), 24, null);
  const hydI = inst(CYL, mat(0xd0261d, { rough: 0.5, metal: 0.2 }), 6, null);
  let nbin = 0, nben = 0, nleg = 0, nhy = 0;
  for (let z = -ZC + 18; z < ZC - 6; z += 48) {
    const x = C.sw2[0] + 0.9; [0, 0.62].forEach(o => { put(binI, nbin, x, 0.18 + 0.48, z + o, 0.55, 0.96, 0.55); put(lidI, nbin++, x, 0.18 + 1.0, z + o, 0.6, 0.08, 0.6); });
    if (urban) { const bz = z + 8; put(benchI, nben++, x + 0.35, 0.62, bz, 0.5, 0.06, 1.8); put(benchI, nben++, x + 0.6, 0.95, bz, 0.06, 0.4, 1.8); [-0.75, 0.75].forEach(o => put(legI, nleg++, x + 0.4, 0.4, bz + o, 0.5, 0.44, 0.06)); }
  }
  for (let z = -ZC + 30; z < ZC; z += 90) { put(hydI, nhy++, C.sw2[0] + 0.5, 0.18 + 0.4, z, 0.3, 0.8, 0.3); put(hydI, nhy++, C.sw2[0] + 0.5, 0.18 + 0.86, z, 0.2, 0.14, 0.2); }
  fin(binI, nbin); fin(lidI, nbin); fin(benchI, nben); fin(legI, nleg); fin(hydI, nhy);
  // 배달 오토바이 (상가 앞 보도)
  const mbBody = inst(BOX, mat(0xffffff, { metal: 0.3, rough: 0.4 }), 8, null), mbWheel = inst(CYL, mat(0x1b1b1d, { rough: 0.8 }), 16, null), mbBox = inst(BOX, mat(0xf2f2f0), 8, null);
  let nmb = 0;
  if (urban) for (let k = 0; k < 5; k++) {
    const x = C.sw2[1] - 1.0 - R() * 0.6, z = -ZC * 0.6 + R() * ZC * 1.4, a = (R() - 0.5) * 0.5 + Math.PI / 2;
    put(mbBody, nmb, x, 0.18 + 0.55, z, 0.5, 0.5, 1.5, 0, a - Math.PI / 2, 0); mbBody.setColorAt(nmb, col.setHex([0xd0021b, 0xf4f2ee, 0x2a62c9, 0x1d1d1f][k % 4]));
    [-0.6, 0.6].forEach((o, j) => put(mbWheel, nmb * 2 + j, x + Math.cos(a) * 0, 0.18 + 0.28, z + o, 0.56, 0.12, 0.56, 0, 0, Math.PI / 2));
    put(mbBox, nmb, x, 0.18 + 1.05, z + 0.55, 0.5, 0.45, 0.5); mbBox.setColorAt(nmb, col.setHex([0xf2f2f0, 0x22b8c2, 0xffd400, 0xe85a1b][k % 4])); nmb++;
  }
  fin(mbBody, nmb); fin(mbWheel, nmb * 2); fin(mbBox, nmb);
  // 교통 표지판: 기둥 + 원판(파랑 지시 · 빨강 금지) + 주차 금지 판
  { const pI = inst(CYL, mat(0x9aa0a6, { metal: 0.6, rough: 0.4 }), 6, null), dI = inst(CYL, mat(0xffffff, { em: 0.15 }), 6, null); let n = 0;
    [[C.curb - 0.35, zx - 16, 0x1f5fae], [C.road[1] + 0.35, zx + 16, 0x1f5fae], [C.curb - 0.35, -ZC * 0.5, 0xd0261d], [C.road[1] + 0.35, ZC * 0.45, 0xd0261d]].forEach(([x, z, c]) => { put(pI, n, x, 0.18 + 1.4, z, 0.08, 2.8, 0.08); put(dI, n, x, 2.75, z, 0.75, 0.04, 0.75, 0, 0, Math.PI / 2); dI.setColorAt(n, col.setHex(c)); n++; });
    fin(pI, n); fin(dI, n); }
  // 점자 블록 (횡단보도 끝, 점형) · 차로 화살표 · 경계석 낮춤 표시
  { const tI = inst(BOX, mat(0xe9b93a, { rough: 0.7 }), 8, null); let n = 0;
    [[C.curb - 1.4, C.curb - 0.25], [C.road[1] + 0.25, C.road[1] + 1.4]].forEach(([a, b]) => { put(tI, n++, (a + b) / 2, 0.19, zx, b - a, 0.03, 4.2); });
    fin(tI, n);
    const white = mat(0xeeeeee, { em: 0.25 }), arI = inst(BOX, white, 30, null), ahI = inst(BOX, white, 60, null); let na2 = 0, nh = 0;
    C.lanes.forEach(L => { const cx = (L.x0 + L.x1) / 2, d = L.dir, z0 = zx - d * 18; put(arI, na2++, cx, 0.115, z0, 0.18, 0.02, 4.2); [-1, 1].forEach(s => put(ahI, nh++, cx + s * 0.32, 0.115, z0 + d * 2.0, 0.16, 0.02, 1.2, 0, s * d * 0.6, 0)); });
    fin(arI, na2); fin(ahI, nh); }

  // ---------- 인접 건물: 한글 간판 · 실외기 · 가스 배관 · 빗물 자국 ----------
  if (nb && nb.h > 6) {
    const face = nb.x1 + 0.06, z0 = -pd / 2 + 2, z1 = pd / 2 - 8, n = Math.max(2, Math.floor((z1 - z0) / 7));
    const shopName = () => SHOP[Math.floor(R() * SHOP.length)];
    // 2~4층 가로 간판 · 세로 간판 (건물 길이 따라)
    const floors = Math.min(4, Math.floor(nb.h / 3.4));
    for (let f = 1; f < floors; f++) for (let k = 0; k < n; k++) {
      if (R() < 0.35) continue;
      const zz = z0 + (k + 0.5) * (z1 - z0) / n, vert = R() < 0.3, txt = shopName(), bg = SIGN_BG[Math.floor(R() * SIGN_BG.length)], t = signTex(txt, bg, vert, k * 13 + f); texs.push(t);
      const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.12 }); mats.push(m);
      const w = vert ? 0.9 : 4.6, h = vert ? 3.2 : 1.05, g = new THREE.PlaneGeometry(w, h); geos.push(g);
      const s = new THREE.Mesh(g, m); s.rotation.y = Math.PI / 2; s.position.set(face + (vert ? 0.7 : 0.02), f * 3.4 + (vert ? 1.6 : 2.35), zz); root.add(s);
      if (vert) { const s2 = s.clone(); s2.rotation.y = -Math.PI / 2; s2.position.x -= 0.01; root.add(s2); const bk = new THREE.Mesh(BOX, mat(0x3a3b3e)); bk.scale.set(0.7, 0.06, 0.06); bk.position.set(face + 0.35, f * 3.4 + 3.0, zz); root.add(bk); }
    }
    // 실외기 (창 옆 받침대 위) · 노란 가스 배관 (세로·가로)
    const acI = inst(BOX, mat(0xdcdad4, { metal: 0.2, rough: 0.6 }), 60, null), acG = inst(BOX, mat(0x55585c, { metal: 0.4 }), 60, null), gasI = inst(BOX, mat(0xe8b923, { metal: 0.3, rough: 0.5 }), 40, null), rustI = inst(BOX, mat(0x7a4a2a, { op: 0.22, rough: 1 }), 60, null);
    let nac = 0, ng = 0, nr = 0;
    for (let e = 4.4; e < nb.h - 2 && nac < 58; e += 3.4) for (let k = 0; k < n && nac < 58; k++) {
      if (R() < 0.45) continue; const zz = z0 + (k + 0.15 + R() * 0.7) * (z1 - z0) / n;
      put(acI, nac, face + 0.42, e + 0.35, zz, 0.75, 0.6, 0.85); put(acG, nac++, face + 0.82, e + 0.35, zz, 0.02, 0.5, 0.6);
      if (R() < 0.5 && nr < 58) put(rustI, nr++, face + 0.03, e - 0.9, zz + (R() - 0.5) * 0.4, 0.01, 1.8 + R() * 1.6, 0.05 + R() * 0.08); // 녹물 자국
    }
    for (let k = 0; k < 3; k++) { const zz = z0 + (k + 0.3) * (z1 - z0) / 3; put(gasI, ng++, face + 0.12, nb.h / 2, zz, 0.09, nb.h - 1, 0.09); for (let e = 3.6; e < nb.h - 1; e += 3.4) put(gasI, ng++, face + 0.12, e, zz + 0.9, 0.09, 0.09, 1.8); }
    fin(acI, nac); fin(acG, nac); fin(gasI, ng); fin(rustI, nr);
  }

  return { labels, dispose() { geos.forEach(g => g.dispose()); mats.forEach(m => m.dispose()); texs.forEach(t => t.dispose()); } };
}
