// V-World(국토교통부 디지털트윈국토) 오픈 API로 지번 → 필지 경계(연속지적도)·용도지역을 불러온다.
// 키는 등록한 도메인에서만 동작한다. 키는 코드에 넣지 않는다: 빌드 때 VITE_VWORLD_KEY(저장소 비밀값) 또는 화면에서 넣은 값(이 브라우저에만 저장).
// 호출은 JSONP(callback)로 한다. V-World API는 브라우저 교차 출처 요청(CORS)을 막는 경우가 있어 JSONP가 공식 예제 방식이다.
import { boundaryFrom } from './ifcmodel.js';

const BASE = 'https://api.vworld.kr/req';
const LS = 'bim-vworld-key';
export function vworldKey() {
  try { const k = localStorage.getItem(LS); if (k) return k; } catch (e) { /* 저장소 없음 */ }
  try { return (import.meta.env && import.meta.env.VITE_VWORLD_KEY) || ''; } catch (e) { return ''; }
}
export const keySource = () => { try { if (localStorage.getItem(LS)) return 'local'; } catch (e) { /* */ } return vworldKey() ? 'build' : null; };
export function setVworldKey(k) { try { if (k) localStorage.setItem(LS, k.trim()); else localStorage.removeItem(LS); } catch (e) { /* */ } }
export const KEY_RE = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

let seq = 0;
function jsonp(url, ms = 12000) {
  return new Promise((resolve, reject) => {
    const cb = `__vw${Date.now().toString(36)}${seq++}`, s = document.createElement('script');
    const done = (fn, v) => { clearTimeout(t); delete window[cb]; s.remove(); fn(v); };
    const t = setTimeout(() => done(reject, new Error('V-World 응답이 없습니다 (시간 초과)')), ms);
    window[cb] = (data) => done(resolve, data);
    s.onerror = () => done(reject, new Error('V-World에 연결하지 못했습니다'));
    s.src = `${url}&callback=${cb}`;
    document.head.appendChild(s);
  });
}
const q = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const domain = () => (typeof location !== 'undefined' ? location.origin : '');

// 응답 상태 확인: 키·도메인 오류를 사람이 읽을 말로
export function checkStatus(json) {
  const r = json && json.response;
  if (!r) return { ok: false, why: '알 수 없는 응답' };
  if (r.status === 'OK') return { ok: true };
  if (r.status === 'NOT_FOUND') return { ok: false, empty: true, why: '찾는 결과가 없습니다' };
  const t = (r.error && (r.error.text || r.error.code)) || r.status;
  if (/INCORRECT_KEY|UNAVAILABLE_KEY|INVALID_KEY|KEY/i.test(t)) return { ok: false, why: `인증키 오류 (${t}). 키와 등록한 서비스 URL(도메인)을 확인해 주세요` };
  return { ok: false, why: String(t) };
}

// 검색 결과 → 후보 목록 [{ pnu, addr, x(경도), y(위도) }]
export function parseSearch(json) {
  const st = checkStatus(json); if (!st.ok) return { error: st.why, empty: st.empty, items: [] };
  const items = ((json.response.result || {}).items || []).map(it => ({ pnu: it.id || '', addr: (it.address && (it.address.parcel || it.address.road)) || it.title || '', x: +it.point.x, y: +it.point.y })).filter(i => isFinite(i.x) && isFinite(i.y));
  return { items };
}
// 2D 데이터(GetFeature) → 첫 피처
export function firstFeature(json) {
  const st = checkStatus(json); if (!st.ok) return { error: st.why, empty: st.empty };
  const f = (((json.response.result || {}).featureCollection || {}).features || [])[0];
  return f ? { feature: f } : { error: '이 위치에 자료가 없습니다', empty: true };
}

// 경위도 다각형 → 중심 기준 m 좌표 (작은 범위라 등장방형 근사로 충분, 오차 0.1% 미만)
export function lonLatToLocal(ring) {
  const lat0 = ring.reduce((s, p) => s + p[1], 0) / ring.length, lon0 = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  return { pts: ring.map(([lo, la]) => [(lo - lon0) * kx, (la - lat0) * ky]), lat: lat0, lng: lon0 };
}
// 필지 피처 → 대지 경계 (가장 큰 바깥 고리)
export function parcelBoundary(feature) {
  const g = feature && feature.geometry; if (!g) return { error: '필지 형상이 없습니다' };
  const polys = g.type === 'MultiPolygon' ? g.coordinates : g.type === 'Polygon' ? [g.coordinates] : [];
  const rings = polys.map(p => p[0]).filter(r => r && r.length >= 4);
  if (!rings.length) return { error: '필지 형상을 읽지 못했습니다' };
  // 닫는 점(첫 점 반복)을 빼고 계산
  const open = (r) => { const a = r[0], z = r[r.length - 1]; return a[0] === z[0] && a[1] === z[1] ? r.slice(0, -1) : r; };
  const L = rings.map(r => lonLatToLocal(open(r))).map(r => ({ ...r, b: boundaryFrom(r.pts, 'parcel') })).filter(r => !r.b.error).sort((a, b) => b.b.area - a.b.area);
  if (!L.length) return { error: '필지 면적이 너무 작거나 큽니다' };
  const p = feature.properties || {};
  return { ...L[0].b, lat: L[0].lat, lng: L[0].lng, pnu: p.pnu || '', jibun: p.jibun || '', addr: p.addr || '', parts: rings.length };
}

// 용도지역 레이어: 도시지역·관리지역·농림지역·자연환경보전지역 (2D 데이터 API)
export const ZONE_LAYERS = ['LT_C_UQ111', 'LT_C_UQ112', 'LT_C_UQ113', 'LT_C_UQ114'];
export const zoneName = (feature) => { const p = (feature && feature.properties) || {}; return p.uname || p.dgm_nm || p.prpos_area_dstrc_nm || ''; };

// ---------- 브라우저에서 부르는 함수 ----------
export async function searchJibun(query, key = vworldKey()) {
  if (!key) return { error: 'V-World 인증키가 없습니다', items: [] };
  const url = `${BASE}/search?${q({ service: 'search', request: 'search', version: '2.0', crs: 'EPSG:4326', size: 5, page: 1, query, type: 'address', category: 'parcel', format: 'json', errorformat: 'json', key, domain: domain() })}`;
  return parseSearch(await jsonp(url));
}
async function feature(data, x, y, key) {
  const url = `${BASE}/data?${q({ service: 'data', request: 'GetFeature', version: '2.0', data, key, domain: domain(), format: 'json', errorformat: 'json', size: 1, page: 1, geometry: data === 'LP_PA_CBND_BUBUN', attribute: true, crs: 'EPSG:4326', geomFilter: `POINT(${x} ${y})` })}`;
  return firstFeature(await jsonp(url));
}
// 지번 하나 → { boundary(대지 경계), zone(용도지역), addr }
export async function lookupParcel(query, key = vworldKey()) {
  const s = await searchJibun(query, key);
  if (s.error) return { error: s.empty ? `"${query}" 지번을 찾지 못했습니다. 시·군·구와 동을 함께 넣어 주세요 (예: 서울 성동구 성수동1가 685-412)` : s.error };
  if (!s.items.length) return { error: `"${query}" 지번을 찾지 못했습니다` };
  const hit = s.items[0];
  const f = await feature('LP_PA_CBND_BUBUN', hit.x, hit.y, key);
  if (f.error) return { error: `필지 경계: ${f.error}` };
  const b = parcelBoundary(f.feature);
  if (b.error) return { error: b.error };
  let zone = '';
  for (const layer of ZONE_LAYERS) {
    try { const z = await feature(layer, hit.x, hit.y, key); if (z.feature) { zone = zoneName(z.feature); if (zone) break; } } catch (e) { /* 용도지역은 없어도 경계는 쓴다 */ }
  }
  return { boundary: { ...b, addr: b.addr || hit.addr, zone }, others: s.items.slice(1) };
}
