// 03 매스 · 설계 모델: 설계가 끝난 IFC 파일을 브라우저에서 읽어(서버로 보내지 않음) 층·층고·바닥 면적·지하 층을 뽑고,
// 생성 규칙 대신 그 모델로 공법·4D·5D·위험을 계산한다. 대지는 면적·비례를 넣거나 CAD 좌표를 붙여 넣는다.
import { store } from '../store.js';
import { pipeline, fmt, won, onThemeChange, tip } from '../pipeline.js';
import { useOf } from '../sim/uses.js';
import { head, sub, escH } from '../ui/sys.js';
import { modelFromIFC, parseBoundary, defaultSiteFor } from '../sim/ifcmodel.js';
import { lookupParcel, vworldKey, setVworldKey, keySource, KEY_RE } from '../sim/vworld.js';
import { fallbackFor } from '../sim/ctxload.js';
import { createViewer } from '../sim/viewer.js';

export const title = '03 설계 모델';
// 이 화면의 섹션은 처음부터 펼쳐 둔다 (모델을 읽은 결과를 바로 봐야 하므로). 요소 분류만 접는다
const subO = (...a) => sub(...a).replace('<div class="sx-sub"', '<div class="sx-sub" data-open="1"');
const MAX_MB = 200;
const GROUP_NAME = { wall: '벽', curtain: '커튼월·판넬', slab: '슬래브', roof: '지붕', column: '기둥', beam: '보', footing: '기초', pile: '말뚝', stair: '계단·경사로', door: '문', window: '창', finish: '마감', lift: '승강기', mep: '설비', misc: '가구·난간 등', proxy: '분류 안 됨 (Proxy)', other: '그 밖' };

// web-ifc(WASM)는 이 화면에서 처음 쓸 때만 내려받는다 (약 3MB)
let ifcApi = null;
// 모델을 바꾼 뒤 화면 전체(아래 단계 요약 포함)를 다시 그릴 때 넘기는 안내 문구
let flash = null;
async function ifcReader() {
  if (ifcApi) return ifcApi;
  const [W, wasm, rd] = await Promise.all([import('web-ifc'), import('web-ifc/web-ifc.wasm?url'), import('../sim/ifcread.js')]);
  const api = new W.IfcAPI();
  await api.Init((path) => (path.endsWith('.wasm') ? wasm.default : path), true);
  ifcApi = { api, W, readIFC: rd.readIFC };
  return ifcApi;
}

export function mount(root) {
  const $ = (id) => root.querySelector('#' + id);
  let viewer = null, R = null, busy = false, msg = null;
  const st = () => store.get();
  const u = useOf(st().use || 'housing');

  root.innerHTML = head({
    title: 'Model',
    dim: `${u.name} · 설계 모델(IFC)로 시뮬레이션`,
    desc: '설계가 끝난 건물이 있으면 생성 규칙 대신 그 모델의 층·층고·바닥 면적·지하 층수로 공정과 공사비를 계산합니다. 파일은 이 브라우저 안에서만 읽고 어디에도 올리지 않습니다.',
    stats: [['지상 / 지하', '<b id="k-fl">—</b>', 'FLOORS'], ['연면적', '<b id="k-gfa">—</b>', 'GFA'], ['공기 · 공사비', '<b id="k-sc">—</b>', 'TIME · COST']],
    actions: `<a class="btn ghost" href="#/site">← Site</a><button type="button" class="btn ghost" id="m-clear" hidden>모델 지우고 생성 규칙으로</button><a class="btn acc" href="#/method" id="m-go">Method <span class="ar">→</span></a>`,
  }) + `
  <div class="wrap md">
    <section class="sx-sec">${sub('03.1', 'IFC 파일 불러오기', 'Revit · ArchiCAD · Rhino · SketchUp · Tekla에서 IFC 2x3 또는 IFC4로 내보낸 파일')}
      <div class="panel pad md-drop" id="m-drop">
        <label class="btn acc" for="m-file">IFC 파일 고르기</label><input type="file" id="m-file" accept=".ifc,.IFC" hidden>
        <span class="hint">또는 이 칸에 끌어다 놓기 · 최대 ${MAX_MB}MB</span>
        <div id="m-status" role="status" aria-live="polite"></div>
        <details class="sx-more"><summary>프로그램별 내보내기 방법</summary><ul class="issues md-how">
          <li><b>Revit</b> 파일 → 내보내기 → IFC. "IFC 2x3 Coordination View 2.0" 또는 IFC4 Reference View, 층(Level)마다 "건물 층" 체크</li>
          <li><b>ArchiCAD</b> 파일 → 다른 이름으로 저장 → IFC, 변환기 "General Translator"</li>
          <li><b>Rhino</b> (VisualARQ·Rhino.Inside) 또는 <b>SketchUp</b> Pro: 내보내기 → IFC. 층 정보가 없으면 높이로 층을 나눕니다</li>
          <li>층(IfcBuildingStorey)과 슬래브가 있어야 바닥 면적이 정확합니다. 분류 안 된 요소(Proxy)가 많으면 경고를 띄웁니다</li></ul></details>
      </div></section>
    <div id="m-body"></div>
  </div>`;

  function setStatus(html, tone = '') { msg = { html, tone }; const el = $('m-status'); if (el) el.innerHTML = html ? `<div class="${tone || 'infobox'}">${html}</div>` : ''; }

  async function readFile(file) {
    if (busy || !file) return;
    if (!/\.ifc$/i.test(file.name)) { setStatus(`${escH(file.name)}: IFC 파일(.ifc)만 읽을 수 있습니다. 설계 프로그램에서 IFC로 내보내 주세요.`, 'warnbox'); return; }
    if (file.size > MAX_MB * 1048576) { setStatus(`파일이 ${fmt(file.size / 1048576, 0)}MB로 너무 큽니다 (최대 ${MAX_MB}MB). 건축 요소만 골라 내보내 보세요.`, 'warnbox'); return; }
    busy = true; setStatus(`${escH(file.name)} 읽는 중… (IFC 엔진을 처음 쓸 때 몇 초 걸립니다)`);
    try {
      const [{ api, W, readIFC }, buf] = await Promise.all([ifcReader(), file.arrayBuffer()]);
      await new Promise(r => setTimeout(r, 30)); // 상태 문구가 먼저 그려지게
      const raw = readIFC(api, W, new Uint8Array(buf));
      const m = modelFromIFC(raw, file.name);
      if (m.error) { setStatus(`${escH(file.name)}: ${m.error}`, 'warnbox'); return; }
      const prev = st().model;
      m.site = prev && prev.site && prev.site.src !== 'auto' ? prev.site : defaultSiteFor(m);
      m.loaded = new Date().toISOString().slice(0, 10);
      store.set({ model: m });
      flash = { html: `${escH(file.name)}을 읽었습니다: 지상 ${m.floors.length}개 층 · 지하 ${m.basement.length}개 층 · 요소 ${fmt(m.total)}개`, tone: 'okbox' };
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch (e) {
      console.error(e);
      setStatus(`이 파일을 읽지 못했습니다: ${escH(String(e && e.message || e))}. 다른 IFC 버전(2x3·4)으로 다시 내보내 보세요.`, 'warnbox');
    } finally { busy = false; }
  }

  // 대지 경계 다각형: 중심으로 옮기고 긴 변이 가로가 되게 돌린다 (시뮬레이션의 직사각형 대지와 같은 방향)
  function sitePoly(s) {
    const n = s.pts.length, cx = s.pts.reduce((a, p) => a + p[0], 0) / n, cz = s.pts.reduce((a, p) => a + p[1], 0) / n, t = -(s.rot || 0) * Math.PI / 180, c = Math.cos(t), sn = Math.sin(t);
    return s.pts.map(([x, z]) => { const dx = x - cx, dz = z - cz; return `${(dx * c - dz * sn).toFixed(2)},${(-(dx * sn + dz * c)).toFixed(2)}`; }).join(' ');
  }
  // 평면 그림: 기준층 윤곽(모델 좌표, 기준층 중심 기준)과 대지 사각형
  function planSVG(m) {
    const s = m.site, A = s.area, asp = Math.max(1, s.aspect || 1), W = Math.sqrt(A * asp), D = A / W;
    const big = [...m.floors].sort((a, b) => b.area - a.area)[0];
    const base = m.basement[0];
    const ext = Math.max(W, D, m.typ.w, m.typ.d) * 0.62, vb = `${-ext} ${-ext} ${ext * 2} ${ext * 2}`;
    const poly = (h) => h.map(p => p.join(',')).join(' ');
    const bw = base ? Math.sqrt(base.area * m.typ.w / m.typ.d) : 0, bd = base ? base.area / bw : 0;
    return `<svg viewBox="${vb}" class="md-plan" role="img" aria-label="대지와 건물 평면">
      ${s.pts && s.pts.length > 2 ? `<polygon points="${sitePoly(s)}" class="md-site"/>` : `<rect x="${-W / 2}" y="${-D / 2}" width="${W}" height="${D}" class="md-site"/>`}
      ${base ? `<rect x="${-bw / 2}" y="${-bd / 2}" width="${bw}" height="${bd}" class="md-base"/>` : ''}
      ${big && big.hull.length > 2 ? `<polygon points="${poly(big.hull)}" class="md-big"/>` : ''}
      <rect x="${-m.typ.w / 2}" y="${-m.typ.d / 2}" width="${m.typ.w}" height="${m.typ.d}" class="md-typ"/>
    </svg><p class="hint md-leg"><i class="md-k site"></i>대지 ${fmt(W, 0)}×${fmt(D, 0)}m <i class="md-k typ"></i>기준층 ${fmt(m.typ.w, 1)}×${fmt(m.typ.d, 1)}m${base ? ' <i class="md-k base"></i>지하층 (면적만큼, 위치는 가정)' : ''}</p>`;
  }

  function refresh() {
    const m = st().model;
    $('m-clear').hidden = !m;
    $('m-go').classList.toggle('dis', !m);
    if (!m) {
      $('m-body').innerHTML = `<section class="sx-sec"><div class="panel pad"><p>아직 불러온 모델이 없습니다. 모델 없이 진행하면 <a href="#/mass">생성 규칙 매스</a>로 계산합니다.</p></div></section>`;
      ['k-fl', 'k-gfa', 'k-sc'].forEach(k => { $(k).textContent = '—'; });
      if (viewer) { viewer.dispose(); viewer = null; }
      return;
    }
    R = pipeline();
    const C = R.conf();
    $('k-fl').textContent = `${m.floors.length}층 / B${m.basement.length}`;
    $('k-gfa').textContent = `${fmt(m.gfaAbove + m.gfaBelow)}㎡`;
    $('k-sc').textContent = `${R.S.months}개월 · ${won(R.E.total, 1)}`;
    const s = m.site, rows = [...m.floors].reverse().concat(m.basement);
    const groups = Object.entries(m.groups).sort((a, b) => b[1] - a[1]);
    $('m-body').innerHTML = `
    <section class="sx-sec">${subO('03.2', '3D 확인', `${escH(m.name)} · ${m.schema} · 불러온 날 ${m.loaded || '—'}`)}
      <div class="ws md-ws"><div class="stage" id="m-stage"></div></div></section>
    <section class="sx-sec">${subO('03.3', '대지 경계', s.src === 'auto' ? '아직 넣지 않아 건물 둘레 6m 여유로 가정했습니다' : s.src === 'parcel' ? `${escH(s.addr || s.jibun || '지번')} · 연속지적도 필지${s.zone ? ' · ' + escH(s.zone) : ''}` : s.src === 'poly' ? `좌표 ${s.n}점에서 계산` : '직접 넣은 면적·비례')}
      <div class="md-grid">
        <div class="panel pad">${planSVG(m)}</div>
        <div class="panel pad md-site-in">
          <label for="m-jibun" class="label-sm">지번으로 찾기 (V-World 연속지적도·용도지역)</label>
          <div class="md-row"><input type="text" id="m-jibun" placeholder="서울 성동구 성수동1가 685-412" value="${escH(s.query || '')}"><button type="button" class="chipbtn" id="m-jibun-go">찾기</button></div>
          ${s.src === 'parcel' ? `<p class="md-note">필지 ${fmt(s.area)}㎡ · 꼭짓점 ${s.n}개${s.parts > 1 ? ` · 조각 ${s.parts}개 중 가장 큰 것` : ''}${s.zone ? ` · 용도지역 <b>${escH(s.zone)}</b>` : ''}${s.pnu ? ` · PNU ${escH(s.pnu)}` : ''}. 여러 필지를 합친 대지는 아래 면적을 직접 고쳐 주세요.</p>` : ''}
          <details class="sx-more md-key"${vworldKey() ? '' : ' open'}><summary>V-World 인증키 ${keySource() === 'build' ? '(사이트에 설정됨)' : keySource() === 'local' ? '(이 브라우저에 저장됨)' : '(필요)'}</summary>
            <div class="md-row"><input type="text" id="m-key" placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" autocomplete="off" spellcheck="false"><button type="button" class="chipbtn" id="m-key-set">저장</button></div>
            <p class="hint">vworld.kr에서 발급한 키. 이 브라우저에만 저장되고 키를 등록한 도메인에서만 동작합니다.</p></details>
          <div class="ctl"><label for="m-area">대지 면적</label><span class="inbox"><input type="number" id="m-area" min="30" max="5000000" step="1" value="${s.area}"><span class="unit">㎡</span></span></div>
          <div class="ctl"><label for="m-asp">긴 변 ÷ 짧은 변</label><span class="inbox"><input type="number" id="m-asp" min="1" max="6" step="0.05" value="${s.aspect}"><span class="unit">배</span></span></div>
          <button type="button" class="chipbtn" id="m-site-set">면적·비례 적용</button>
          <label for="m-poly" class="label-sm md-pl">또는 대지 경계 좌표 붙여넣기 (m, 한 줄에 x, y · CAD 폴리라인 좌표)</label>
          <textarea id="m-poly" rows="5" placeholder="0, 0&#10;32.5, 0&#10;32.5, 21&#10;0, 21"></textarea>
          <button type="button" class="chipbtn" id="m-poly-set">좌표로 대지 만들기</button>
          <div id="m-site-msg" role="status"></div>
          ${(s.src === 'poly' || s.src === 'parcel') && s.fill < 0.85 ? `<p class="hint">대지가 사각형이 아니어서(외접 사각형의 ${Math.round(s.fill * 100)}%) 시뮬레이션은 같은 면적의 사각형으로 계산합니다. 굴착·흙막이 길이가 조금 짧게 나올 수 있습니다.</p>` : ''}
          <p class="hint">${s.src === 'parcel' ? '지번으로 찾은 필지의 위치(위도·경도)를 씁니다. 지반·주변 맥락 자료는 02 Site에서 고른 택지 것을 그대로 씁니다.' : `위치·지반·주변 맥락은 02 Site에서 고른 택지(${escH(R.site.name)})를 그대로 씁니다.`}</p>
        </div>
      </div></section>
    <section class="sx-sec">${subO('03.4', '층별 추출 결과', `지상 ${fmt(m.gfaAbove)}㎡ · 지하 ${fmt(m.gfaBelow)}㎡ · 높이 ${fmt(m.height, 1)}m`)}
      ${m.warnings.length ? `<div class="warnbox md-warn"><b>확인할 것</b><ul>${m.warnings.map(w => `<li>${escH(w)}</li>`).join('')}</ul></div>` : '<div class="okbox md-warn">층마다 슬래브 윗면으로 바닥 면적을 셌습니다.</div>'}
      <div class="panel"><div class="tw"><table class="md-t"><thead><tr><th>층</th><th>층고</th><th>바닥 면적</th><th>면적 근거</th></tr></thead><tbody>
        ${rows.map(f => `<tr><td>${escH(f.name)}${f.lv < 0 ? ' <span class="hint">지하</span>' : ''}</td><td>${fmt(f.h, 2)}m</td><td>${fmt(f.area)}㎡</td><td>${f.src === 'slab' ? '슬래브 윗면' : '<span class="warn-t">윤곽 × 0.9 (슬래브 없음)</span>'}</td></tr>`).join('')}
      </tbody></table></div></div></section>
    <section class="sx-sec">${sub('03.5', '요소 분류', `${fmt(m.total)}개 요소 · 층에 담기지 않은 요소 ${fmt(m.noStorey)}개`)}
      <div class="panel pad"><dl class="md-groups">${groups.map(([g, n]) => `<div${g === 'proxy' ? ' class="warn-t"' : ''}><dt>${GROUP_NAME[g] || g}</dt><dd>${fmt(n)}</dd></div>`).join('')}</dl>
      <p class="hint">지금은 층·층고·바닥 면적·지하 층수를 시뮬레이션에 씁니다. 벽·창 같은 요소 물량은 아직 단가 계산에 직접 넣지 않고, 기존 면적당 단가를 씁니다.</p></div></section>
    <section class="sx-sec">${subO('03.6', '이 모델로 계산한 값', `숫자의 근거: ${C.groupName || '견줄 실제 현장 없음'} · 신뢰도 공기 ${C.time.grade} · 공사비 ${C.cost.grade}`)}
      <div class="panel pad"><dl class="md-groups">
        <div><dt>공기 (점추정)</dt><dd>${R.S.months}개월</dd></div><div><dt>공기 범위 P10~P90</dt><dd>${fmt(C.time.p10, 1)}~${fmt(C.time.p90, 1)}개월</dd></div>
        <div><dt>총공사비</dt><dd>${won(R.E.total, 1)}</dd></div><div><dt>㎡당</dt><dd>${fmt(R.E.perM2)}만원</dd></div>
        <div><dt>공사비 범위 P10~P90</dt><dd>${won(C.cost.p10, 1)}~${won(C.cost.p90, 1)}</dd></div></dl>
        ${C.group === 'small' ? `<p class="hint">연면적 1만2천㎡ 미만이라 서울 소규모 근생·업무 신축 ${C.nReal}곳(2025년 사용승인)의 착공→사용승인 기간과 견줍니다. 착공신고일 기준이라 실제 공사보다 길게 잡힌 현장이 섞여 있습니다. 단가는 큰 단지 기준이라 공사비 등급은 D(참고용)입니다.</p>` : ''}
        <p><a class="btn acc" href="#/method">이 모델로 공법 고르기 <span class="ar">→</span></a></p></div></section>`;
    bindSite();
    mountViewer();
  }

  function mountViewer() {
    if (viewer) { viewer.dispose(); viewer = null; }
    const stage = $('m-stage'); if (!stage) return;
    viewer = createViewer(stage, {});
    if (viewer) { viewer.setPlan(R.gen.plan, fallbackFor(R.gen.plan)); viewer.setModel(R.gen); viewer.setView('axon'); viewer.paint('use', null); const bi = R.gen.bldgs.findIndex(b => b.model); if (bi >= 0 && viewer.focusBuilding) viewer.focusBuilding(bi); }
    else stage.insertAdjacentHTML('beforeend', '<div class="warnbox" style="margin:14px">이 기기에서 WebGL을 쓸 수 없어 3D를 표시하지 못했습니다.</div>');
  }

  // 그림용 경계 점: 최대 64점, 0.01m
  const slim = (pts) => { const st2 = Math.max(1, Math.ceil(pts.length / 64)); return pts.filter((_, i) => i % st2 === 0).map(([x, z]) => [+x.toFixed(2), +z.toFixed(2)]); };
  function setSite(site) {
    const m = st().model; if (!m) return;
    store.set({ model: { ...m, site } });
    refresh();
  }
  function bindSite() {
    $('m-site-set').addEventListener('click', () => {
      const area = +$('m-area').value, aspect = +$('m-asp').value;
      if (!(area >= 30 && area <= 5e6) || !(aspect >= 1 && aspect <= 6)) { $('m-site-msg').innerHTML = '<div class="warnbox">면적은 30㎡~500만㎡, 비례는 1~6배로 넣어 주세요.</div>'; return; }
      setSite({ area: Math.round(area), aspect: +aspect.toFixed(2), rot: 0, src: 'manual' });
    });
    $('m-poly-set').addEventListener('click', () => {
      const b = parseBoundary($('m-poly').value);
      if (b.error) { $('m-site-msg').innerHTML = `<div class="warnbox">${escH(b.error)}</div>`; return; }
      setSite({ area: b.area, aspect: Math.max(1, b.aspect), rot: b.rot, fill: b.fill, n: b.n, pts: slim(b.pts), src: 'poly' });
    });
    $('m-key-set').addEventListener('click', () => {
      const k = $('m-key').value.trim();
      if (!KEY_RE.test(k)) { $('m-site-msg').innerHTML = '<div class="warnbox">인증키 모양이 아닙니다 (8-4-4-4-12자리 영문·숫자).</div>'; return; }
      setVworldKey(k); $('m-site-msg').innerHTML = '<div class="okbox">키를 이 브라우저에 저장했습니다. 지번을 넣고 찾기를 눌러 보세요.</div>';
    });
    const go = async () => {
      const qy = $('m-jibun').value.trim(); if (!qy) return;
      if (!vworldKey()) { $('m-site-msg').innerHTML = '<div class="warnbox">먼저 V-World 인증키를 저장해 주세요.</div>'; root.querySelector('.md-key').open = true; return; }
      $('m-site-msg').innerHTML = '<div class="infobox">V-World에서 필지를 찾는 중…</div>'; $('m-jibun-go').disabled = true;
      try {
        const r = await lookupParcel(qy);
        if (r.error) { $('m-site-msg').innerHTML = `<div class="warnbox">${escH(r.error)}</div>`; return; }
        const b = r.boundary;
        setSite({ area: b.area, aspect: Math.max(1, b.aspect), rot: b.rot, fill: b.fill, n: b.n, pts: slim(b.pts), src: 'parcel', query: qy, addr: b.addr, jibun: b.jibun, pnu: b.pnu, zone: b.zone, parts: b.parts, lat: +b.lat.toFixed(6), lng: +b.lng.toFixed(6) });
      } catch (e) {
        $('m-site-msg').innerHTML = `<div class="warnbox">${escH(String(e && e.message || e))}. 키에 등록한 서비스 URL과 지금 주소(${escH(location.origin)})가 같은지 확인해 주세요.</div>`;
      } finally { const bt = $('m-jibun-go'); if (bt) bt.disabled = false; }
    };
    $('m-jibun-go').addEventListener('click', go);
    $('m-jibun').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }

  $('m-file').addEventListener('change', (e) => readFile(e.target.files[0]));
  const drop = $('m-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('on'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('on'); readFile(e.dataTransfer.files[0]); });
  $('m-clear').addEventListener('click', () => {
    store.set({ model: null });
    // 매스 단계 주소에서 지웠으면 생성 규칙 매스 화면으로 다시 그린다
    flash = { html: '모델을 지웠습니다. 이제 생성 규칙 매스로 계산합니다.', tone: 'okbox' };
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  $('m-go').addEventListener('click', (e) => { if (!st().model) { e.preventDefault(); setStatus('먼저 IFC 파일을 불러오거나, 생성 규칙 매스로 진행하려면 03 Mass로 가세요.', 'warnbox'); } });

  const offTheme = onThemeChange(() => { if (viewer) viewer.applyTheme(); });
  refresh();
  if (flash) { setStatus(flash.html, flash.tone); flash = null; }
  return () => { offTheme(); if (viewer) viewer.dispose(); tip(null); };
}
