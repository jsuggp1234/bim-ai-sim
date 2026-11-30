// IFC 원자료(ifcread.js) → 시뮬레이션이 쓰는 설계 모델: 지상·지하 층마다 층고·바닥 면적·평면 윤곽, 요소 수, 분류 안 된 요소.
// web-ifc에 기대지 않는 순수 함수라 테스트에서 가짜 원자료로도 확인할 수 있다. 대지 경계(좌표 붙여넣기)도 여기서 푼다.

const VERT = new Set(['wall', 'column', 'curtain', 'proxy', 'stair', 'lift']);
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---------- 평면 기하 ----------
// 볼록 껍질 (Andrew monotone chain), 점: [x, z]
export function hull(pts) {
  const P = pts.filter(p => isFinite(p[0]) && isFinite(p[1])).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
// 다각형 면적 (신발끈 공식)
export function polyArea(poly) {
  let s = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}
// 최소 면적 외접 사각형 (볼록 껍질 변 방향만 보면 된다). angle: 긴 변 방향(도), w ≥ d
export function mbr(poly) {
  const H = poly.length > 3 ? hull(poly) : poly;
  if (H.length < 2) return { w: 0, d: 0, angle: 0, cx: H[0] ? H[0][0] : 0, cz: H[0] ? H[0][1] : 0 };
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length], th = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(th), s = Math.sin(th);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    H.forEach(p => { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A - 1e-9) {
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      best = { A, th, w: u1 - u0, d: v1 - v0, cx: cu * c - cv * s, cz: cu * s + cv * c };
    }
  }
  let { w, d, th } = best;
  if (d > w) { [w, d] = [d, w]; th += Math.PI / 2; }
  let angle = th * 180 / Math.PI; angle = ((angle % 180) + 180) % 180; if (angle > 90) angle -= 180;
  return { w, d, angle, cx: best.cx, cz: best.cz };
}

// ---------- IFC 원자료 → 모델 ----------
/**
 * @param raw readIFC() 결과
 * @param name 파일 이름
 */
export function modelFromIFC(raw, name = 'model.ifc') {
  const warn = [];
  const els = raw.elements || [];
  let st = (raw.storeys || []).filter(s => s.elev != null).map(s => ({ ...s, els: [] })).sort((a, b) => a.elev - b.elev);
  if (!st.length) {
    // 층 정보가 없으면 요소 높이로 3.5m 띠를 만들어 층을 추정한다
    const y0 = Math.min(...els.map(e => e.y0)), y1 = Math.max(...els.map(e => e.y1));
    const n = Math.max(1, Math.round((y1 - y0) / 3.5));
    st = Array.from({ length: n }, (_, i) => ({ id: -1 - i, name: `${i + 1}F (추정)`, elev: y0 + i * (y1 - y0) / n, els: [] }));
    warn.push('층(IfcBuildingStorey)이 없어 요소 높이로 층을 나눴습니다');
  }
  const byId = new Map(st.map(s => [s.id, s]));
  // 형상 좌표와 층 표고의 차이 (파일마다 기준점이 다름): 층에 담긴 벽·기둥 바닥 높이 − 층 표고의 중앙값
  const off = median(els.filter(e => VERT.has(e.group) && byId.has(e.storey)).map(e => e.y0 - byId.get(e.storey).elev).filter(v => Math.abs(v) < 6));
  st.forEach(s => { s.y = s.elev + off; });
  // 층에 담기지 않은 요소: 바닥 높이로 층을 정한다
  const at = (y) => { let k = 0; st.forEach((s, i) => { if (s.y <= y + 0.3) k = i; }); return st[k]; };
  els.forEach(e => { const s = byId.get(e.storey) || at(e.y0); s.els.push(e); });
  // 실제 층: 서 있는 요소(벽·기둥·커튼월 등, 높이 1.5m 이상)가 있는 층. 나머지(지붕 기준선·파라펫 레벨)는 높이 계산에만 쓴다
  const isFloor = (s) => s.els.some(e => VERT.has(e.group) && e.y1 - e.y0 > 1.5);
  const floorsRaw = st.filter(isFloor);
  if (!floorsRaw.length) return { error: '벽·기둥 같은 서 있는 요소를 찾지 못했습니다. 건축 모델(IFC)인지 확인해 주세요.' };
  // 1층(지상 기준): 표고가 0에 가장 가까운 실제 층. 이름에 1F·GL·Level 1·지상1층이 있으면 그 층
  const named = floorsRaw.find(s => /^(1F|L0?1|GL|GF|Level 1|Ground|지상\s*1층|1층)\b/i.test(String(s.short || s.name).trim()));
  const ground = named || floorsRaw.reduce((b, s) => (Math.abs(s.elev) < Math.abs(b.elev) ? s : b), floorsRaw[0]);
  // 바닥판: 윗면 높이가 그 층 표고 ±0.6m인 슬래브 (어느 층에 담겼든)
  const slabs = els.filter(e => e.group === 'slab' && e.up > 0);
  const out = floorsRaw.map((s, i) => {
    const nextY = i + 1 < floorsRaw.length ? floorsRaw[i + 1].y : null;
    const vert = s.els.filter(e => VERT.has(e.group));
    const topV = Math.max(...vert.map(e => e.y1));
    // 층고: 다음 층 표고와의 차이, 맨 위 층은 서 있는 요소의 꼭대기까지 (2.4~12m)
    const auxAbove = st.find(x => x.y > s.y + 2 && (nextY == null || x.y < nextY));
    let h = nextY != null ? nextY - s.y : auxAbove ? auxAbove.y - s.y : topV - s.y;
    h = clamp(h, 2.4, 12);
    const pts = [];
    s.els.forEach(e => { if (VERT.has(e.group) || e.group === 'slab') e.pts.forEach(p => pts.push(p)); });
    const H = hull(pts), hullArea = polyArea(H);
    // 바닥판 윗면: 층 표고 ±0.6m 높이에 있는, 위를 보는 면만 (기초·단차 아랫면은 뺀다)
    // 슬래브마다 그 범위에서 가장 높은 면 하나만 센다 (같은 판의 단차·겹친 조각을 두 번 세지 않게)
    const slabArea = slabs.reduce((a, e) => { const c = Object.entries(e.upY || { [e.y1]: e.up }).filter(([y]) => Math.abs(+y - s.y) <= 0.6).sort((x, y) => +y[0] - +x[0])[0]; return a + (c ? c[1] : 0); }, 0);
    // 바닥 면적: 바닥판 윗면이 윤곽의 40~105%면 그 값, 아니면 윤곽 면적의 90% (기둥·벽 바깥선 기준)
    const useSlab = slabArea >= hullArea * 0.4 && slabArea <= hullArea * 1.05;
    const area = useSlab ? slabArea : hullArea * 0.9;
    const counts = {};
    s.els.forEach(e => { counts[e.group] = (counts[e.group] || 0) + 1; });
    return { name: String(s.name), elev: +(s.y - ground.y).toFixed(2), h: +h.toFixed(2), area: Math.round(area), hullArea: Math.round(hullArea), slabArea: Math.round(slabArea), src: useSlab ? 'slab' : 'hull', hull: H, counts };
  });
  const gi = floorsRaw.indexOf(ground);
  const below = out.slice(0, gi).filter(f => f.elev < -1).reverse();   // B1, B2, … (위에서 아래로)
  const above = out.slice(gi).concat(out.slice(0, gi).filter(f => f.elev >= -1));
  above.sort((a, b) => a.elev - b.elev);
  // 기준층: 지상 층 가운데 면적이 중앙값인 층. 그 윤곽의 최소 외접 사각형으로 건물 폭·깊이·방향
  const typ = [...above].sort((a, b) => a.area - b.area)[above.length >> 1];
  const R = mbr(typ.hull);
  // 평면 윤곽을 기준층 중심·방향 기준 좌표로 (화면 그림용, 최대 48점)
  const c = Math.cos(-R.angle * Math.PI / 180), sn = Math.sin(-R.angle * Math.PI / 180);
  const local = (H) => { const step = Math.max(1, Math.ceil(H.length / 48)); return H.filter((_, i) => i % step === 0).map(([x, z]) => { const dx = x - R.cx, dz = z - R.cz; return [+(dx * c - dz * sn).toFixed(2), +(dx * sn + dz * c).toFixed(2)]; }); };
  const fl = (f, lv) => ({ lv, name: f.name, h: f.h, area: f.area, src: f.src, hull: local(f.hull) });
  const groups = {};
  els.forEach(e => { groups[e.group] = (groups[e.group] || 0) + 1; });
  const proxy = groups.proxy || 0, total = els.length;
  if (proxy / Math.max(1, total) > 0.2) warn.push(`분류 안 된 요소(IfcBuildingElementProxy)가 ${proxy}개(${Math.round(proxy / total * 100)}%)입니다. 물량이 실제와 다를 수 있습니다`);
  if (raw.noStorey) warn.push(`층에 담기지 않은 요소 ${raw.noStorey}개는 높이로 층을 정했습니다`);
  above.forEach(f => { if (f.src === 'hull') warn.push(`${f.name}: 바닥판을 찾지 못해 윤곽 면적의 90%로 셈`); });
  const floors = above.map((f, i) => fl(f, i + 1)), basement = below.map((f, i) => fl(f, -1 - i));
  const gfaAbove = floors.reduce((s, f) => s + f.area, 0), gfaBelow = basement.reduce((s, f) => s + f.area, 0);
  return {
    name, schema: raw.schema, floors, basement, groups, proxy, total, noStorey: raw.noStorey || 0, warnings: warn.slice(0, 8),
    typ: { w: +R.w.toFixed(1), d: +R.d.toFixed(1), area: typ.area, angle: +R.angle.toFixed(1) },
    gfaAbove, gfaBelow, height: +floors.reduce((s, f) => s + f.h, 0).toFixed(1),
    key: `${name}|${floors.length}|${basement.length}|${Math.round(gfaAbove)}|${Math.round(gfaBelow)}`,
  };
}

// 모델만 보고 정한 기본 대지: 건물 둘레 6m 여유 (사용자가 바꾼다)
export function defaultSiteFor(model) {
  const w = model.typ.w + 12, d = model.typ.d + 12;
  return { area: Math.round(w * d), aspect: +(Math.max(w, d) / Math.max(1, Math.min(w, d))).toFixed(2), src: 'auto' };
}

// 대지 경계 좌표 붙여넣기 (CAD에서 복사한 "x,y" 줄 또는 "x y" 줄, m 단위). 면적·비례·방향을 돌려준다
export function parseBoundary(text) {
  const nums = String(text || '').replace(/[()[\]]/g, ' ').split(/[\s,;]+/).map(Number).filter(v => isFinite(v));
  if (nums.length < 6 || nums.length % 2) return { error: '점이 3개 이상 필요합니다 (한 줄에 x, y)' };
  let pts = [];
  for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  // 닫는 점(첫 점 반복)은 뺀다
  const f = pts[0], l = pts[pts.length - 1];
  if (pts.length > 3 && Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-6) pts = pts.slice(0, -1);
  return boundaryFrom(pts);
}
// 대지 경계 점(m) → 면적·비례·방향·채움 비율. 좌표 붙여넣기와 지번 조회(V-World 필지)가 같이 쓴다
export function boundaryFrom(pts, src = 'poly') {
  const area = polyArea(pts);
  if (area < 20) return { error: `면적이 ${area.toFixed(1)}㎡로 너무 작습니다. 단위가 m인지 확인해 주세요 (mm 좌표면 1000으로 나눠 넣기)` };
  if (area > 5e6) return { error: '면적이 500만㎡를 넘습니다. 단위가 m인지 확인해 주세요' };
  const R = mbr(pts);
  return { area: Math.round(area), aspect: +(R.w / Math.max(1, R.d)).toFixed(2), rot: Math.round(R.angle), fill: +(area / (R.w * R.d)).toFixed(2), n: pts.length, pts, src };
}
