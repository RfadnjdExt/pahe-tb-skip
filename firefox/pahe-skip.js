// Pahe Download Ad Skipper
// pahe.ink loads popunder scripts that hijack input events on download links
// (a.shortc-button / .box.download a). They arm on pointerdown/touchstart and
// open https://admediacore.com/r/<token> on pointerup/click via a hidden
// anchor, swallowing the real click.
//
// This script runs first (MAIN world, document_start) and registers capture
// listeners on window before the page's scripts. For events on download links
// it stops event propagation so the page's popunder scripts never see the
// gesture, while leaving the browser's native link navigation untouched.
//
// NOTE: pahe.ink also sabotages Element.prototype.closest (replaces it with a
// getter returning a function that always returns null), so this script must
// NOT use closest(); it walks parentElement manually and checks classList.
(() => {
  'use strict';

  if (window.__paheAdSkipInstalled) return;
  window.__paheAdSkipInstalled = true;
  window.__paheAdSkipVersion = 3;

  const EVENT_TYPES = [
    'pointerdown',
    'touchstart',
    'pointerup',
    'touchend',
    'mousedown',
    'mouseup',
    'click'
  ];

  function hasClass(el, name) {
    try {
      if (el.classList && el.classList.contains(name)) return true;
    } catch {}
    const raw = el.getAttribute && el.getAttribute('class');
    return !!raw && (' ' + raw + ' ').indexOf(' ' + name + ' ') !== -1;
  }

  function isPlainPrimaryActivation(e) {
    // Touch events have button undefined or 0; mouse/pointer left button === 0.
    if (typeof e.button === 'number' && e.button > 0 && e.pointerType !== 'touch') return false;
    // Respect modifier clicks (open in new tab/window, copy link, etc.).
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    return true;
  }

  function isDownloadAnchor(el) {
    if (!el || el.nodeType !== 1) return false;
    if (String(el.tagName || '').toUpperCase() !== 'A') return false;
    if (!el.hasAttribute || !el.hasAttribute('href')) return false;
    if (hasClass(el, 'shortc-button')) return true;

    // Any anchor inside <div class="box download ..."> counts too.
    for (let p = el.parentElement; p && p.nodeType === 1; p = p.parentElement) {
      if (hasClass(p, 'box') && hasClass(p, 'download')) return true;
    }
    return false;
  }

  function findDownloadLink(target) {
    let el = target;
    if (el && el.nodeType === 3) el = el.parentElement; // text node
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (isDownloadAnchor(n)) return n;
    }
    return null;
  }

  function guard(e) {
    if (!isPlainPrimaryActivation(e)) return;

    const link = findDownloadLink(e.target);
    if (!link) return;

    const rawHref = link.getAttribute('href');
    if (!rawHref) return;

    let url;
    try {
      url = new URL(rawHref, location.href);
    } catch {
      return;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // Keep page scripts (popunder ad hijackers) from seeing this event at all.
    // Capture-phase stopImmediatePropagation on window runs before any listener
    // registered by the page, because this script runs at document_start.
    // No preventDefault: the browser's native link activation still opens the
    // real destination (target="_blank" -> new tab).
    e.stopImmediatePropagation();
    e.stopPropagation();
  }

  for (const type of EVENT_TYPES) {
    window.addEventListener(type, guard, {
      capture: true,
      passive: type === 'touchstart' || type === 'touchend'
    });
  }
})();
