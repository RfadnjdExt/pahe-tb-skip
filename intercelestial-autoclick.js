// Intercelestial Auto Clicker (ISOLATED world bridge)
//
// Finds the verification buttons on intercelestial.com (`button.myButton`
// with labels CLICK TO VERIFY / CONTINUE / GENERATE LINK / GET LINK), scrolls
// them into view, makes sure a real click point is not covered by another
// element, and asks the background worker (auto-click.js) to deliver a
// trusted mouse click through chrome.debugger.
//
// JavaScript `el.click()` / `dispatchEvent()` would produce isTrusted=false
// events, which the site's verification handler rejects, so trusted input is
// required. The worker is "armed" (debugger attached) before coordinates are
// measured, so a slow first attach cannot leave us clicking a stale position.
// If a click does not change the page, the same button is retried after a
// short delay. If the debugger cannot attach (for example DevTools is open),
// the bridge stops trying for the current page and the buttons keep working
// manually.

(() => {
  'use strict';

  if (window.__icAutoClickBridgeInstalled) return;
  window.__icAutoClickBridgeInstalled = true;

  const LABEL_RE = /^\s*(CLICK TO VERIFY|CONTINUE|GENERATE LINK|GET LINK)\s*$/i;
  const MIN_CLICK_GAP_MS = 900;
  const RETRY_AFTER_MS = 3000;
  const SCAN_MS = 400;
  const STABLE_MS = 200;

  const lastClicked = new WeakMap(); // button element -> { label, at }
  let inFlight = false;
  let lastClickAt = 0;
  let disabled = false;
  let fatalFailures = 0;
  let pendingTick = false;
  let stable = null; // { el, label, x, y, at }

  function labelOf(el) {
    return String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isShown(el) {
    try {
      if (!el.isConnected) return false;
      if (!el.getClientRects || !el.getClientRects().length) return false;
      const style = window.getComputedStyle(el);
      return !!style && style.display !== 'none' && style.visibility !== 'hidden';
    } catch {
      return false;
    }
  }

  function ensureInView(el) {
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    if (r.width <= 0 || r.height <= 0) return;
    if (r.top >= 4 && r.left >= 0 && r.bottom <= vh - 4 && r.right <= vw) return;
    try {
      el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    } catch {
      try { el.scrollIntoView(); } catch {}
    }
  }

  function rectPoint(el, fx, fy) {
    const r = el.getBoundingClientRect();
    return {
      x: Math.round((r.left + r.width * fx) * 10) / 10,
      y: Math.round((r.top + r.height * fy) * 10) / 10
    };
  }

  function findHitPoint(el) {
    const fx = [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6];
    const fy = [0.5, 0.3, 0.7, 0.2, 0.8];
    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1) {
        // Some stages insert the button inside a figure whose absolutely
        // positioned caption paints over it. Lift the button above its
        // siblings so the trusted click lands on the button itself.
        try {
          el.style.setProperty('position', 'relative', 'important');
          el.style.setProperty('z-index', '2147483646', 'important');
        } catch {}
        ensureInView(el);
      }
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      for (const py of fy) {
        for (const px of fx) {
          const p = rectPoint(el, px, py);
          if (p.x < 0 || p.y < 0 || p.x >= vw || p.y >= vh) continue;
          const hit = document.elementFromPoint(p.x, p.y);
          if (hit && (hit === el || el.contains(hit))) return p;
        }
      }
    }
    return null;
  }

  function finishClick(el, label, resp, didClick) {
    inFlight = false;
    lastClickAt = Date.now();

    if (resp && resp.canceled) {
      // The user pressed Cancel on Chrome's debugging infobar: respect that
      // and leave all remaining buttons for manual clicks.
      disabled = true;
      return;
    }
    if (resp && resp.ok && didClick) {
      lastClicked.set(el, { label, at: Date.now() });
      fatalFailures = 0;
      return;
    }
    if (resp && resp.fatal) {
      fatalFailures += 1;
      // One retry in case of a transient failure (for example DevTools is
      // open), then leave the rest to the user instead of fighting the
      // browser/DevTools.
      if (fatalFailures >= 2) disabled = true;
    }
  }

  function armThenClick(el, label) {
    inFlight = true;
    let armSettled = false;

    const onArm = (resp, lastError) => {
      if (armSettled) return;
      armSettled = true;
      if (lastError) {
        finishClick(el, label, { ok: false, fatal: true, error: lastError.message || String(lastError) }, false);
        return;
      }
      if (!resp || !resp.ok) {
        finishClick(el, label, resp || { ok: false, fatal: true, error: 'No response from background worker.' }, false);
        return;
      }

      // Measure again now that the debugger is attached, so the click uses
      // the current position of the button after the page has settled.
      ensureInView(el);
      const p = findHitPoint(el);
      if (!p) {
        finishClick(el, label, { ok: false, fatal: false, error: 'Button is no longer clickable.' }, false);
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: 'IC_AUTOCLICK', x: p.x, y: p.y, text: label }, (clickResp) => {
          const err = chrome.runtime.lastError;
          if (err) finishClick(el, label, { ok: false, fatal: true, error: err.message }, true);
          else finishClick(el, label, clickResp || { ok: false, fatal: false }, true);
        });
      } catch (e) {
        finishClick(el, label, { ok: false, fatal: true, error: String(e) }, true);
      }
    };

    try {
      chrome.runtime.sendMessage({ type: 'IC_AUTOCLICK_ARM' }, (resp) => {
        onArm(resp, chrome.runtime.lastError);
      });
    } catch (e) {
      onArm(null, { message: String(e) });
    }
  }

  function tick() {
    if (disabled || inFlight) return;
    if (Date.now() - lastClickAt < MIN_CLICK_GAP_MS) return;
    // Wait until the page has finished loading so the button position no
    // longer moves while we click. Earlier clicks can land on empty space
    // when late ads/images push the verification box down the page.
    if (document.readyState !== 'complete') {
      stable = null;
      return;
    }

    let buttons;
    try {
      buttons = document.querySelectorAll('button.myButton');
    } catch {
      return;
    }
    for (let i = 0; i < buttons.length; i++) {
      const el = buttons[i];
      if (!isShown(el)) continue;
      const label = labelOf(el);
      if (!LABEL_RE.test(label)) continue;

      const previousClick = lastClicked.get(el);
      if (previousClick && previousClick.label === label && Date.now() - previousClick.at < RETRY_AFTER_MS) {
        stable = null;
        return;
      }

      ensureInView(el);
      const p = findHitPoint(el);
      if (!p) {
        stable = null;
        continue;
      }

      const now = Date.now();
      if (!stable || stable.el !== el || stable.label !== label ||
          Math.abs(stable.x - p.x) > 2 || Math.abs(stable.y - p.y) > 2) {
        stable = { el, label, x: p.x, y: p.y, at: now };
        return; // confirm the position is unchanged on the next tick
      }
      if (now - stable.at < STABLE_MS) return;

      stable = null;
      armThenClick(el, label);
      return; // one click at a time
    }
    stable = null;
  }

  function scheduleTick() {
    if (pendingTick) return;
    pendingTick = true;
    setTimeout(() => {
      pendingTick = false;
      tick();
    }, 60);
  }

  try {
    const observer = new MutationObserver(scheduleTick);
    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      characterData: true
    });
  } catch {}

  try {
    setInterval(tick, SCAN_MS);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scheduleTick, { once: true });
    } else {
      scheduleTick();
    }
    window.addEventListener('load', scheduleTick, { once: true });
  } catch {}
})();
