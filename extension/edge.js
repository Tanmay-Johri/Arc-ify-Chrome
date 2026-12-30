// The narrow sidebar that slides out when the pointer touches the edge of the
// window while Chrome's own side panel is closed. This runs in every page but
// reads nothing from it: it watches the pointer near the edge, and shows the
// sidebar in a frame that the page cannot see into.
(() => {
  if (window.top !== window || window.spacesEdge) return;
  window.spacesEdge = true;
  const REACH = 3;    // px from the edge that count as touching it
  const INTENT = 70;  // ms it has to stay there
  const LINGER = 220; // ms it stays after the pointer has gone
  let host, card, frame, under, on = false, side = 'left', width = 260;
  let intent, leaving, scrap, held = false, quietUntil = 0, ready = false, barred = false; // barred: this site allows no frames
  let standing = false, cleared = null, full = innerWidth; // standing in for the docked sidebar; that one was put away for full screen
  let whenDrawn = null, coming = null; // drawn out of sight for a tab you are about to go to

  const alive = () => !!chrome.runtime?.id; // false once the extension has been reloaded
  // On our own empty tab this runs as part of the page, elsewhere apart from it.
  const send = msg => (alive() ? chrome.runtime.sendMessage(msg).catch(() => null) : Promise.resolve(null));

  /** The space's background on the card itself, until the sidebar has drawn. */
  const night = matchMedia('(prefers-color-scheme: dark)');
  function paper(look) {
    const l = night.matches ? look.dark : look.light;
    card.style.background = l.base;
    under.style.background = l.top.replace(/url\("(textures\/[a-z]+\.webp)"\)/g, (_, f) => `url("${chrome.runtime.getURL(f)}")`);
    under.style.opacity = l.strength;
  }

  function build(p) {
    host = document.createElement('div');
    host.stay = !!p.stay;
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0 auto auto 0!important;width:0!important;height:0!important;z-index:2147483647!important;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { color-scheme: light; }
      .card { position: fixed; top: 6px; bottom: 6px; overflow: hidden; border-radius: 14px; box-shadow: 0 10px 40px rgb(0 0 0 / .34), 0 0 0 .5px rgb(0 0 0 / .3); transition: transform .2s cubic-bezier(.22, .8, .24, 1), visibility 0s .2s; visibility: hidden; will-change: transform; }
      .left { left: 6px; transform: translateX(calc(-100% - 40px)); } .right { right: 6px; transform: translateX(calc(100% + 40px)); }
      .on { transform: none; visibility: visible; transition: transform .2s cubic-bezier(.22, .8, .24, 1); } .now { transition: none; }
      /* A frame that has nothing to show yet is drawn white. Keep it out of sight until it says it has painted. */
      iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; color-scheme: light dark; opacity: 0; }
      .painted iframe { opacity: 1; }
      .stay { top: 0; bottom: 0; border-radius: 0; box-shadow: none; } .stay.left { left: 0; } .stay.right { right: 0; } .stay .grip { display: none; }
      .under { position: absolute; inset: 0; }
      .grip { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize; } .left .grip { right: 0; } .right .grip { left: 0; }
      .sizing iframe { pointer-events: none; }
      @media (prefers-reduced-motion: reduce) { .card, .on { transition: none; } }`;
    card = document.createElement('div');
    frame = document.createElement('iframe');
    frame.src = `${chrome.runtime.getURL('panel.html')}#${p.token}|${p.spaceId || ''}|${night.matches ? 'dark' : 'light'}|${p.stay ? 'stay' : ''}`;
    under = document.createElement('div');
    under.className = 'under';
    const grip = document.createElement('div');
    grip.className = 'grip';
    card.append(under, frame, grip);
    root.append(style, card);
    paper(p.look);
    card.addEventListener('mouseenter', stay);
    grip.addEventListener('pointerdown', e => {
      grip.setPointerCapture(e.pointerId);
      card.classList.add('sizing');
      held = true;
      grip.onpointermove = m => { width = Math.round(Math.min(420, Math.max(200, (side === 'left' ? m.clientX - 6 : innerWidth - 6 - m.clientX)))); card.style.width = `${width}px`; };
      grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; card.classList.remove('sizing'); held = false; send({ type: 'peekWidth', width }); };
      e.preventDefault();
    });
    ready = false;
    (document.documentElement || document).append(host);
    // A few sites forbid every frame, and then an error page loads that says nothing. Better no sidebar than an
    // empty card. Go by that and not by the clock: a sidebar that is only slow must not be given up on.
    const mine = host;
    frame.onload = () => setTimeout(() => { if (host === mine && !ready) { barred = true; coming = null; hide(true); drop(); } }, 400);
  }

  function show(p, now) {
    if (on && (standing || !p.stay)) return;
    if (on) hide(true);
    standing = !!p.stay;
    if (barred) return standing ? undefined : void send({ type: 'unpeek' });
    clearTimeout(scrap); stay();
    if (host && (host.stay !== standing || !host.isConnected || !frame.contentWindow)) drop();
    side = p.side; width = p.width;
    if (!host) build(p);
    card.className = `card ${side}${now ? ' now' : ''}${standing ? ' stay' : ''}`;
    card.style.width = `${width}px`;
    paper(p.look);
    coming = null;
    card.offsetWidth; // so it starts from outside
    card.classList.add('on');
    frame.contentWindow?.postMessage({ spaces: 'painted?' }, '*');
    on = true; held = false;
  }
  function hide(now) {
    if (!on) return;
    on = standing = false;
    stay();
    card.classList.toggle('now', !!now);
    card.classList.remove('on');
    if (!document.hidden) send({ type: 'unpeek' });
    clearTimeout(scrap);
    scrap = setTimeout(drop, host.stay ? 3000 : now ? 0 : 20000); // ready for the next time, but not for ever; a stand-in may still be doing what you clicked
  }
  function drop() { host?.remove(); host = card = frame = under = null; on = false; }
  const stay = () => { clearTimeout(leaving); leaving = null; };
  const leave = ms => { if (standing) return; stay(); leaving = setTimeout(() => { leaving = null; if (!held) hide(); }, ms); };

  function touch(which) {
    if (on || intent || barred || performance.now() < quietUntil || document.fullscreenElement) return;
    intent = setTimeout(async () => {
      const p = await send({ type: 'peek', side: which });
      intent = null;
      if (p?.value) show(p.value); else quietUntil = performance.now() + 700; // not wanted here, so do not keep asking
    }, INTENT);
  }
  const forget = () => { clearTimeout(intent); intent = null; };

  addEventListener('mousemove', e => {
    if (!e.isTrusted) return;
    if (on) {
      const x = side === 'left' ? e.clientX : innerWidth - e.clientX;
      if (x > width + 26) { if (!leaving) leave(LINGER); } else if (e.composedPath()[0] === host || x <= width + 6) stay();
      return;
    }
    if (e.buttons) return forget();
    if (e.clientX <= REACH) touch('left');
    else if (e.clientX >= innerWidth - REACH) touch('right');
    else if (intent) forget();
  }, { passive: true, capture: true });
  // When the window sits at the edge of the screen, or Chrome's own tabs are beside the page, the pointer leaves it instead.
  document.addEventListener('mouseleave', e => {
    if (!e.isTrusted || e.buttons) return;
    if (on) return leave(1200);
    if (e.clientX <= 0) touch('left'); else if (e.clientX >= innerWidth) touch('right');
  }, { passive: true });
  document.addEventListener('mouseenter', () => { if (!on && intent) forget(); }, { passive: true });
  // A video going full screen covers it, so start afresh on both sides of that.
  document.addEventListener('fullscreenchange', async () => {
    forget(); quietUntil = 0;
    if (document.fullscreenElement) {
      hide(true);
      const before = cleared, now = send({ type: 'makeRoom' });
      cleared = Promise.all([before, now]).then(([a, b]) => a || b?.value);
      return;
    }
    const was = cleared;
    cleared = null;
    if (!await was) return;
    const p = (await send({ type: 'comeBack' }))?.value;
    if (p && !document.hidden && !document.fullscreenElement) show(p, true);
  });
  // The stand-in's time is up at the next click or key that Chrome counts as one.
  for (const t of ['click', 'auxclick', 'keyup']) addEventListener(t, e => {
    // Docking takes the keyboard away from the page, so not while you are about to type here.
    if (standing && e.isTrusted && navigator.userActivation.isActive && !typing()) send({ type: 'dock' });
  }, true);
  const typing = () => { const n = document.activeElement; return !!n && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(n.tagName)); };
  addEventListener('resize', () => { if (standing && on && innerWidth < full - 40) hide(true); full = innerWidth; }); // the docked one is taking its place
  addEventListener('keydown', e => { if (on && !standing && e.key === 'Escape' && e.isTrusted) hide(); }, true);
  addEventListener('blur', () => setTimeout(() => { if (on && document.activeElement !== host) leave(600); }, 0));
  document.addEventListener('visibilitychange', () => { if (document.hidden && on) hide(true); else if (!document.hidden && coming) show(coming, true); });
  addEventListener('message', e => { // the sidebar has a dialog or menu open, or something is being dragged
    if (frame && e.source === frame.contentWindow && e.data?.spaces === 'ready') ready = true;
    else if (frame && e.source === frame.contentWindow && e.data?.spaces === 'painted') { if (on) card.classList.add('painted'); }
    else if (frame && e.source === frame.contentWindow && e.data?.spaces === 'drawn') { whenDrawn?.(); whenDrawn = null; }
    else if (frame && e.source === frame.contentWindow && e.data?.spaces) { held = e.data.spaces === 'hold'; if (!held) leave(LINGER * 3); }
  });
  if (location.protocol === 'chrome-extension:') { // our blank page: was it out where you came from?
    // Everything is fetched while it waits, so it can be out in the very first picture.
    let next = null, out = false;
    const fetchNext = async () => { next = (await send({ type: 'peekHere' }))?.value; };
    const ask = async () => {
      if (document.hidden) return;
      if (out && next) { show(next, true); next = null; }
      const p = (await send({ type: 'carried' }))?.value;
      if (p && !document.hidden) show(p, true); else if (!p && out) hide();
      fetchNext();
    };
    chrome.storage.session.get('out').then(r => { out = !!r.out?.length; });
    chrome.storage.session.onChanged.addListener(c => { if (c.out) out = !!c.out.newValue?.length; });
    chrome.storage.onChanged.addListener(c => { if (c.spaces) fetchNext(); });
    document.addEventListener('visibilitychange', ask);
    fetchNext().then(ask);
    // No message listener here: Chrome puts waiting pages to sleep, and then whoever asks waits for ever.
    chrome.storage.session.onChanged.addListener(c => { if (c.opened) { if (standing) setTimeout(hide, 300, true); else hide(); } });
  } else {
    // A page that has just been opened from the sidebar: have it out before the page draws.
    if (!document.hidden) send({ type: 'carried' }).then(p => { if (p?.value && !document.hidden) show(p.value, true); });
    chrome.runtime.onMessage.addListener((m, from, reply) => {
    if (m?.prepare) {
      if (!document.hidden) return;
      drop();
      coming = m.prepare;
      width = coming.width;
      build(coming);
      card.className = `card ${coming.side} now`;
      card.style.width = `${width}px`;
      whenDrawn = () => reply(true);
      clearTimeout(scrap);
      scrap = setTimeout(() => { coming = null; drop(); }, 4000); // you did not come after all
      return true;
    }
    if (m?.key) { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent(m.key.type, { ...m.key, bubbles: true, cancelable: true, composed: true })); return; }
    if (m?.peek) show(m.peek, true); // you switched tabs in the sidebar: it stays out
    else if (m?.unpeek) { if (standing) setTimeout(hide, 300, true); else hide(); }
    });
  }
})();
