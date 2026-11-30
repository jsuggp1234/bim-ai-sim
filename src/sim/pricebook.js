// 단가표의 근거와 내역서: 단가 항목마다 공종 분류(국내 건축 내역 공종 + UNIFORMAT II 코드)·단위·근거·기준일을 붙이고,
// 사무소의 단가표(CSV)를 불러와 바꿔 쓰고, 물량 × 단가 내역서를 CSV로 내보낸다.
import { P5_DEFAULTS, P5_META } from './cost.js';

// 내역 항목 (cost.js의 line). kr: 국내 건축 내역서 공종, uf: UNIFORMAT II 분류 (ASTM E1557)
export const LINES = {
  'geo-survey': { name: '지반조사 (시추·시험)', kr: '지반조사', uf: 'A1010', unit: '㎡ 대지' },
  'geo-improve': { name: '지반 개량', kr: '지정공사', uf: 'A1010', unit: '㎡' },
  'geo-water': { name: '차수 (그라우팅·차수벽)', kr: '토공사', uf: 'A2010', unit: '㎡ 벽면' },
  earth: { name: '터파기·잔토 처리', kr: '토공사', uf: 'A2010', unit: '㎥' },
  retain: { name: '흙막이·지보', kr: '토공사', uf: 'A2010', unit: '㎡ 벽면' },
  found: { name: '기초 (말뚝·매트)', kr: '지정공사 · 철근콘크리트공사', uf: 'A1010', unit: '㎡' },
  base: { name: '지하 골조·마감·설비', kr: '철근콘크리트공사', uf: 'A2020', unit: '㎡' },
  struct: { name: '지상 골조', kr: '철근콘크리트공사 · 철골공사', uf: 'B1010', unit: '㎡' },
  skin: { name: '외장·창호', kr: '창호및유리공사 · 석공사 · 금속공사', uf: 'B2010', unit: '㎡ 외벽' },
  roof: { name: '지붕 방수·마감', kr: '방수공사', uf: 'B3010', unit: '㎡' },
  fin: { name: '내부 마감', kr: '수장공사 · 미장공사 · 도장공사 · 타일공사', uf: 'C1010', unit: '㎡' },
  mep: { name: '기계·전기·통신·소방', kr: '기계설비공사 · 전기공사 · 통신공사 · 소방공사', uf: 'D2010', unit: '㎡' },
  equip: { name: '공정·특수 설비', kr: '기계설비공사', uf: 'E1090', unit: '㎡' },
  lift: { name: '승강기', kr: '승강기공사', uf: 'D1010', unit: '대' },
  land: { name: '조경·외부', kr: '조경공사 · 부대토목', uf: 'G2050', unit: '㎡' },
  qa: { name: '품질·안전 기술', kr: '안전관리비', uf: 'Z1010', unit: '식' },
};

// 단가 변수의 근거. 'lh': LH 낙찰에 맞춰 바꾼 값 / 'lh-check': 합계로 확인한 값 / 'est': 2026년 근사치(가정)
const LH = { basis: 'lh', text: 'LH 아파트 낙찰(산군 입찰DB)에 맞춰 낮춘 값', date: '2026-11-20' };
const LHCHK = { basis: 'lh-check', text: '주거 합계 단가를 LH 낙찰(산군 입찰DB)과 견주어 확인 (항목 단가 자체는 근사치)', date: '2026-11-20' };
const EST = { basis: 'est', text: '2026년 근사치 (가정, 실제 내역으로 바꿔 쓰세요)', date: '2026-01-01' };
export const PRICE_BASIS = {
  retain: LH, found: LH, skinRes: LH, structRes: LHCHK, finRes: LHCHK, mepRes: LHCHK,
};
export const basisOf = (k) => PRICE_BASIS[k] || EST;
const LABEL = {
  earth: ['터파기·잔토 처리', '만원/㎥'], structBase: ['지하 골조', '만원/㎡'], skinLandmark: ['랜드마크 커튼월', '만원/㎡'],
  finOfficetel: ['오피스텔 마감', '만원/㎡'], finOffice: ['업무 마감', '만원/㎡'], finRetail: ['상업 마감', '만원/㎡'], finBase: ['지하 마감', '만원/㎡'],
  mepBase: ['지하 설비', '만원/㎡'], liftBase: ['승강기 1대 기본', '억원'], liftPerFl: ['승강기 층당 추가', '억원'], landscape: ['조경·외부', '만원/㎡'],
  found: ['기초', '만원/㎡'], structOffice: ['업무 골조', '만원/㎡'], design: ['설계·감리', '%'],
};
export const labelOf = (k) => (P5_META[k] ? [P5_META[k].label, P5_META[k].unit] : LABEL[k] || [k, '']);

// 단가표 CSV (불러오기 형식과 같음). 첫 열 key가 열쇠, 단가 열을 바꿔 다시 불러오면 된다
export function priceRows(p, src) {
  const rows = [['key', '항목', '단위', '단가', '기본값', '근거', '기준일']];
  Object.keys(P5_DEFAULTS).forEach(k => {
    const [label, unit] = labelOf(k), b = basisOf(k), changed = Math.abs((p[k] ?? P5_DEFAULTS[k]) - P5_DEFAULTS[k]) > 1e-9;
    rows.push([k, label, unit, p[k] ?? P5_DEFAULTS[k], P5_DEFAULTS[k], changed && src ? `${src.name} (사용자 단가표)` : b.text, changed && src ? src.date : b.date]);
  });
  return rows;
}

// CSV 한 줄 나누기 (따옴표 지원)
function splitCSV(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out.map(s => s.trim());
}
// 사무소 단가표 불러오기: key(또는 항목 이름) + 단가 열. 범위를 벗어나거나 모르는 줄은 건너뛰고 이유를 돌려준다
export function parsePriceCSV(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return { cost: {}, applied: [], skipped: [{ row: 0, why: '빈 파일' }] };
  const head = splitCSV(lines[0]).map(h => h.toLowerCase());
  const ki = head.findIndex(h => h === 'key' || h === '키'), ni = head.findIndex(h => h === '항목' || h === 'name'), vi = head.findIndex(h => h === '단가' || h === 'value' || h === 'price');
  if (vi < 0 || (ki < 0 && ni < 0)) return { cost: {}, applied: [], skipped: [{ row: 1, why: '머리글에 key(또는 항목)와 단가 열이 필요합니다' }] };
  const byLabel = Object.fromEntries(Object.keys(P5_DEFAULTS).map(k => [labelOf(k)[0], k]));
  const cost = {}, applied = [], skipped = [];
  lines.slice(1).forEach((l, i) => {
    const c = splitCSV(l), key = ki >= 0 && P5_DEFAULTS[c[ki]] != null ? c[ki] : byLabel[c[ni]];
    const v = parseFloat(String(c[vi] || '').replace(/,/g, ''));
    if (!key) { skipped.push({ row: i + 2, why: `모르는 항목 "${c[ki] ?? c[ni]}"` }); return; }
    if (!isFinite(v) || v < 0) { skipped.push({ row: i + 2, why: `${key}: 단가가 숫자가 아님` }); return; }
    const m = P5_META[key];
    if (m && (v < m.min || v > m.max)) { skipped.push({ row: i + 2, why: `${key}: ${v}${m.unit}는 허용 범위 ${m.min}~${m.max} 밖` }); return; }
    if (!m && (v > P5_DEFAULTS[key] * 5 || v < P5_DEFAULTS[key] / 5)) { skipped.push({ row: i + 2, why: `${key}: 기본값의 1/5~5배 밖` }); return; }
    cost[key] = v; applied.push(key);
  });
  return { cost, applied, skipped };
}

// 내역서: 항목(line) × 블록별 수량·단가·금액, 아래에 간접비·물가상승·합계. 금액 단위 만원
export function bidRows(E, gen) {
  const agg = new Map();
  E.items.forEach(it => {
    const line = it.line || it.cat, k = `${line}|${it.block}`;
    const a = agg.get(k) || { line, block: it.block, qty: 0, amount: 0 };
    a.qty += it.qty || 0; a.amount += it.amount; agg.set(k, a);
  });
  const order = Object.keys(LINES);
  const rows = [['공종 (국내 내역)', 'UNIFORMAT II', '항목', '블록', '수량', '단위', '단가_만원', '금액_만원']];
  [...agg.values()].sort((a, b) => order.indexOf(a.line) - order.indexOf(b.line) || String(a.block).localeCompare(String(b.block), 'en', { numeric: true }))
    .forEach(a => { const L = LINES[a.line] || { name: a.line, kr: '', uf: '', unit: '' }; rows.push([L.kr, L.uf, L.name, a.block === '*' ? '부지 전체' : a.block, Math.round(a.qty), L.unit, a.qty ? +(a.amount / a.qty).toFixed(2) : '', Math.round(a.amount)]); });
  const tail = [['직접공사비 계', E.direct], ['가설·공통비', E.temp], ['일반관리비·이윤', E.over], ['설계·감리', E.design], ['예비비', E.cont], ['물가상승', E.esc], ['총공사비', E.total]];
  rows.push([]);
  tail.forEach(([n, v]) => rows.push(['', '', n, '', '', '', '', Math.round(v)]));
  rows.push([], ['', '', `연면적 ${Math.round(E.gfa)}㎡ · ㎡당 ${Math.round(E.perM2)}만원 · ${gen.plan.site.name || ''}`]);
  return rows;
}
