// PERMA styled dropdowns. Every <select> on the page gets a button that shows the chosen entry (with an
// optional second line data-s, tag data-t and colour dot data-h on each <option>) and a list that opens
// under it, with search for longer lists and keyboard use. The native select stays in the page, hidden:
// it keeps the value and fires change, so the page's own code needs no change.
;(() => {
  const esc = (x) => String(x == null ? '' : x).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const row = (o) => { const h = o.dataset.h
    return (h != null ? '<i class="dddot" style="--h:' + h + '"></i>' : '') + '<span class="ddtx"><b>' + esc(o.textContent) + '</b>' + (o.dataset.s ? '<small>' + esc(o.dataset.s) + '</small>' : '') + '</span>' +
      (o.dataset.t ? '<em class="ddtag">' + esc(o.dataset.t) + '</em>' : '') }
  // wrap a plain select: <span class="dd ddauto"><select class="ddnat">…</select><button class="ddbtn" data-dd></button></span>
  function wrap(s) {
    if (s.dataset.ddx || s.multiple || (s.size && s.size > 1) || s.closest('.dd')) { s.dataset.ddx = '1'; return }
    s.dataset.ddx = '1'
    const w = document.createElement('span'); w.className = 'dd ddauto'
    s.parentNode.insertBefore(w, s); w.appendChild(s); s.classList.add('ddnat'); s.tabIndex = -1; s.setAttribute('aria-hidden', 'true')
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ddbtn'; b.setAttribute('data-dd', ''); b.setAttribute('aria-haspopup', 'listbox')
    if (s.getAttribute('aria-label')) b.setAttribute('aria-label', s.getAttribute('aria-label'))
    w.appendChild(b)
  }
  function sync() {
    document.querySelectorAll('select:not([data-ddx])').forEach(wrap)
    document.querySelectorAll('.dd').forEach((dd) => {
      const s = dd.querySelector('select'), b = dd.querySelector('.ddbtn'); if (!s || !b) return
      const o = s.selectedOptions[0], html = (o ? row(o) : '<span class="ddtx"><b>–</b></span>') + '<span class="ddchev"></span>'
      if (b.dataset.h !== html) { b.innerHTML = html; b.dataset.h = html }
      b.disabled = s.disabled; b.classList.toggle('ph', !o || o.value === '')
    })
  }
  let open = null
  const pop = () => document.getElementById('ddpop')
  function close() { const p = pop(); if (p) p.remove(); if (open) open.setAttribute('aria-expanded', 'false'); open = null }
  function show(btn) {
    close()
    const s = btn.parentNode.querySelector('select'), opts = [...s.options].filter((o) => o.value !== '' || s.options.length === 1 || !/…$/.test(o.textContent.trim()))
    if (!opts.length || s.disabled) return
    const p = document.createElement('div'); p.id = 'ddpop'; p.className = 'ddpop'; p.setAttribute('role', 'listbox')
    p.innerHTML = (opts.length > 6 ? '<input class="ddq" placeholder="Search…" autocomplete="off" spellcheck="false">' : '') +
      '<div class="ddlist">' + opts.map((o) => '<button type="button" role="option" data-ddv="' + esc(o.value) + '" aria-selected="' + (o.selected) + '"' + (o.disabled ? ' disabled' : '') + '>' + row(o) + '<span class="ddok">✓</span></button>').join('') + '</div>'
    document.body.appendChild(p)
    const r = btn.getBoundingClientRect(), h = p.offsetHeight, below = innerHeight - r.bottom
    p.style.left = (r.left + scrollX) + 'px'; p.style.width = Math.max(r.width, 180) + 'px'
    if (r.left + Math.max(r.width, 180) > innerWidth - 8) p.style.left = (innerWidth - Math.max(r.width, 180) - 8 + scrollX) + 'px'
    p.style.top = (below < h + 12 && r.top > h + 12 ? r.top + scrollY - h - 6 : r.bottom + scrollY + 6) + 'px'
    open = btn; btn.setAttribute('aria-expanded', 'true'); p._sel = s; p._at = Date.now()
    const q = p.querySelector('.ddq')
    if (q) { q.focus({ preventScroll: true }); q.oninput = () => { const t = q.value.toLowerCase(); p.querySelectorAll('[data-ddv]').forEach((x) => { x.hidden = !x.textContent.toLowerCase().includes(t) }) } }
    else { const f = p.querySelector('[aria-selected="true"]') || p.querySelector('[data-ddv]'); if (f) f.focus({ preventScroll: true }) }
  }
  document.addEventListener('click', (e) => {
    const t = e.target, b = t.closest && t.closest('[data-dd]')
    if (b) { if (open === b) close(); else show(b); return }
    const v = t.closest && t.closest('#ddpop [data-ddv]')
    if (v) { const s = pop()._sel; s.value = v.dataset.ddv; close(); sync(); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return }
    if (!(t.closest && t.closest('#ddpop'))) close()
  })
  document.addEventListener('keydown', (e) => {
    const p = pop()
    if (!p) { const b = e.target.closest && e.target.closest('[data-dd]'); if (b && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); show(b) } return }
    if (e.key === 'Escape' || e.key === 'Tab') { const b = open; close(); if (b && e.key === 'Escape') b.focus(); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const xs = [...p.querySelectorAll('[data-ddv]')].filter((x) => !x.hidden && !x.disabled), i = xs.indexOf(document.activeElement); const n = xs[Math.max(0, Math.min(xs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) n.focus() }
    if (e.key === 'Enter' && document.activeElement && document.activeElement.classList.contains('ddq')) { const f = [...p.querySelectorAll('[data-ddv]')].find((x) => !x.hidden && !x.disabled); if (f) f.click() }
  })
  window.addEventListener('scroll', (e) => { const p = pop(); if (open && p && Date.now() - p._at > 250 && !(e.target.closest && e.target.closest('#ddpop'))) close() }, true)
  window.addEventListener('resize', close)
  // new selects and changed options anywhere on the page; a value set from code shows within a moment
  let queued = false
  const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; sync() }) }
  const start = () => { sync(); new MutationObserver((ms) => { if (ms.some((m) => !(m.target.closest && m.target.closest('#ddpop')) && !(m.target.classList && m.target.classList.contains('ddbtn')) && !(m.target.parentNode && m.target.parentNode.classList && m.target.parentNode.classList.contains('ddbtn')))) later() }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected'] }); setInterval(sync, 700) }
  document.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') later() })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start()
  window.PermaDD = { sync, close }
})()
