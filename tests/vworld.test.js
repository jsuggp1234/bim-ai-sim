// V-World 응답 → 대지 경계·용도지역. 네트워크 없이 응답 모양(공식 문서의 JSON 구조)으로 확인한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSearch, firstFeature, parcelBoundary, lonLatToLocal, checkStatus, zoneName, KEY_RE } from '../src/sim/vworld.js';

// 위도 37.54° 근처 30m × 20m 필지 (경위도)
const lat0 = 37.5445, lon0 = 127.0557, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
const ll = (x, y) => [lon0 + x / kx, lat0 + y / ky];
const ring = [ll(0, 0), ll(30, 0), ll(30, 20), ll(0, 20), ll(0, 0)];
const parcelJSON = { response: { status: 'OK', result: { featureCollection: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[ring]] }, properties: { pnu: '1120011400106850412', jibun: '685-412대', addr: '서울특별시 성동구 성수동1가 685-412' } }] } } } };

test('검색 응답 → 후보 (경도·위도, PNU, 주소)', () => {
  const r = parseSearch({ response: { status: 'OK', result: { items: [{ id: '1120011400106850412', address: { parcel: '서울특별시 성동구 성수동1가 685-412' }, point: { x: '127.0557', y: '37.5445' } }] } } });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].x, 127.0557);
  assert.equal(r.items[0].pnu, '1120011400106850412');
  assert.ok(parseSearch({ response: { status: 'NOT_FOUND' } }).empty);
});

test('인증키·도메인 오류는 사람이 읽을 말로', () => {
  const s = checkStatus({ response: { status: 'ERROR', error: { code: 'INCORRECT_KEY', text: '등록되지 않은 인증키입니다.' } } });
  assert.equal(s.ok, false);
  assert.match(s.why, /인증키/);
  assert.ok(KEY_RE.test('00000000-AAAA-BBBB-CCCC-111111111111'));
  assert.ok(!KEY_RE.test('abc'));
});

test('필지 다각형(경위도) → 대지 면적·비례·위치', () => {
  const f = firstFeature(parcelJSON);
  const b = parcelBoundary(f.feature);
  assert.ok(Math.abs(b.area - 600) <= 2, String(b.area));
  assert.ok(Math.abs(b.aspect - 1.5) < 0.02);
  assert.equal(b.n, 4);
  assert.equal(b.src, 'parcel');
  assert.equal(b.pnu, '1120011400106850412');
  assert.ok(Math.abs(b.lat - (lat0 + 10 / ky)) < 1e-6);
  const L = lonLatToLocal(ring.slice(0, -1));
  assert.ok(Math.abs(L.pts[1][0] - L.pts[0][0] - 30) < 0.01);
});

test('용도지역 이름', () => {
  assert.equal(zoneName({ properties: { uname: '제2종일반주거지역' } }), '제2종일반주거지역');
  assert.ok(firstFeature({ response: { status: 'OK', result: { featureCollection: { features: [] } } } }).empty);
});
