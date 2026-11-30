// 지번 → 실제 필지 → 대지, 그리고 바닷가 대지 맞춤
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteFromParcel } from '../src/ui/parcel.js';
import { boundaryFrom } from '../src/sim/ifcmodel.js';
import { makePlan } from '../src/sim/plan.js';
import { fitSite } from '../src/sim/sitefit.js';

test('필지 방향: 북쪽이 위인 평면의 반시계 각도 → 계획 좌표(남쪽 +z)의 장축 방향', () => {
  const a = 25 * Math.PI / 180, r = (x, y) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const b = { ...boundaryFrom([r(-70, -50), r(70, -50), r(70, 50), r(-70, 50)], 'parcel'), lat: 35.16, lng: 129.169, addr: '부산광역시 해운대구 중동 1015', zone: '일반상업지역' };
  const s = siteFromParcel(b, '해운대구 중동 1015', { area: 65000, units: 800 });
  assert.equal(s.id, 'custom'); assert.ok(s.manual);
  assert.equal(s.area, 14000); assert.equal(s.aspect, 1.4);
  assert.equal(s.units, Math.round(800 * 14000 / 65000));
  // 장축(u)은 지도에서 동쪽으로부터 북쪽으로 25° → 월드(x 동, z 남)에서 (cos25°, −sin25°)
  const P = makePlan({ ...s, name: s.name });
  const [x, z] = P.toWorld ? P.toWorld(100, 0) : [100 * Math.cos(s.rot * Math.PI / 180), 100 * Math.sin(s.rot * Math.PI / 180)];
  assert.ok(Math.abs(x - 100 * Math.cos(a)) < 1 && Math.abs(z + 100 * Math.sin(a)) < 1, `${x}, ${z}`);
});

test('바닷가: 대지를 바다로 밀어내지 않고 해안선 뒤에 둔다', () => {
  // 남쪽(z > 120)이 바다, 북쪽 땅에는 고층 건물이 촘촘하고 해안 띠는 비어 있다 → 예전에는 빈 해변으로 옮겼다
  const sea = { outer: [[-3000, 120], [3000, 120], [3000, 3000], [-3000, 3000]], holes: [], name: '바다', sea: true };
  const buildings = [], roads = [];
  for (let x = -400; x <= 400; x += 40) for (let z = -400; z <= 60; z += 40) buildings.push({ ring: [[x, z], [x + 20, z], [x + 20, z + 20], [x, z + 20]], h: 80 });
  for (let z = -400; z <= 100; z += 100) roads.push({ pts: [[-500, z], [500, z]], rank: 4 });
  const f = fitSite({ source: 'osm', water: [sea], buildings, roads, rails: [], green: [] }, { area: 40000, aspect: 1.5, rot: 0 });
  assert.ok(f, 'fit');
  const W = Math.sqrt(40000 * f.aspect), D = 40000 / W, R = f.rot * Math.PI / 180;
  // 대지 꼭짓점 가운데 가장 남쪽도 해안선(z=120)에서 50m 넘게 떨어져 있다
  const zs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => f.off[1] + su * W / 2 * Math.sin(R) + sv * D / 2 * Math.cos(R));
  assert.ok(Math.max(...zs) < 120 - 50, JSON.stringify({ f, zs }));
});
