// 글 줄이기: 설명 문장(힌트·부연·안내)은 화면에서 접어 두고 작은 ⓘ 아이콘만 남긴다. 아이콘을 누르면 그 글이 말풍선으로 뜬다.
// 페이지마다 따로 고치지 않고, 그려진 화면을 훑어 같은 규칙으로 바꾼다 (다시 그려져도 MutationObserver가 다시 적용).
import { icon } from './icons.js';

// 접을 설명 글 (버튼·입력이 들어 있는 것은 건드리지 않는다)
const TIP_SEL = [
  '.hint', '.sx-desc', '.g-d', '.sws-dim', '.ws-do', '.sx-dim', '.in-d', '.wz-go .note', '.intro-cta .note',
  '.atlas-legend > span', '.src-banner > span', '.intro-copy > p', '.f-leg > .note', '.blk > .note', '.grp > .note',
  '.sd-s', '.sx-guide .g-d', '.u-needs', '.pk-s',
].join(',');
// 아이콘만 남길 버튼(글은 툴팁으로)
const ICON_BTN_SEL = '.sws-ic';
const SKIP = '.s3, .sim-box svg, .tip-pop, [data-no-tip]';

let pop = null, popFor = null;
function closePop() { if (pop) { pop.hidden = true; popFor && popFor.setAttribute('aria-expanded', 'false'); popFor = null; } }
function openPop(btn, body) {
  if (!pop) {
    pop = document.createElement('div'); pop.className = 'tip-pop'; pop.setAttribute('role', 'tooltip'); pop.hidden = true;
    document.body.appendChild(pop);
    document.addEventListener('pointerdown', (e) => { if (pop && !pop.hidden && !pop.contains(e.target) && !e.target.closest('.tip-i')) closePop(); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
    window.addEventListener('scroll', closePop, { passive: true, capture: true });
    window.addEventListener('hashchange', closePop);
  }
  if (popFor === btn && !pop.hidden) { closePop(); return; }
  pop.innerHTML = body.innerHTML; pop.hidden = false; popFor = btn; btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect(), pw = Math.min(300, window.innerWidth - 24);
  pop.style.maxWidth = pw + 'px';
  const w = pop.offsetWidth, h = pop.offsetHeight;
  let x = r.left + r.width / 2 - w / 2; x = Math.max(12, Math.min(window.innerWidth - w - 12, x));
  let y = r.bottom + 8; if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 8);
  pop.style.left = Math.round(x) + 'px'; pop.style.top = Math.round(y) + 'px';
}

function tipify(el) {
  if (el.dataset.tip || el.closest(SKIP) || el.querySelector('button, input, select, textarea, a[href]')) return;
  const txt = el.textContent.trim(); if (txt.length < 2) return;
  el.dataset.tip = '1'; el.classList.add('tip-body');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'tip-i'; b.innerHTML = icon('info', 14);
  b.setAttribute('aria-label', txt.slice(0, 80)); b.setAttribute('aria-expanded', 'false'); b.title = '설명 보기';
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openPop(b, el); });
  el.insertAdjacentElement('beforebegin', b);
}
function iconBtn(el) {
  if (el.dataset.ib) return; el.dataset.ib = '1';
  const t = (el.querySelector('span') || el).textContent.trim();
  if (t && !el.title) el.title = t;
  if (t && !el.getAttribute('aria-label')) el.setAttribute('aria-label', t);
}
function scan(root) {
  if (!root.querySelectorAll) return;
  root.querySelectorAll(TIP_SEL).forEach(tipify);
  root.querySelectorAll(ICON_BTN_SEL).forEach(iconBtn);
  // '이 단계 설명' 접기는 없애고 설명은 ⓘ 하나로
  root.querySelectorAll('details.sx-more:not([open])').forEach(d => { d.open = true; });
  if (root.matches && root.matches(TIP_SEL)) tipify(root);
}

export function startDeclutter() {
  document.documentElement.classList.add('declutter');
  scan(document.body);
  let q = null;
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      const t = m.target;
      if (t.nodeType !== 1 || t.closest(SKIP)) continue;
      for (const n of m.addedNodes) if (n.nodeType === 1) (q || (q = new Set())).add(n);
    }
    if (q && !q.raf) { q.raf = requestAnimationFrame(() => { const s = q; q = null; s.forEach(n => n.isConnected && scan(n)); }); }
  });
  mo.observe(document.body, { childList: true, subtree: true });
}
