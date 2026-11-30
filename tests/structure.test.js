// 형태(제스처)마다 골조가 끊기지 않는지: 뜬 기둥·뜬 바닥판·받침 없는 내민 부분이 없어야 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { useOf } from '../src/sim/uses.js';
import { rankSites } from '../src/sim/siting.js';
import { siteFrom } from '../src/sim/sites.js';
import { DEFAULTS, generate } from '../src/sim/massing.js';
import { XDEF, generateX } from '../src/sim/massx.js';
import { quantities } from '../src/sim/quantities.js';
import { paramsForSite } from '../src/store.js';
import { siteConditions, derive, resolveMethods, WPS } from '../src/sim/methods.js';
import { schedule, P4_DEFAULTS } from '../src/sim/process.js';
import { makeScene } from '../src/ui/buildsim.js';
import { plan3d, structPlan } from '../src/ui/build3d.js';
import { GESTURES } from '../src/sim/gesture.js';

globalThis.performance ??= { now: () => Date.now() };
function scene(id, extra) {
  const u = useOf(id), site = siteFrom(rankSites(id)[0].site.id, {}, id);
  const mp = u.gen === 'housing' ? { ...paramsForSite(site, DEFAULTS), site, ...extra } : { ...XDEF[id], use: id, site, ...extra };
  const gen = u.gen === 'housing' ? generate(mp) : generateX(mp);
  const Q = quantities(gen), cond = siteConditions(site, gen, Q), d = derive(cond, gen, Q, site);
  const M = resolveMethods(cond, d, {}), S = schedule(gen, Q, { ...P4_DEFAULTS, fx: M.fx });
  return makeScene({ use: id, u, site, gen, Q, cond, d, M, fx: M.fx, S }, WPS.map(w => w.id));
}
const onBeam = (m, x, z) => { const [ax, , az] = m.a, [bx, , bz] = m.b, dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); return Math.hypot(ax + dx * t - x, az + dz * t - z) <= m.w / 2 + 0.06; };

test('모든 형태: 기둥은 아래층 기둥 머리나 전이보 위에 서고, 바닥판은 위층 판을 덮는다', () => {
  const ids = GESTURES.map(g => g.id).filter(g => g !== 'mix');
  for (const use of ['office', 'hotel', 'housing']) for (const gesture of ids) for (const [gAmt, gStep] of [[50, 6], [100, 2]]) {
    const sc = scene(use, { gesture, gAmt, gStep }), D = plan3d(sc), SP = structPlan(sc, D), tag = `${use}/${gesture}/${gAmt}`;
    assert.ok(D.ok, tag);
    for (let i = 0; i < sc.NF; i++) {
      for (const c of SP.cols[i]) assert.ok([...c.a, ...c.b].every(Number.isFinite), `${tag} ${i}층 좌표`);
      if (i === 0) continue;
      const tops = SP.cols[i - 1].map(c => c.b), gird = SP.trans[i - 1].filter(m => m.beam).map(m => m.beam);
      for (const c of SP.cols[i]) {
        const onCol = tops.some(t => Math.hypot(t[0] - c.a[0], t[2] - c.a[2]) < 0.05), onB = gird.some(b => onBeam(b, c.a[0], c.a[2]));
        assert.ok(onCol || onB, `${tag} ${i}층 기둥 (${c.a[0].toFixed(1)},${c.a[2].toFixed(1)})이 받침 없이 떠 있다`);
        // 기울어진 기둥은 한 층 높이의 60% 이상 눕지 않는다
        const lean = Math.hypot(c.b[0] - c.a[0], c.b[2] - c.a[2]); assert.ok(lean <= 0.6 * (sc.floors[i].e1 - sc.floors[i].e0) + 1e-6, `${tag} ${i}층 기둥 기울기 ${lean.toFixed(2)}`);
      }
      if (!D.twist) {
        const s = SP.slabs[i - 1], q = D.fp[i];
        assert.ok(q.x0 >= s.x0 - 1e-6 && q.x1 <= s.x1 + 1e-6 && q.z0 >= s.z0 - 1e-6 && q.z1 <= s.z1 + 1e-6, `${tag} ${i}층 바닥판이 아래 슬래브 밖으로 뜬다`);
        const p = D.fp[i - 1], out = q.x1 > p.x1 + 1.2 || q.x0 < p.x0 - 1.2 || q.z1 > p.z1 + 1.2 || q.z0 < p.z0 - 1.2;
        if (out && SP.kind[i] === 'transfer') assert.ok(SP.trans[i - 1].some(m => m.seg), `${tag} ${i}층 내민 부분에 사재가 없다`);
        if (out && SP.kind[i] !== 'transfer') {
          // 전이 없이 내밀었다면 기둥이 비스듬히 따라 나가며 받친다 (기둥 머리가 판 끝 근처까지 간다)
          assert.ok(SP.kind[i] === 'slope', `${tag} ${i}층 내민 판에 받침이 없다`);
        }
      }
    }
  }
});
