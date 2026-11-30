// 공법 시뮬레이터의 넓은 주변 맥락: 입지(택지)의 실제 지도(OpenStreetMap: 건물·도로·철도·물·녹지·산)를
// 시뮬레이션 좌표(x 단면 가로, z 대로 방향, 대표 동 중심이 (건물 가운데, 0))로 옮겨, 현장 둘레의 가로 모형(city3d) 바깥을 채운다.
// 같은 매스 배치의 다른 동은 '계획 동'(반투명 볼륨)으로 제자리에 세운다.
// 지도가 아직 없으면(받는 중·끔·실패) 주변을 지어내지 않고 빈 땅으로 둔다 (ctxload.js).
import * as THREE from 'three';
import { buildContext } from '../sim/scene/context3d.js';
import { inPoly, densify } from '../sim/ctxmodel.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { floorParts, formKey } from '../sim/gesture.js';
import { simTex } from './simtex.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

// 실제 좌표(월드: x 동, z 남, 택지 중심 원점) → 시뮬레이션 좌표 변환
// G: sectionGeom, roadX: 가로 모형 대로 중심의 x
export function simFrame(plan, ctx, G, roadX) {
  const r = G.main.rect, cu = (r.u0 + r.u1) / 2, cv = (r.v0 + r.v1) / 2;
  const c = plan.toWorld(cu, cv), o = plan.toWorld(0, 0);
  const uAx = (() => { const p = plan.toWorld(1, 0); return [p[0] - o[0], p[1] - o[1]]; })(), vAx = (() => { const p = plan.toWorld(0, 1); return [p[0] - o[0], p[1] - o[1]]; })();
  // 단면(x)은 건물의 짧은 변 방향
  let ex = (r.u1 - r.u0) <= (r.v1 - r.v0) ? uAx : vAx;
  // +x는 가장 가까운 큰길 쪽: 그 축과 거의 직각으로 지나는 큰길 중 가장 가까운 것
  let best = null;
  (ctx.roads || []).forEach(rd => {
    const big = (rd.rank != null ? rd.rank <= 2 : false) || (rd.w || 0) >= 14;
    if (!big || rd.bridge) return;
    for (let i = 1; i < rd.pts.length; i++) {
      const a = rd.pts[i - 1], b = rd.pts[i], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz; if (L2 < 1) continue;
      const t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dz) / L2)), px = a[0] + dx * t, pz = a[1] + dz * t;
      const d = Math.hypot(px - c[0], pz - c[1]), L = Math.sqrt(L2), par = Math.abs((dx * ex[0] + dz * ex[1]) / L);
      if (par > 0.55 || d > 260) continue; // 단면 방향과 나란한 길은 대로가 아니다
      if (!best || d < best.d) best = { d, p: [px, pz], w: rd.w || 20 };
    }
  });
  if (best && dot([best.p[0] - c[0], best.p[1] - c[1]], ex) < 0) ex = [-ex[0], -ex[1]];
  const ez = [-ex[1], ex[0]];
  const bxc = (G.bx0 + G.bx1) / 2;
  // 실제 대로 중심을 가로 모형의 대로에 맞춘다 (차이가 크면 그대로 둔다: 모형 가로는 실제 길과 다를 수 있다)
  let shift = 0;
  if (best && roadX != null) { const real = bxc + dot([best.p[0] - c[0], best.p[1] - c[1]], ex); if (Math.abs(roadX - real) < 45) shift = roadX - real; }
  const to = (p) => { const d = [p[0] - c[0], p[1] - c[1]]; return [bxc + shift + dot(d, ex), dot(d, ez)]; };
  return { to, ex, ez, c, bxc, shift, road: best };
}

// 지도 → 시뮬레이션 좌표 사본. zone: 가로 모형이 차지하는 직사각형(여기 안의 지형지물은 지운다), xMid만큼 옮겨 원점 근처로
function transformCtx(ctx, F, zone, xMid) {
  const T = (p) => { const q = F.to(p); return [q[0] - xMid, q[1]]; };
  const zx0 = zone.x0 - xMid, zx1 = zone.x1 - xMid, inZ = (x, z, m = 0) => x > zx0 - m && x < zx1 + m && z > zone.z0 - m && z < zone.z1 + m;
  const ringT = (ring) => ring.map(T);
  const hitsZone = (ring) => ring.some(([x, z]) => inZ(x, z, 4)) || [[zx0, zone.z0], [zx1, zone.z0], [zx1, zone.z1], [zx0, zone.z1]].some(([x, z]) => inPoly(x, z, ring));
  const buildings = [];
  (ctx.buildings || []).forEach(b => { if (!b.ring || b.ring.length < 3) return; const ring = ringT(b.ring); if (hitsZone(ring)) return; buildings.push({ ...b, ring, holes: (b.holes || []).map(ringT) }); });
  const cut = (list) => {
    const out = [];
    (list || []).forEach(r => {
      const pts = densify(r.pts.map(T), 20); let cur = [];
      pts.forEach(p => { if (inZ(p[0], p[1], 1)) { if (cur.length > 1) out.push({ ...r, pts: cur }); cur = []; } else cur.push(p); });
      if (cur.length > 1) out.push({ ...r, pts: cur });
    });
    return out;
  };
  const poly = (list) => (list || []).map(g => ({ ...g, outer: ringT(g.outer), holes: (g.holes || []).map(ringT) }));
  return {
    source: ctx.source,
    buildings,
    roads: cut(ctx.roads),
    rails: cut(ctx.rails), streams: cut(ctx.streams),
    water: poly(ctx.water), green: poly(ctx.green),
    peaks: (ctx.peaks || []).map(p => { const [x, z] = T([p.x, p.z]); return { ...p, x, z }; }),
    labels: (ctx.labels || []).map(l => { const [x, z] = T([l.x, l.z]); return { ...l, x, z }; }),
    crossings: [],
  };
}

// 주변 맥락 만들기. 반환: { group, mask, dispose, stats, labels, key }
// opts: { plan, gen, G, roadX, zone: {x0,x1,z0,z1}, near: {x0,x1,z0,z1}(땅 덩어리, 지면에 구멍), P(팔레트), lite, renderer }
export function buildSimContext(ctx, opts) {
  const { plan, gen, G, roadX, roadW = 14, zone, near, P, lite, renderer } = opts;
  const F = simFrame(plan, ctx, G, roadX);
  const xMid = (zone.x0 + zone.x1) / 2;
  const ctxT = transformCtx(ctx, F, zone, xMid);
  const planSim = {
    key: 'sim', rotDeg: 0, cos: 1, sin: 0, site: plan.site, lat: plan.lat,
    SITE: { u0: zone.x0 - xMid, u1: zone.x1 - xMid, v0: zone.z0, v1: zone.z1 },
    toWorld: (u, v) => [u, v], toSite: (x, z) => [x, z],
  };
  const c3 = buildContext(ctxT, planSim, P, { lite, maxTex: renderer.capabilities.maxTextureSize, aniso: Math.min(8, renderer.capabilities.getMaxAnisotropy() || 4) });
  const group = new THREE.Group(); group.name = 'sim-context';
  c3.group.position.x = xMid; group.add(c3.group);
  // 지면에 구멍: 현장 흙 덩어리 위는 지도 지면을 그리지 않는다 (스텐실)
  c3.stencilMats.forEach(m => Object.assign(m, { stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1, stencilWriteMask: 0xff, stencilFuncMask: 0xff, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp }));
  const maskM = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, side: THREE.DoubleSide });
  const maskG = new THREE.PlaneGeometry(near.x1 - near.x0, near.z1 - near.z0).rotateX(-Math.PI / 2);
  const mask = new THREE.Mesh(maskG, maskM); mask.position.set((near.x0 + near.x1) / 2, 0.02, (near.z0 + near.z1) / 2); mask.renderOrder = -50; mask.userData.noAO = true; group.add(mask);
  // 같은 배치의 다른 동: 반투명 계획 볼륨 + 윤곽
  const planG = new THREE.Group(); planG.name = 'plan-others'; group.add(planG);
  const pm = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.6, transparent: true, opacity: 0.5, depthWrite: false });
  // 층마다 쌓은 판은 서로 겹쳐 뿌옇게 보이지 않도록 깊이를 쓴다
  const pmG = pm.clone(); pmG.depthWrite = true; pmG.opacity = 0.62;
  const lm = new THREE.LineBasicMaterial({ color: 0x5b5e63, transparent: true, opacity: 0.55 });
  const geos = [];
  let nPlan = 0;
  const main = G.main;
  // 단지 전체 공사: 다른 동도 공정표대로 층마다 올라간다 (골조 → 외장 마감, 아직 안 지은 층은 반투명 계획 볼륨)
  // 층마다 두 조각: 슬래브 끝(띠) + 0.35m 들인 창 띠 → 골조 단계에는 층 띠가 드러나고, 마감되면 창 띠가 유리색이 된다
  const fin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.08 });
  const str = new THREE.MeshStandardMaterial({ color: 0xb8b5ad, roughness: 0.92 });
  const mastM = new THREE.MeshStandardMaterial({ color: 0xf2b134, roughness: 0.6, metalness: 0.3 });
  const planL = new THREE.LineBasicMaterial({ color: 0x6b6f75, transparent: true, opacity: 0.32 }), padM = new THREE.MeshStandardMaterial({ color: 0x8b7556, roughness: 1 });
  const prog = [], bounds = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity, h: 0 };
  const ringsOf = (b, f, inset) => {
    if (b.parts && b.parts.length) return floorParts(b, f).map(q => {
      const c = Math.cos(q.a || 0), sn = Math.sin(q.a || 0), hw = Math.max(0.5, q.w / 2 - inset), hd = Math.max(0.5, q.d / 2 - inset);
      return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => F.to(plan.toWorld(q.cu + su * hw * c - sv * hd * sn, q.cv + su * hw * sn + sv * hd * c)));
    });
    const R = b.rect; return [[[R.u0 + inset, R.v0 + inset], [R.u1 - inset, R.v0 + inset], [R.u1 - inset, R.v1 - inset], [R.u0 + inset, R.v1 - inset]].map(([u, v]) => F.to(plan.toWorld(u, v)))];
  };
  const ext = (ring, y0, y1, col) => {
    const g0 = new THREE.ExtrudeGeometry(new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: Math.max(0.05, y1 - y0), bevelEnabled: false });
    g0.rotateX(-Math.PI / 2); g0.translate(0, y0, 0); const g = g0.index ? g0.toNonIndexed() : g0; if (g !== g0) g0.dispose();
    const n = g.attributes.position.count, cs = new Float32Array(n * 3); for (let i = 0; i < n; i++) cs.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(cs, 3));
    g.deleteAttribute('uv'); return g;
  };
  const SPAN = [0.93, 0.92, 0.89], GLASS = [0.36, 0.47, 0.56], SOLID = [0.86, 0.84, 0.8];
  (gen && gen.bldgs ? gen.bldgs : []).forEach((b, bi) => {
    if (b === main || b.kind === 'basement' || !b.rect) return;
    const h = b.height || (b.floors && b.floors.length ? b.floors[b.floors.length - 1].y1 : 0); if (!(h > 2)) return;
    const R = b.rect, cs = [[R.u0, R.v0], [R.u1, R.v0], [R.u1, R.v1], [R.u0, R.v1]].map(([u, v]) => F.to(plan.toWorld(u, v)));
    if (cs.some(([x, z]) => x > zone.x0 - 2 && x < zone.x1 + 2 && z > zone.z0 - 2 && z < zone.z1 + 2)) return;
    const fl = (b.floors && b.floors.length ? b.floors : [{ y0: 0, y1: h }]);
    const glassy = !['whs', 'ramp', 'dock', 'tank', 'stack', 'rack', 'column', 'hrsg', 'fab', 'dhall', 'turbine', 'furnace'].includes(b.kind);
    const pieces = [], off = [0], lpos = [], loff = [0];
    fl.forEach(f => {
      const y0 = f.y0 ?? 0, y1 = f.y1 ?? h, band = Math.min(0.5, (y1 - y0) * 0.18);
      if (y1 > y0 + 0.1) {
        ringsOf(b, f, 0).forEach(r => pieces.push(ext(r, y1 - band, y1, SPAN)));
        ringsOf(b, f, f.roof ? 0.6 : 0.35).forEach(r => pieces.push(ext(r, y0, y1 - band, glassy && !f.roof ? GLASS : SOLID)));
      }
      off.push(pieces.reduce((n, g) => n + g.attributes.position.count, 0));
      // 아직 안 지은 층: 반투명 덩어리 대신 층 윤곽선만 (계획선)
      if (y1 > y0 + 0.1) ringsOf(b, f, 0).forEach(r => { for (let k = 0; k < r.length; k++) { const a = r[k], c = r[(k + 1) % r.length]; lpos.push(a[0], y1, a[1], c[0], y1, c[1]); if (f === fl[0] || k % 2 === 0) lpos.push(a[0], y0, a[1], a[0], y1, a[1]); } });
      loff.push(lpos.length / 3);
    });
    if (!pieces.length) return;
    const g = mergeGeometries(pieces); pieces.forEach(x => x.dispose()); if (!g) return;
    g.computeBoundingSphere();
    // 같은 정점 버퍼를 세 개의 그리기 범위로: 마감 / 골조 / 계획
    const view = (m, ro) => { const v = new THREE.BufferGeometry(); Object.entries(g.attributes).forEach(([k, a]) => v.setAttribute(k, a)); v.boundingSphere = g.boundingSphere; geos.push(v); const o = new THREE.Mesh(v, m); o.renderOrder = ro; o.castShadow = m !== pmG; planG.add(o); return o; };
    const oF = view(fin, 1), oS = view(str, 1);
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lpos, 3)); geos.push(lg);
    const oG = new THREE.LineSegments(lg, planL); oG.frustumCulled = false; planG.add(oG);
    // 터파기·기초 중인 동: 흙바닥 패드 + 가설 울타리 (아직 땅 위로 안 올라온 동도 공사 중으로 보이게)
    const padG = new THREE.ExtrudeGeometry(new THREE.Shape(cs.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: 0.12, bevelEnabled: false }); padG.rotateX(-Math.PI / 2); padG.translate(0, 0.02, 0); geos.push(padG);
    const pad = new THREE.Mesh(padG, padM); pad.visible = false; pad.receiveShadow = true; planG.add(pad);
    geos.push(g);
    // 타워크레인(골조 중인 동): 마스트 + 지브. 동 판 한쪽 바깥에 선다
    const ctr = cs.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]), e0 = [cs[1][0] - cs[0][0], cs[1][1] - cs[0][1]], L0 = Math.hypot(...e0) || 1;
    const mx = ctr[0] - (cs[3][0] - cs[0][0]) * 0.5 - (cs[3][0] - cs[0][0]) / (Math.hypot(cs[3][0] - cs[0][0], cs[3][1] - cs[0][1]) || 1) * 4, mz = ctr[1] - (cs[3][1] - cs[0][1]) * 0.5 - (cs[3][1] - cs[0][1]) / (Math.hypot(cs[3][0] - cs[0][0], cs[3][1] - cs[0][1]) || 1) * 4;
    const crane = new THREE.Group(); crane.visible = false; planG.add(crane);
    const mast = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1, 1.8), mastM); mast.castShadow = true; crane.add(mast); geos.push(mast.geometry);
    const jibL = Math.max(30, Math.min(60, L0 * 1.1)), jib = new THREE.Mesh(new THREE.BoxGeometry(jibL + 12, 1.4, 1.2), mastM); jib.castShadow = true; crane.add(jib); geos.push(jib.geometry);
    crane.position.set(mx, 0, mz); jib.rotation.y = -Math.atan2(e0[1], e0[0]);
    jib.position.set(Math.cos(Math.atan2(e0[1], e0[0])) * (jibL / 2 - 6), 0, Math.sin(Math.atan2(e0[1], e0[0])) * (jibL / 2 - 6));
    prog.push({ bi, fl, off, loff, oF, oS, oG, pad, crane, mast, jib, h, n: off[off.length - 1] });
    cs.forEach(([x, z]) => { bounds.x0 = Math.min(bounds.x0, x); bounds.x1 = Math.max(bounds.x1, x); bounds.z0 = Math.min(bounds.z0, z); bounds.z1 = Math.max(bounds.z1, z); }); bounds.h = Math.max(bounds.h, h);
    nPlan++;
  });
  // tau: 공정표의 날(일), S: schedule 결과. 층별 골조 완료(fEnd)·창호 완료(tWin) 기준
  let lastK = '';
  const update = (tau, S) => {
    const key = `${Math.round(tau)}|${S ? S.end : 0}`; if (key === lastK) return; lastK = key;
    prog.forEach(q => {
      const rec = S && S.blds ? S.blds.get(q.bi) : null;
      let nS = 0, nF = 0;
      if (rec && rec.floors) {
        rec.floors.forEach((fi, k) => { const e = Array.isArray(rec.fEnd[k]) ? rec.fEnd[k][1] : rec.fEnd[k]; if (e <= tau) nS = Math.max(nS, fi + 1); const w = rec.tWin && rec.tWin[k]; if (w && w[1] <= tau) nF = Math.max(nF, fi + 1); });
        if (tau >= rec.structEnd) nS = q.fl.length; if (tau >= rec.skinE) nF = q.fl.length;
      } else if (!S) { nS = nF = q.fl.length; }
      nF = Math.min(nF, nS);
      q.oF.geometry.setDrawRange(0, q.off[nF]); q.oS.geometry.setDrawRange(q.off[nF], q.off[nS] - q.off[nF]); q.oG.geometry.setDrawRange(q.loff[nS], q.loff[q.loff.length - 1] - q.loff[nS]);
      q.oF.visible = nF > 0; q.oS.visible = nS > nF; q.oG.visible = nS < q.fl.length; q.pad.visible = !!rec && tau >= rec.structStart - 150 && nS < q.fl.length;
      const up = rec && tau >= rec.structStart - 20 && tau < rec.structEnd + 15;
      q.crane.visible = !!up;
      if (up) { const top = nS > 0 ? (q.fl[nS - 1].y1 ?? q.h) : 0, H = Math.max(top, 0) + 14; q.mast.scale.y = H; q.mast.position.y = H / 2; q.jib.position.y = H + 0.7; }
    });
  };
  update(Infinity, null);
  // 끊긴 도로 잇기: 가로 모형의 대로 끝(z = ±ZC)과, 모형 자리에서 잘린 지도 도로의 끝을 부드러운 띠로 잇는다
  const joinM = new THREE.MeshStandardMaterial({ color: 0x55575b, roughness: 0.92, map: simTex('asph'), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); let nJoin = 0;
  if (roadX != null) {
    [zone.z0, zone.z1].forEach(zb => {
      const sgn = Math.sign(zb) || 1; let best = null;
      ctxT.roads.forEach(rd => {
        if (rd.bridge || rd.tunnel) return;
        [[rd.pts[0], rd.pts[1], rd.pts], [rd.pts[rd.pts.length - 1], rd.pts[rd.pts.length - 2], rd.pts.slice().reverse()]].forEach(([e, nx, line]) => {
          if (!e || !nx) return; const x = e[0] + xMid, z = e[1];
          if (Math.abs(z - zb) > 24 || Math.abs(x - roadX) > 70) return;
          const d = Math.hypot(x - roadX, z - zb), w = rd.w || 8; if (w < 3 || d > 45 || (rd.rank != null && rd.rank > 3)) return; const ddx = e[0] - nx[0], ddz = e[1] - nx[1], outward = Math.sign(ddz) === -sgn && Math.abs(ddz) >= 0.4 * Math.hypot(ddx, ddz); // 바깥으로 뻗는 길을 먼저
          const sc = d - w * 2 + (outward ? 0 : 25) + (rd.rank != null ? rd.rank * 4 : 8); if (!best || sc < best.sc) best = { sc, x, z, w, dx: e[0] - nx[0], dz: e[1] - nx[1], line };
        });
      });
      if (!best) return;
      // 지도 도로 위로 20m쯤 더 겹쳐 들어가 이어 붙인다 (폭이 다를 때 급하게 좁아지지 않게)
      { let left = 20; const P2 = best.line; for (let i = 1; i < P2.length && left > 0; i++) { const a2 = P2[i - 1], b2 = P2[i], sl = Math.hypot(b2[0] - a2[0], b2[1] - a2[1]); if (sl < 1e-3) continue; const t = Math.min(1, left / sl); best.x = a2[0] + (b2[0] - a2[0]) * t + xMid; best.z = a2[1] + (b2[1] - a2[1]) * t; best.dx = a2[0] - b2[0]; best.dz = a2[1] - b2[1]; left -= sl; } }
      const A = [roadX, zb - sgn * 0.5], B = [best.x, best.z], L = Math.hypot(B[0] - A[0], B[1] - A[1]) + 6, dl = Math.hypot(best.dx, best.dz) || 1;
      const tA = [0, sgn * L * 0.8], tB = [-best.dx / dl * L * 0.8, -best.dz / dl * L * 0.8]; // A: 바깥으로, B: 지도 도로가 뻗는 방향 // B에서 지도 도로 안쪽으로 들어가는 방향의 반대 = 이어지는 방향
      const N = 14, pos = [], idx = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N, h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
        const px = h00 * A[0] + h10 * tA[0] + h01 * B[0] + h11 * tB[0], pz = h00 * A[1] + h10 * tA[1] + h01 * B[1] + h11 * tB[1];
        const d0 = 6 * t ** 2 - 6 * t, d1 = 3 * t ** 2 - 4 * t + 1, d2 = -6 * t ** 2 + 6 * t, d3 = 3 * t ** 2 - 2 * t;
        const vx = d0 * A[0] + d1 * tA[0] + d2 * B[0] + d3 * tB[0], vz = d0 * A[1] + d1 * tA[1] + d2 * B[1] + d3 * tB[1], vl = Math.hypot(vx, vz) || 1;
        const w = (roadW * (1 - t) + best.w * t) / 2, ox = -vz / vl * w, oz = vx / vl * w;
        pos.push(px + ox, 0.07, pz + oz, px - ox, 0.07, pz - oz);
        if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      }
      // 위를 보게 감기 (아래를 보면 뒷면 법선이 뒤집혀 검게 보인다)
      { const ax = pos[3] - pos[0], az = pos[5] - pos[2], bx = pos[6] - pos[0], bz = pos[8] - pos[2]; if (az * bx - ax * bz < 0) for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } }
      const uv = []; for (let k = 0; k < pos.length; k += 3) uv.push(pos[k] / 6, pos[k + 2] / 6);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const nm = new Float32Array(pos.length); for (let k = 1; k < nm.length; k += 3) nm[k] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nm, 3));
      geos.push(g); const m = new THREE.Mesh(g, joinM); m.receiveShadow = true; group.add(m); nJoin++;
    });
  }
  const labels = c3.labels.filter(l => l.text).map(l => ({ t: l.text, p: [l.x + xMid, (l.y || 0) + 14, l.z], cls: 'ctx' }));
  return {
    group, mask, labels, frame: F, update, bounds: prog.length ? bounds : null,
    stats: { ...c3.stats, plan: nPlan, shift: F.shift, joins: nJoin },
    dispose() { c3.dispose(); maskG.dispose(); maskM.dispose(); pm.dispose(); pmG.dispose(); lm.dispose(); fin.dispose(); str.dispose(); mastM.dispose(); planL.dispose(); padM.dispose(); joinM.dispose(); geos.forEach(g => g.dispose()); },
  };
}
