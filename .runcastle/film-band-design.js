// Design review only, never shipped: the state switcher for the film on the landing page.
// Served inline by site-design-server.ts at /film-band.
addEventListener('load', () => {
  const band = document.querySelector('.film')
  const box = document.querySelector('.film-box')
  const slab = band.querySelector('.film-slab')
  const source = box.querySelector('source')
  const states = ['closed', 'playing', 'failed']
  let state = new URLSearchParams(location.search).get('state')
  if (!states.includes(state)) state = 'closed'

  const style = document.createElement('style')
  style.textContent = `
    #dsgn{position:fixed;right:12px;bottom:12px;z-index:99;font:12px/1.5 system-ui;background:#fff8d6;color:#222;border:1px solid #c9b458;border-radius:8px;padding:8px 10px;max-width:250px}
    #dsgn summary{cursor:pointer;font-weight:600}
    #dsgn p{margin:6px 0 2px}
    #dsgn button{font:inherit;padding:2px 7px;margin:2px 3px 2px 0;border:1px solid #c9b458;border-radius:5px;background:#fff;color:#222;cursor:pointer}
    #dsgn button[aria-pressed=true]{background:#222;color:#fff}`
  document.head.append(style)

  const panel = document.createElement('details')
  panel.id = 'dsgn'
  panel.open = innerWidth > 640
  document.querySelector('.rc').append(panel)

  const report = () => parent.postMessage({ type: 'runcastle-design-report', state, tweaks: {} }, '*')
  const button = (text, on, click) => {
    const b = document.createElement('button')
    b.textContent = text
    b.setAttribute('aria-pressed', on)
    b.onclick = click
    return b
  }
  const line = (title, items) => {
    const p = document.createElement('p')
    p.textContent = title
    panel.append(p, ...items)
  }
  const show = () => band.scrollIntoView({ block: 'center', behavior: 'instant' })
  function render() {
    const summary = document.createElement('summary')
    summary.textContent = 'Design · states'
    panel.replaceChildren(summary)
    line('State', states.map((s) => button(s, s === state, () => go(s))))
  }
  function mark(s) {
    state = s
    history.replaceState(null, '', '?state=' + s)
    // A modal covers the page: the panel moves inside it so it can still be used.
    ;(box.open ? box : document.querySelector('.rc')).append(panel)
    render()
    report()
  }
  function go(s) {
    if (s === 'closed') {
      box.querySelector('.film-close').click()
      if (!box.open) mark(s)
      return
    }
    if (!box.open) slab.click()
    const video = box.querySelector('video')
    if (s === 'failed') source.dispatchEvent(new Event('error'))
    else {
      box.classList.remove('failed')
      // Opened by address there is no click yet, so the browser only allows it muted.
      video.play().catch(() => { video.muted = true; video.play().catch(() => {}) })
    }
    mark(s)
  }
  // The real page changes its own state too: keep the switcher in step.
  addEventListener('click', (e) => { if (e.target.closest('[data-film-open]') && state === 'closed') setTimeout(() => state === 'closed' && mark('playing')) })
  box.addEventListener('close', () => mark('closed'))
  // A dead end: no link leaves the page.
  addEventListener('click', (e) => { if (e.target.closest('a:not([data-film-open])')) e.preventDefault() }, true)

  render()
  show()
  if (state === 'closed') report()
  else go(state)
})
