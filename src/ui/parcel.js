// 지번 → 실제 필지 (V-World 연속지적도·용도지역). 매스 화면 두 곳(공동주택 · 그 밖의 용도)이 함께 쓴다.
// 필지의 중심 위경도 · 면적 · 장단변비 · 장축 각도로 '직접 입력한 택지'를 만든다. 필지 모양을 넣었으니 지도 맞춤(옮기기·돌리기)은 하지 않는다 (manual).
import { lookupParcel, vworldKey } from '../sim/vworld.js';
import { CUSTOM_DEFAULT } from '../sim/sites.js';

const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f0 = (v) => Math.round(v).toLocaleString('ko-KR');
let last = ''; // 화면을 다시 그려도 마지막 안내를 남긴다

export const parcelHTML = (p, cur) => `<div class="md m-jb">
  <label for="${p}-jb" class="label-sm">지번으로 실제 필지 (V-World 연속지적도)</label>
  <div class="md-row"><input type="text" id="${p}-jb" placeholder="부산 해운대구 중동 1015" autocomplete="off" value="${esc((cur && cur.parcel && cur.parcel.query) || '')}"><button type="button" class="chipbtn" id="${p}-jb-go">찾기</button></div>
  <div id="${p}-jb-msg" role="status">${last}</div>
</div>`;

// 필지 → 택지 선택값 (store.site). base: 지금 택지(세대수·층수 같은 계획값을 이어받는다)
export function siteFromParcel(b, q, base) {
  const B = { ...CUSTOM_DEFAULT, ...(base || {}) };
  // 필지가 원래 택지보다 작으면 계획 세대도 면적에 맞춘다
  // 필지 각도는 북쪽이 위(반시계 +)에서 잰다. 계획 좌표는 남쪽이 +z라 부호가 반대
  const units = B.units && B.area && b.area < B.area ? Math.max(20, Math.round(B.units * b.area / B.area)) : B.units;
  return { ...B, id: 'custom', name: b.addr || q, gu: '', dong: '', lat: +b.lat.toFixed(6), lng: +b.lng.toFixed(6), area: Math.round(b.area), aspect: +Math.max(1, b.aspect).toFixed(2), rot: -Math.round(b.rot || 0) || 0, units, netRatio: 100, manual: true,
    parcel: { pnu: b.pnu, addr: b.addr, zone: b.zone, query: q, parts: b.parts } };
}

// onSite(sel, boundary): 찾은 필지로 택지를 바꾼다. alive(): 화면이 아직 살아 있는지
export function bindParcel(root, p, { base, onSite, alive = () => true }) {
  const $ = (id) => root.querySelector('#' + id);
  const say = (html) => { last = html; const m = $(`${p}-jb-msg`); if (m) m.innerHTML = html; };
  async function go() {
    const q = $(`${p}-jb`).value.trim(); if (!q) return;
    if (!vworldKey()) { say('<div class="warnbox">V-World 인증키가 없습니다. 설계 모델(IFC) 화면의 대지 경계 칸에 키를 넣거나, 키가 들어간 theypstudio.com/bim-ai-sim 에서 열어 주세요.</div>'); return; }
    say('<div class="infobox">V-World에서 필지를 찾는 중…</div>'); $(`${p}-jb-go`).disabled = true;
    try {
      const r = await lookupParcel(q);
      if (!alive()) return;
      if (r.error) { say(`<div class="warnbox">${esc(r.error)}${/인증키|연결|시간 초과/.test(r.error) ? ' · 키는 등록한 사이트 주소(theypstudio.com)에서만 동작합니다.' : ''}</div>`); return; }
      const b = r.boundary;
      say(`<div class="infobox">${esc(b.addr || q)} · ${f0(b.area)}㎡${b.zone ? ' · ' + esc(b.zone) : ''}${b.parts > 1 ? ` · ${b.parts}조각 중 가장 큰 필지` : ''}. 이 필지 자리·크기·방향으로 대지를 놓았습니다.</div>`);
      onSite(siteFromParcel(b, q, base()), b);
    } catch (e) { if (alive()) say(`<div class="warnbox">${esc(e.message || e)}</div>`); }
    finally { const bt = $(`${p}-jb-go`); if (bt) bt.disabled = false; }
  }
  $(`${p}-jb-go`).addEventListener('click', go);
  $(`${p}-jb`).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}
