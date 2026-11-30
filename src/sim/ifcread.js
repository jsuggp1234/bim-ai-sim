// IFC 파일 → 층·요소 원자료. web-ifc(WASM)로 읽어 요소마다 평면 점·높이 범위·위를 보는 수평면 면적을 모은다.
// 브라우저와 Node(테스트)에서 같이 쓰도록 web-ifc 모듈(W)과 초기화된 IfcAPI(api)를 밖에서 받는다.
// 좌표: web-ifc 형상은 미터, Y가 위. 평면은 X·Z. 층 표고(Elevation)는 파일 길이 단위라 단위 배율을 곱한다.

// 건축 요소 묶음 (공정·물량에서 쓰는 이름)
export const IFC_GROUPS = {
  IFCWALL: 'wall', IFCWALLSTANDARDCASE: 'wall', IFCCURTAINWALL: 'curtain', IFCSLAB: 'slab', IFCROOF: 'roof', IFCCOLUMN: 'column', IFCBEAM: 'beam',
  IFCFOOTING: 'footing', IFCPILE: 'pile', IFCSTAIR: 'stair', IFCSTAIRFLIGHT: 'stair', IFCRAMP: 'stair', IFCRAMPFLIGHT: 'stair', IFCRAILING: 'misc',
  IFCDOOR: 'door', IFCWINDOW: 'window', IFCPLATE: 'curtain', IFCMEMBER: 'curtain', IFCCOVERING: 'finish', IFCFURNISHINGELEMENT: 'misc', IFCFURNITURE: 'misc',
  IFCBUILDINGELEMENTPROXY: 'proxy', IFCTRANSPORTELEMENT: 'lift', IFCFLOWTERMINAL: 'mep', IFCFLOWSEGMENT: 'mep', IFCFLOWFITTING: 'mep', IFCDISTRIBUTIONELEMENT: 'mep',
  IFCSPACE: 'space', IFCOPENINGELEMENT: 'opening',
};

// 길이 단위 → 미터 배율 (IFCSIUNIT LENGTHUNIT의 접두어, 또는 피트·인치 변환 단위)
function lengthScale(api, W, mid) {
  const PREFIX = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 0.001, MICRO: 1e-6 };
  const val = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
  try {
    const ids = api.GetLineIDsWithType(mid, W.IFCUNITASSIGNMENT);
    for (let i = 0; i < ids.size(); i++) {
      const ua = api.GetLine(mid, ids.get(i), true);
      for (const u of ua.Units || []) {
        if (!u || val(u.UnitType) !== 'LENGTHUNIT') continue;
        if (u.Prefix !== undefined || val(u.Name) === 'METRE') return PREFIX[val(u.Prefix)] || 1;
        // 변환 단위 (FOOT·INCH): 환산 계수 × 기준 단위
        const f = u.ConversionFactor && val(u.ConversionFactor.ValueComponent);
        if (f) return +f * (PREFIX[val(u.ConversionFactor.UnitComponent && u.ConversionFactor.UnitComponent.Prefix)] || 1);
        if (/FOOT/i.test(val(u.Name) || '')) return 0.3048;
        if (/INCH/i.test(val(u.Name) || '')) return 0.0254;
      }
    }
  } catch (e) { /* 단위를 못 읽으면 미터 */ }
  return 1;
}

// 4×4 열 우선 행렬로 점 변환
const tx = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

/**
 * @param api 초기화된 IfcAPI
 * @param W web-ifc 모듈 (IFC 타입 상수)
 * @param bytes Uint8Array (IFC 파일 내용)
 * @returns {{ schema, scale, storeys: [{id, name, elev}], elements: [{id, type, group, storey, y0, y1, pts:[[x,z]...], up, upY: {높이(0.1m): 면적}}], counts, noStorey }}
 */
export function readIFC(api, W, bytes, { maxPtsPerEl = 64 } = {}) {
  const mid = api.OpenModel(bytes, { COORDINATE_TO_ORIGIN: false, CIRCLE_SEGMENTS: 8 });
  try {
    const schema = api.GetModelSchema(mid);
    const scale = lengthScale(api, W, mid);
    const val = (x) => (x && typeof x === 'object' && 'value' in x ? x.value : x);
    // 층
    const storeys = [];
    const sIds = api.GetLineIDsWithType(mid, W.IFCBUILDINGSTOREY);
    for (let i = 0; i < sIds.size(); i++) {
      const s = api.GetLine(mid, sIds.get(i));
      storeys.push({ id: s.expressID, name: val(s.LongName) || val(s.Name) || `층 ${i + 1}`, short: val(s.Name) || '', elev: s.Elevation != null ? +val(s.Elevation) * scale : null });
    }
    // 요소 → 층 (공간 포함 관계). 층에 직접 담기지 않은 요소는 나중에 높이로 정한다
    const storeyOf = new Map(), sSet = new Set(storeys.map(s => s.id));
    const rIds = api.GetLineIDsWithType(mid, W.IFCRELCONTAINEDINSPATIALSTRUCTURE);
    for (let i = 0; i < rIds.size(); i++) {
      const r = api.GetLine(mid, rIds.get(i));
      const st = val(r.RelatingStructure);
      if (!sSet.has(st)) continue;
      (r.RelatedElements || []).forEach(e => storeyOf.set(val(e), st));
    }
    // 묶음 요소(지붕·계단·커튼월)의 부분은 부모의 층을 따른다
    const aIds = api.GetLineIDsWithType(mid, W.IFCRELAGGREGATES);
    for (let i = 0; i < aIds.size(); i++) {
      const r = api.GetLine(mid, aIds.get(i)), par = val(r.RelatingObject);
      if (storeyOf.has(par)) (r.RelatedObjects || []).forEach(e => { const id = val(e); if (!storeyOf.has(id)) storeyOf.set(id, storeyOf.get(par)); });
    }
    // 형상
    const typeName = new Map(), byId = new Map();
    const nameOf = (code) => { if (!typeName.has(code)) typeName.set(code, String(api.GetNameFromTypeCode(code)).toUpperCase()); return typeName.get(code); };
    api.StreamAllMeshes(mid, (mesh) => {
      const id = mesh.expressID;
      let typ = 'IFCUNKNOWN';
      try { typ = nameOf(api.GetLineType(mid, id)); } catch (e) { /* 타입을 모르면 그대로 */ }
      if (typ === 'IFCOPENINGELEMENT' || typ === 'IFCSPACE') return;
      let el = byId.get(id);
      if (!el) { el = { id, type: typ, group: IFC_GROUPS[typ] || 'other', storey: storeyOf.get(id) ?? null, y0: Infinity, y1: -Infinity, pts: [], up: 0, upY: {}, nPts: 0 }; byId.set(id, el); }
      const n = mesh.geometries.size();
      for (let g = 0; g < n; g++) {
        const pg = mesh.geometries.get(g), m = pg.flatTransformation;
        const geo = api.GetGeometry(mid, pg.geometryExpressID);
        const v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
        const ix = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
        // 꼭짓점: 위치 3 + 법선 3
        const P = new Array(v.length / 6);
        for (let k = 0; k < P.length; k++) {
          const p = tx(m, v[k * 6], v[k * 6 + 1], v[k * 6 + 2]); P[k] = p;
          if (p[1] < el.y0) el.y0 = p[1]; if (p[1] > el.y1) el.y1 = p[1];
          el.nPts++;
          // 평면 점은 고르게 솎아 담는다 (볼록 껍질·윤곽용)
          if (el.pts.length < maxPtsPerEl || (el.nPts * 2654435761 >>> 0) % 7 === 0) { if (el.pts.length < maxPtsPerEl * 4) el.pts.push([p[0], p[2]]); }
        }
        // 위를 보는 수평 삼각형 면적 (바닥판 윗면)
        for (let k = 0; k + 2 < ix.length; k += 3) {
          const a = P[ix[k]], b = P[ix[k + 1]], c = P[ix[k + 2]];
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
          const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, L = Math.hypot(nx, ny, nz);
          if (L > 0 && ny / L > 0.95) { el.up += L / 2; const yk = (Math.round((a[1] + b[1] + c[1]) / 3 * 10) / 10).toFixed(1); el.upY[yk] = (el.upY[yk] || 0) + L / 2; }
        }
        if (geo.delete) geo.delete();
      }
    });
    const elements = [...byId.values()].filter(e => isFinite(e.y0));
    elements.forEach(e => delete e.nPts);
    const counts = {};
    elements.forEach(e => { counts[e.type] = (counts[e.type] || 0) + 1; });
    return { schema, scale, storeys, elements, counts, noStorey: elements.filter(e => e.storey == null).length };
  } finally {
    api.CloseModel(mid);
  }
}
