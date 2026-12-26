// Intercelestial Button Helper (ISOLATED world, Firefox)
//
// Firefox has no chrome.debugger API, so this extension cannot synthesize
// trusted mouse clicks there. The verification buttons are clicked manually.
//
// This helper only makes sure those manual clicks actually reach the button:
// some stages insert the button inside a <figure> whose absolutely positioned
// caption paints over it. When a verification button is visible but covered by
// another element, lift it above its siblings (position: relative + high
// z-index) so the real click lands on the button itself.

(() => {
  'use strict';

  if (window.__icButtonLiftInstalled) return;
  window.__icButtonLiftInstalled = true;

  const LABEL_RE = /^\s*(CLICK TO VERIFY|CONTINUE|GENERATE LINK|GET LINK)\s*$/i;
  const SCAN_MS = 500;
  const lifted = new WeakSet();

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

  function isCovered(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const fx = [0.5, 0.3, 0.7, 0.15, 0.85];
    const fy = [0.5, 0.3, 0.7, 0.2, 0.8];
    let tested = 0;
    for (const py of fy) {
      for (const px of fx) {
        const x = r.left + r.width * px;
        const y = r.top + r.height * py;
        // Points outside the viewport cannot be hit-tested; skip them.
        if (x < 0 || y < 0 || x >= vw || y >= vh) continue;
        tested++;
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === el || el.contains(hit))) return false;
      }
    }
    return tested > 0;
  }

  function lift(el) {
    try {
      el.style.setProperty('position', 'relative', 'important');
      el.style.setProperty('z-index', '2147483646', 'important');
    } catch {}
  }

  function scan() {
    let buttons;
    try {
      buttons = document.querySelectorAll('button.myButton');
    } catch {
      return;
    }
    for (let i = 0; i < buttons.length; i++) {
      const el = buttons[i];
      if (lifted.has(el) || !isShown(el)) continue;
      if (!LABEL_RE.test(labelOf(el))) continue;
      if (!isCovered(el)) continue;
      lifted.add(el);
      lift(el);
    }
  }

  try {
    const observer = new MutationObserver(scan);
    observer.observe(document.documentElement || document, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'style']
    });
  } catch {}

  try {
    setInterval(scan, SCAN_MS);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scan, { once: true });
    } else {
      scan();
    }
    window.addEventListener('load', scan, { once: true });
  } catch {}
})();
