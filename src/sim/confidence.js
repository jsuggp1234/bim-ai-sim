// 숫자의 근거: 공기·공사비를 한 값이 아니라 범위(P10~P90)로, 그 범위가 어디서 왔는지(실제 현장 몇 곳, 검증 오차)와
// 신뢰도 등급(A~D)을 함께 낸다.
//
// 범위를 만드는 두 가지 불확실성
//  1) 위험 사건: risk.js 몬테카를로 2,000회 (지반·날씨·민원 등 이 계획에 걸린 위험 24종)
//  2) 모델 오차: 모델이 모르는 것(설계 변경·자금·발주처 사정·현장 역량). 실제 현장과 견주어 크기를 정한다
//     - 검증용 현장(bench.js HOLDOUT)이 4곳 이상인 묶음: 그 현장들의 실제/모델 비율의 제곱평균(로그)
//     - 그 밖: 같은 묶음 실제 현장 공기가 규모 추세선에서 흩어진 정도(로그 잔차의 표준편차), 표본이 적으면 전체 값 쪽으로 당김
//  몬테카를로만으로는 범위가 실제보다 2배 넘게 좁았다(아파트: 실제 현장 P10~P90이 추세선의 0.82~1.24배, 몬테카를로 0.98~1.10배).
//  그래서 몬테카를로 표본마다 모델 오차를 곱해 범위를 넓힌다. 위험 사건이 이미 만든 폭만큼은 빼서 두 번 세지 않는다.
import { REAL_SITES, HOLDOUT, BENCH_GROUPS, benchGroup, BENCH_SRC, HOLDOUT_SRC } from './bench.js';
import { isHousingGen } from './uses.js';

const ln = Math.log;
const Z90 = 1.2816; // 표준정규 90% 분위
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1);

// 묶음별 규모 추세선(log 공기 ~ log 연면적) 잔차
function residuals(g) {
  const L = REAL_SITES.filter(r => r.g === g); if (L.length < 3) return [];
  const x = L.map(r => ln(r.gfa)), y = L.map(r => ln(r.months)), mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0; x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; });
  const b = sxx ? sxy / sxx : 0;
  return y.map((v, i) => v - (my + b * (x[i] - mx)));
}
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1)); };
// 전체 흩어짐은 큰 사업 묶음만으로 (소규모 건축은 착공신고일 기준이라 성격이 다르다)
const ALL_RES = Object.keys(BENCH_GROUPS).filter(g => g !== 'small').flatMap(residuals);
export const SIGMA_ALL = sd(ALL_RES);

// 검증용 현장 통계 (묶음별): 오차율, 평균 치우침, 로그 제곱평균
export function holdoutStats(g) {
  const L = HOLDOUT.filter(h => h.g === g);
  if (!L.length) return null;
  const err = L.map(h => h.sim / h.months - 1), lr = L.map(h => ln(h.sim / h.months));
  return { n: L.length, list: L, mae: mean(err.map(Math.abs)), bias: mean(err), rms: Math.sqrt(mean(lr.map(v => v * v))), max: Math.max(...err.map(Math.abs)) };
}

// 묶음의 모델 오차 크기 (로그 표준편차)와 그 근거
export function modelSigma(g) {
  const h = g && holdoutStats(g);
  if (h && h.n >= 4) return { sigma: h.rms, from: 'holdout', n: h.n };
  const r = g ? residuals(g) : [];
  if (r.length >= 3) { const k = 10; const s = Math.sqrt((r.length * sd(r) ** 2 + k * SIGMA_ALL ** 2) / (r.length + k)); return { sigma: s, from: 'spread', n: r.length }; }
  // 실제 표본이 없는 용도: 전체 흩어짐의 1.3배 (모르는 만큼 넓게)
  return { sigma: SIGMA_ALL * 1.3, from: 'none', n: 0 };
}

// 공사비 모델 오차: 실제 낙찰 단가로 맞춘 아파트는 AACE 개산 등급 Class 4 폭(대략 −15%~+20%),
// 맞추지 못한 용도는 Class 5 폭(대략 −20%~+30%)을 로그 표준편차로 옮긴 가정값. 실제 내역이 쌓이면 바꾼다.
export const COST_SIGMA = { verified: 0.13, unverified: 0.2 };

// 신뢰도 등급
//  공기 A: 검증 현장 4곳 이상 · 평균 오차 10% 이하 / B: 검증 오차 20% 이하 또는 실제 현장 20곳 이상 / C: 실제 현장 4곳 이상 / D: 실제 자료 없음
//  공사비 B: 실제 낙찰 단가로 맞춤(아파트) / D: 맞추지 못함
export function timeGrade(g) {
  const h = g && holdoutStats(g), n = g ? REAL_SITES.filter(r => r.g === g).length : 0;
  // 소규모 건축: 실제 현장 흩어짐만 알고 모델을 검증 현장으로 맞춰 본 적은 없다 → 많아야 C
  if (g === 'small') return n >= 4 ? 'C' : 'D';
  if (h && h.n >= 4 && h.mae <= 0.1) return 'A';
  if ((h && h.n >= 4 && h.mae <= 0.2) || n >= 20) return 'B';
  if (n >= 4) return 'C';
  return 'D';
}
export const costGrade = (useId) => (isHousingGen(useId) ? 'B' : 'D');
export const GRADE_TEXT = {
  A: '실제 검증 현장과 평균 10% 안에서 맞음',
  B: '실제 현장과 견주어 범위가 확인됨',
  C: '실제 표본이 적어 범위가 넓음',
  D: '실제 자료로 맞추지 못함 · 참고용',
};

// 결정적 정규 난수 (같은 입력이면 같은 범위)
function normals(n, seed) {
  let a = seed >>> 0; const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const z = new Float64Array(n);
  for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(u() + 1e-12)), th = 2 * Math.PI * u(); z[i] = r * Math.cos(th); if (i + 1 < n) z[i + 1] = r * Math.sin(th); }
  return z;
}
const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];

// 몬테카를로 표본에 모델 오차를 곱해 넓힌 범위. sorted: 오름차순 표본, base: 점추정, sigma: 목표 로그 표준편차
export function widen(sorted, base, sigma, seed) {
  const n = sorted.length, mcSig = Math.max(0, ln(q(sorted, 0.9) / q(sorted, 0.1)) / (2 * Z90));
  const extra = Math.sqrt(Math.max(0, sigma * sigma - mcSig * mcSig));
  // 표본 순서를 섞어 모델 오차를 짝짓는다 (정렬된 표본에 그대로 곱하면 상관이 생김)
  const z = normals(n, seed), out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = sorted[(i * 7919) % n] * Math.exp(extra * z[i]);
  out.sort();
  return { p10: q(out, 0.1), p50: q(out, 0.5), p90: q(out, 0.9), mcSigma: mcSig, extra, sigma, base, pBase: ((i) => (i < 0 ? n : i) / n)(out.findIndex(v => v > base)) };
}

// 계획 하나의 근거 묶음. R = pipeline() 결과
export function confidence(R) {
  const gfa = (R.gen.totals.gfaAbove || 0) + (R.gen.totals.gfaBelow || 0);
  const g = benchGroup(R.use, gfa), mc = R.risk().mc;
  const ms = modelSigma(g), h = g && holdoutStats(g), nReal = g ? REAL_SITES.filter(r => r.g === g).length : 0;
  const t = widen(mc.sortedDays, mc.D0, ms.sigma, 101);
  // 소규모 건축은 LH 단지 낙찰 단가로 맞춘 범위 밖이다
  const costOK = isHousingGen(R.use) && g !== 'small';
  const cs = costOK ? COST_SIGMA.verified : COST_SIGMA.unverified;
  const c = widen(mc.sortedCost, mc.C0, cs, 202);
  const M = 30.44;
  return {
    group: g, groupName: g ? BENCH_GROUPS[g].name : null, nReal, holdout: h, model: ms,
    time: { p10: t.p10 / M, p50: t.p50 / M, p90: t.p90 / M, point: mc.D0 / M, mcP10: mc.days.p10 / M, mcP90: mc.days.p90 / M, sigma: ms.sigma, mcSigma: t.mcSigma, grade: timeGrade(g), pOnTime: t.pBase },
    cost: { p10: c.p10, p50: c.p50, p90: c.p90, point: mc.C0, sigma: cs, grade: costOK ? costGrade(R.use) : 'D' },
    src: { bench: BENCH_SRC, holdout: HOLDOUT_SRC },
  };
}

// 화면 한 줄 설명
export function basisText(C) {
  const parts = [];
  if (C.holdout && C.holdout.n >= 4) parts.push(`검증 현장 ${C.holdout.n}곳 평균 오차 ${Math.round(C.holdout.mae * 100)}% (평균 ${C.holdout.bias >= 0 ? '길게' : '짧게'} ${Math.abs(Math.round(C.holdout.bias * 100))}%)`);
  if (C.nReal) parts.push(`${C.groupName} 실제 준공 현장 ${C.nReal}곳의 흩어짐`);
  if (!parts.length) parts.push('이 용도는 견줄 실제 현장이 없어 전체 현장의 흩어짐을 1.3배로 넓혀 씀');
  return parts.join(' · ');
}
