// Intercelestial Ad Skipper
//
// intercelestial.com (the page opened after clicking a pahe.ink download
// button) injects two popunder hijackers around its "CLICK TO VERIFY" button:
//
// 1. A click-grabber (z-obfuscated inline script) that listens for
//    `mousedown`/`click` in capture phase on document/window and targets
//    BUTTON / .myButton / A[href]. It checks `el.__o1` to make sure it only
//    fires once per element, then opens an ad via a hidden <area>/<a>/<form>.
//
// 2. A pointer-gesture hijacker that listens for pointer/touch/mouse events
//    and opens the ad (`window.__sd2` -> redirect chain -> ardance.org/...)
//    on the first real mousedown/click, calling preventDefault() and
//    stopImmediatePropagation() so the page's own verification click handler
//    never runs. It has a built-in 5-second cooldown stored in
//    sessionStorage under `_q5t`; while that timestamp is recent it stays
//    idle and lets the event through untouched.
//
// 3. An external popunder "layer" library (riskaudioblinked.com/<path>/<key>.js,
//    loaded together with portalfluently.com/sfp.js) drops a full-screen
//    transparent overlay (`div` with inline `--rdata` + an `<a target="_blank">`
//    to the popunder URL, z-index 2147483650) on top of the page, and registers
//    a capture `mousedown` listener on document that calls
//    `window.open(popunderUrl, "_blank")`. The overlay is what swallows the
//    click on "CLICK TO VERIFY" and opens the ad tab. Normally the script is
//    blocked by rules.json (DNR) and portalfluently.com is blocked too; this
//    script also provides a fallback: it filters `window.open` for ad hosts and
//    hides the overlay (`display:none` + `pointer-events:none`) so the click
//    falls through to the real button.
//
// This script runs in MAIN world at document_start, before the page scripts.
// It neutralises all of them without blocking the page's own click handler:
//   - marks buttons/links/`.myButton` with `__o1 = 1` so hijacker #1 skips;
//   - refreshes sessionStorage `_q5t` on every input event (capture phase on
//     window, registered before the page's listeners) so hijacker #2 sees its
//     cooldown active and returns without opening anything or swallowing the
//     event;
//   - hides the popunder layer overlay and suppresses `window.open` calls to
//     the popunder/ad hosts.
//
// The events therefore stay trusted (`isTrusted === true`) and reach the
// verification buttons' own handlers exactly as the site intends.

(() => {
  'use strict';

  if (window.__intercelestialAdSkipInstalled) return;
  window.__intercelestialAdSkipInstalled = true;
  window.__intercelestialAdSkipVersion = 4;

  // Hosts used by the external popunder layer and its companion scripts.
  const AD_HOST_RE = /(^|\.)(riskaudioblinked\.com|portalfluently\.com|spendsdetachment\.com|kettledroopingcontinuation\.com|protrafficinspector\.com|mamshirt\.com|admediacore\.com)$/i;

  function isAdUrl(url) {
    try {
      const host = new URL(String(url == null ? '' : url), location.href).hostname.toLowerCase();
      return !!host && AD_HOST_RE.test(host);
    } catch {
      return false;
    }
  }

  // The popunder library calls `window.open(url, "_blank")` from its capture
  // mousedown handler. Refuse only ad hosts so any legitimate new-tab flow of
  // the page still works.
  // The page sometimes replaces window.open after document_start (its own
  // wrapper), which would drop our guard, so re-apply it from the periodic
  // scan below whenever the current window.open is not guarded.
  function guardWindowOpen() {
    try {
      const currentOpen = window.open;
      if (typeof currentOpen !== 'function' || currentOpen.__icAdSkipWrapped) return;
      const guardedOpen = function (url) {
        if (isAdUrl(url)) return null;
        return currentOpen.apply(this, arguments);
      };
      guardedOpen.__icAdSkipWrapped = true;
      try {
        Object.defineProperty(window, 'open', {
          configurable: true,
          writable: true,
          value: guardedOpen
        });
      } catch {
        window.open = guardedOpen;
      }
    } catch {}
  }

  guardWindowOpen();

  // CSS hiding the layer overlay. Keeping the node in the DOM (just hidden)
  // stops the library from re-creating it every 500 ms, because it checks
  // `document.getElementById(_tlid)` before inserting a new one.
  const OVERLAY_CSS = 'div[style*="--rdata"]{display:none!important;pointer-events:none!important}div[style*="--rdata"] *{pointer-events:none!important}';

  function hideOverlay(el) {
    if (!el || el.nodeType !== 1 || !el.style) return;
    try {
      const style = el.getAttribute('style');
      if (!style || style.indexOf('--rdata') === -1) return;
      el.style.setProperty('display', 'none', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
    } catch {}
  }

  function hideOverlays(root) {
    if (!root || root.nodeType !== 1) return;
    hideOverlay(root);
    if (!root.querySelectorAll) return;
    let nodes;
    try {
      nodes = root.querySelectorAll('div[style*="--rdata"]');
    } catch {
      return;
    }
    for (let i = 0; i < nodes.length; i++) hideOverlay(nodes[i]);
  }

  try {
    const style = document.createElement('style');
    style.id = '__ic-popunder-overlay-hide';
    style.textContent = OVERLAY_CSS;
    (document.head || document.documentElement).appendChild(style);
  } catch {}

  const COOLDOWN_KEY = '_q5t';
  const EVENT_TYPES = [
    'pointerdown',
    'touchstart',
    'mousedown',
    'pointerup',
    'touchend',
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

  function mark(el) {
    if (!el || el.nodeType !== 1) return;
    try {
      // Expando read by the click-grabber: `if (el.__o1) return;`.
      el.__o1 = 1;
    } catch {}
  }

  function markTarget(target) {
    let el = target;
    if (el && el.nodeType === 3) el = el.parentElement; // text node
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const tag = String(n.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'A' || hasClass(n, 'myButton')) {
        mark(n);
      }
    }
  }

  function markTree(root) {
    if (!root || root.nodeType !== 1) return;
    markTarget(root);
    if (!root.querySelectorAll) return;
    let nodes;
    try {
      nodes = root.querySelectorAll('button, .myButton, a[href]');
    } catch {
      return;
    }
    for (let i = 0; i < nodes.length; i++) mark(nodes[i]);
  }

  function refreshCooldown() {
    try {
      sessionStorage.setItem(COOLDOWN_KEY, String(Date.now()));
    } catch {}
  }

  function onInput(e) {
    // Register our listener before the page's scripts (document_start), so
    // this runs before the page hijackers' capture listeners on window and
    // document. Do not stop propagation/preventDefault: let the real event
    // reach the verification button's own handler.
    refreshCooldown();
    markTarget(e.target);
  }

  for (const type of EVENT_TYPES) {
    window.addEventListener(type, onInput, { capture: true, passive: true });
  }

  // Keep newly inserted buttons/prelinks marked (the verification buttons are
  // created dynamically by the page's DOMContentLoaded code). Also auto-scroll
  // to the "Continue" / "Get Link" buttons when the page adds them after a
  // countdown, so the user doesn't have to hunt for them further down the page.
  const AUTO_SCROLL_RE = /\b(continue|get link|generate link)\b/i;
  const autoScrolled = new WeakSet();

  function isVisible(el) {
    try {
      if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return false;
      if (!el.getClientRects || !el.getClientRects().length) return false;
      const style = window.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden') return false;
      return true;
    } catch {
      return !!(el.offsetWidth || el.offsetHeight);
    }
  }

  function inView(el) {
    const rect = el.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    return rect.height > 0 && rect.top >= 0 && rect.bottom <= viewportHeight;
  }

  function maybeAutoScroll(el) {
    if (!el || el.nodeType !== 1) return;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag !== 'BUTTON' && !hasClass(el, 'myButton')) return;
    const text = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!AUTO_SCROLL_RE.test(text)) return;
    if (autoScrolled.has(el) || !isVisible(el)) return;
    autoScrolled.add(el);
    // Already comfortably on screen: don't move the page.
    if (inView(el)) return;
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      try { el.scrollIntoView(); } catch {}
    }
    // Smooth scrolling can stall in background/occluded tabs; make sure the
    // button actually ends up on screen shortly after.
    setTimeout(() => {
      try {
        if (el.isConnected && !inView(el)) {
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
        }
      } catch {}
    }, 700);
  }

  function scanAutoScroll(root) {
    guardWindowOpen();
    const scope = root && root.querySelectorAll ? root : document;
    let nodes;
    try {
      nodes = scope.querySelectorAll('button, .myButton');
    } catch {
      return;
    }
    for (let i = 0; i < nodes.length; i++) maybeAutoScroll(nodes[i]);
  }

  try {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === 1) {
            markTree(node);
            scanAutoScroll(node);
            // Popunder layer overlay can be inserted at any time; hide it
            // before the next paint/click. (Fallback for when CSP blocks the
            // injected <style>.)
            hideOverlays(node);
            // text/HTML changes can turn an existing element into a button
            if (mutation.target && mutation.target.nodeType === 1) scanAutoScroll(mutation.target);
          }
        }
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    hideOverlays(document.documentElement);
  } catch {}

  // Lightweight fallback in case a countdown swaps text without adding nodes.
  try {
    setInterval(() => scanAutoScroll(document), 500);
  } catch {}

  function markAll() {
    try {
      const nodes = document.querySelectorAll('button, .myButton, a[href]');
      for (let i = 0; i < nodes.length; i++) mark(nodes[i]);
    } catch {}
    scanAutoScroll(document);
    try { hideOverlays(document.documentElement); } catch {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', markAll, { once: true });
  } else {
    markAll();
  }
  window.addEventListener('load', markAll, { once: true });
})();
