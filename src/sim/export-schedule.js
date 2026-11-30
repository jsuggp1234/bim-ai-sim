// 4D 공정을 MS Project XML(MSPDI)로 내보낸다. MS Project가 바로 열고, Primavera P6도 "Import → Microsoft Project (XML)"로 읽는다.
// 구조: 사업 → 블록(요약) → 동(요약) → 작업. 작업은 시뮬레이션이 정한 날짜를 그대로 지키도록 수동 일정(Manual)으로 두고,
// 같은 블록·동 안에서 앞 작업에 종료-시작(FS) 또는 시작-시작(SS)+지연 관계로 잇는다 (지연 단위: 1/10분, 경과 일 = 14,400). 지반조사(부지 전체)는 각 블록 첫 작업의 선행 작업이다.
const DAY = 86400000;
const iso = (t0, d) => new Date(t0.getTime() + Math.round(d) * DAY).toISOString().slice(0, 10) + 'T08:00:00';
const isoEnd = (t0, d) => new Date(t0.getTime() + Math.max(0, Math.round(d) - 1) * DAY).toISOString().slice(0, 10) + 'T17:00:00';
const xesc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
// 경과 일수(달력일) → ISO 8601 기간. DurationFormat 8 = 경과 일(ed)
const edur = (days) => `PT${Math.max(0, Math.round(days)) * 24}H0M0S`;

export function toMSPDI(S, { name = 'BIM AI 시뮬레이션 공정', catName = {} } = {}) {
  const t0 = S.t0, tasks = [];
  let uid = 0;
  const push = (t) => { t.uid = ++uid; tasks.push(t); return t; };
  const end = Math.max(...S.acts.map(a => a.end));
  push({ name, level: 1, summary: true, start: 0, end });
  // 블록·동 순서: 처음 시작하는 순
  const acts = [...S.acts].sort((a, b) => a.start - b.start || a.end - b.end);
  const firstOf = (key) => Math.min(...acts.filter(key).map(a => a.start));
  const site = acts.filter(a => a.block === '*');
  const blocks = [...new Set(acts.filter(a => a.block !== '*').map(a => a.block))].sort((a, b) => firstOf(x => x.block === a) - firstOf(x => x.block === b));
  const actTask = new Map();
  if (site.length) {
    push({ name: '부지 전체', level: 2, summary: true, start: Math.min(...site.map(a => a.start)), end: Math.max(...site.map(a => a.end)) });
    site.forEach(a => actTask.set(a, push({ name: a.name, cat: catName[a.cat] || a.cat, level: 3, start: a.start, end: a.end, act: a })));
  }
  blocks.forEach(bid => {
    const inB = acts.filter(a => a.block === bid);
    push({ name: `블록 ${bid}`, level: 2, summary: true, start: Math.min(...inB.map(a => a.start)), end: Math.max(...inB.map(a => a.end)) });
    const own = inB.filter(a => !a.bldg);
    own.forEach(a => actTask.set(a, push({ name: a.name, cat: catName[a.cat] || a.cat, level: 3, start: a.start, end: a.end, act: a })));
    const bldgs = [...new Set(inB.filter(a => a.bldg).map(a => a.bldg))];
    bldgs.forEach(b => {
      const inD = inB.filter(a => a.bldg === b);
      push({ name: `동 ${b}`, level: 3, summary: true, start: Math.min(...inD.map(a => a.start)), end: Math.max(...inD.map(a => a.end)) });
      inD.forEach(a => actTask.set(a, push({ name: `${catName[a.cat] || a.cat} · ${a.name}`, cat: catName[a.cat] || a.cat, level: 4, start: a.start, end: a.end, act: a })));
    });
  });
  // 관계: 같은 블록(또는 동) 안에서
  //  - b가 a가 끝나는 날(하루 안) 시작하면 종료-시작(FS)
  //  - 아니면 b가 a 진행 중에 시작할 때 시작-시작(SS) + 지연(예: 굴착은 흙막이 45% 진행 뒤)
  const links = new Map();
  const same = (a, b) => a !== b && (a.block === b.block || a.block === '*') && (!a.bldg || a.bldg === b.bldg) && a.start < b.start;
  acts.forEach(b => {
    const fs = acts.filter(a => same(a, b) && Math.abs(a.end - b.start) <= 1).sort((x, y) => y.end - x.end)[0];
    if (fs) { links.set(b, { a: fs, type: 1, lag: 0 }); return; }
    const ss = acts.filter(a => same(a, b) && a.end > b.start).sort((x, y) => y.start - x.start)[0];
    if (ss) links.set(b, { a: ss, type: 3, lag: Math.round(b.start - ss.start) });
  });
  const T = tasks.map((t, i) => {
    const L = t.act && links.get(t.act), pt = L && actTask.get(L.a);
    return `    <Task>
      <UID>${t.uid}</UID><ID>${i + 1}</ID><Name>${xesc(t.name)}</Name>
      <OutlineLevel>${t.level}</OutlineLevel><Summary>${t.summary ? 1 : 0}</Summary><Manual>${t.summary ? 0 : 1}</Manual>
      <Start>${iso(t0, t.start)}</Start><Finish>${isoEnd(t0, t.end)}</Finish>
      <ManualStart>${iso(t0, t.start)}</ManualStart><ManualFinish>${isoEnd(t0, t.end)}</ManualFinish>
      <Duration>${edur(t.end - t.start)}</Duration><DurationFormat>8</DurationFormat>
      <ConstraintType>${t.summary ? 0 : 4}</ConstraintType>${t.summary ? '' : `<ConstraintDate>${iso(t0, t.start)}</ConstraintDate>`}${t.cat ? `
      <Notes>${xesc(t.cat)}</Notes>` : ''}${pt ? `
      <PredecessorLink><PredecessorUID>${pt.uid}</PredecessorUID><Type>${L.type}</Type><LinkLag>${L.lag * 14400}</LinkLag><LagFormat>8</LagFormat></PredecessorLink>` : ''}
    </Task>`;
  }).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <Name>${xesc(name)}</Name><Title>${xesc(name)}</Title>
  <ScheduleFromStart>1</ScheduleFromStart><StartDate>${iso(t0, 0)}</StartDate><FinishDate>${isoEnd(t0, end)}</FinishDate>
  <CalendarUID>1</CalendarUID><MinutesPerDay>480</MinutesPerDay><MinutesPerWeek>2400</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>
  <Calendars><Calendar><UID>1</UID><Name>Standard</Name><IsBaseCalendar>1</IsBaseCalendar></Calendar></Calendars>
  <Tasks>
${T}
  </Tasks>
</Project>
`;
  return { xml, tasks: tasks.length, links: links.size };
}
