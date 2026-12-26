// Pahe+ Ad & Reload Fix
//
// Runs on pahe.plus (the intermediate captcha page opened before the final
// download link) in MAIN world at document_start, before the page's own
// scripts. It fixes two problems caused by the page's ad scripts:
//
// 1. ENDLESS RELOAD LOOP
//    pahe.plus injects an ad iframe pointing at hipodi.com/r/v2?...&d=<page>.
//    When hipodi's validator has no ad to serve it redirects the iframe back to
//    `d` (the pahe.plus page itself). The page template contains a frame-buster:
//
//      if (window.self !== window.top) {
//        window.top.location.href = window.location.href;
//      }
//
//    So the same-origin iframe reloads the top page, which injects the iframe
//    again, forever. We block hipodi.com from loading inside an <iframe>.
//
// 2. AD POPUP ON "Click here to continue"
//    Two inline popunder scripts wrap the captcha button (`#invisibleCaptchaShortlink.btn-captcha`):
//
//    a) A pointer-gesture script (same family as intercelestial.com) that opens
//       an ad via a hidden <area>/<form> on trusted input events. It stays idle
//       for 5 seconds after its sessionStorage timestamp `_q5t` is touched.
//       We refresh `_q5t` on every input event in window capture phase before
//       the page's listeners, so this script remains idle and lets the trusted
//       click reach the captcha button normally.
//
//    b) A click-grabber that listens for a trusted `click` on the captcha
//       button and immediately opens an ad by dispatching a synthetic click on
//       a hidden <area> (or falling back to a hidden <form> submit). We cancel
//       that untrusted synthetic click with preventDefault() only — no
//       stopImmediatePropagation — so the grabber's own `onclick` handler
//       marks itself as "already handled" and it skips its form fallback, while
//       the real user click and the page's captcha submission keep working.

(() => {
  'use strict';

  if (window.__pahePlusReloadFixInstalled) return;
  window.__pahePlusReloadFixInstalled = true;
  window.__pahePlusReloadFixVersion = 2;

  // ---------------------------------------------------------------------------
  // 1. Block the hipodi.com iframe that triggers the reload loop.
  // ---------------------------------------------------------------------------
  const BLOCKED_IFRAME_RE = /^https?:\/\/(?:[\w-]+\.)*hipodi\.com(?:\/|$)/i;

  function isBlockedIframeUrl(value) {
    return typeof value === 'string' && BLOCKED_IFRAME_RE.test(value.trim());
  }

  function neutralizeIframe(frame) {
    if (!frame || frame.nodeType !== 1) return;
    if (String(frame.tagName || '').toUpperCase() !== 'IFRAME') return;
    let src = '';
    try {
      src = frame.getAttribute('src') || '';
    } catch {}
    if (!isBlockedIframeUrl(src)) return;
    try { frame.removeAttribute('src'); } catch {}
    try { frame.remove(); } catch {}
  }

  function scanIframes(root) {
    if (!root || root.nodeType !== 1) return;
    neutralizeIframe(root);
    if (!root.querySelectorAll) return;
    let frames;
    try {
      frames = root.querySelectorAll('iframe');
    } catch {
      return;
    }
    for (let i = 0; i < frames.length; i++) neutralizeIframe(frames[i]);
  }

  try {
    const desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
    if (desc && desc.set) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
        configurable: true,
        enumerable: desc.enumerable,
        get: desc.get,
        set(value) {
          if (isBlockedIframeUrl(value)) return;
          return desc.set.call(this, value);
        }
      });
    }
  } catch {}

  try {
    const origSetAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (
        this &&
        String(this.tagName || '').toUpperCase() === 'IFRAME' &&
        String(name).toLowerCase() === 'src' &&
        isBlockedIframeUrl(value)
      ) {
        return;
      }
      return origSetAttribute.apply(this, arguments);
    };
  } catch {}

  // ---------------------------------------------------------------------------
  // 2. Keep the pointer-gesture popunder idle and track newly added targets.
  // ---------------------------------------------------------------------------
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
      // Expando used by the click-grabber variant that checks `el.__o1`.
      el.__o1 = 1;
    } catch {}
  }

  function markTarget(target) {
    let el = target;
    if (el && el.nodeType === 3) el = el.parentElement; // text node
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const tag = String(n.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'A' || hasClass(n, 'myButton') || hasClass(n, 'btn-captcha')) {
        mark(n);
      }
    }
  }

  function scanTree(root) {
    if (!root || root.nodeType !== 1) return;
    markTarget(root);
    scanIframes(root);
    if (!root.querySelectorAll) return;
    let nodes;
    try {
      nodes = root.querySelectorAll('button, a[href], .myButton, .btn-captcha');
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
    // Runs before the page's capture listeners (registered at document_start).
    // Do not stop propagation or preventDefault: the trusted event must reach
    // the captcha button's own handlers.
    refreshCooldown();
    markTarget(e.target);
  }

  for (const type of EVENT_TYPES) {
    window.addEventListener(type, onInput, { capture: true, passive: true });
  }

  // ---------------------------------------------------------------------------
  // 3. Cancel the click-grabber's synthetic ad click (hidden <area>/<a>).
  //    Only preventDefault is called so the grabber's own onclick handler still
  //    runs and marks the attempt as handled (preventing its <form> fallback).
  // ---------------------------------------------------------------------------
  window.addEventListener(
    'click',
    (e) => {
      if (e.isTrusted) return;
      const t = e.target;
      if (!t || t.nodeType !== 1) return;
      const tag = String(t.tagName || '').toUpperCase();
      if (tag === 'AREA' || tag === 'A') {
        try { e.preventDefault(); } catch {}
      }
    },
    { capture: true }
  );

  // ---------------------------------------------------------------------------
  // 4. Watch for dynamically inserted content (ads, buttons, iframes).
  // ---------------------------------------------------------------------------
  try {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === 1) scanTree(node);
        }
      }
    });
    const target = document.documentElement || document;
    observer.observe(target, { childList: true, subtree: true });
  } catch {}

  function scanAll() {
    try {
      const nodes = document.querySelectorAll('button, a[href], .myButton, .btn-captcha');
      for (let i = 0; i < nodes.length; i++) mark(nodes[i]);
    } catch {}
    scanIframes(document.documentElement || document);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scanAll, { once: true });
  } else {
    scanAll();
  }
  window.addEventListener('load', scanAll, { once: true });
})();
