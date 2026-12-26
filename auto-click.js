// Intercelestial Auto Clicker (background service worker)
//
// Receives trusted-click requests from intercelestial-autoclick.js and
// delivers them through chrome.debugger (CDP Input.dispatchMouseEvent).
// JavaScript-dispatched clicks are isTrusted=false and are rejected by the
// site's verification handler, so real browser input is required.
//
// The debugger is attached only to the requesting tab, kept attached for a
// short idle window so consecutive steps do not repeatedly attach/detach, and
// released automatically when idle or when the tab closes. If the user clicks
// Chrome's "Cancel" button on the debugging infobar, auto-clicking stays off
// for that tab and the page falls back to manual clicks.

'use strict';

const DEBUGGER_PROTOCOL_VERSION = '1.3';
const IDLE_DETACH_MS = 15000;

const attachedTabs = new Map(); // tabId -> { timer: number | null }
const expectedDetaches = new Set(); // tabId whose detach was initiated by us
const canceledTabs = new Set(); // user pressed Cancel on the debugger infobar
let queue = Promise.resolve();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueue(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

function isIntercelestialSender(sender) {
  try {
    const host = new URL(sender.url || (sender.tab && sender.tab.url) || '').hostname.toLowerCase();
    return host === 'intercelestial.com' || host.endsWith('.intercelestial.com');
  } catch {
    return false;
  }
}

function errorText(err) {
  return String((err && err.message) || err || 'unknown error');
}

async function probeAttached(tabId) {
  try {
    await chrome.debugger.sendCommand(
      { tabId },
      'Runtime.evaluate',
      { expression: '1', returnByValue: true, silent: true }
    );
    return true;
  } catch {
    return false;
  }
}

async function ensureAttached(tabId) {
  if (attachedTabs.has(tabId)) return { ok: true };
  if (canceledTabs.has(tabId)) {
    return { ok: false, fatal: true, canceled: true, error: 'Auto-click dinonaktifkan untuk tab ini.' };
  }
  try {
    await chrome.debugger.attach({ tabId }, DEBUGGER_PROTOCOL_VERSION);
    attachedTabs.set(tabId, { timer: null });
    return { ok: true };
  } catch (err) {
    const msg = errorText(err);
    // "Another debugger is already attached" can mean either DevTools is open
    // or our previous attach survived a service-worker restart. Probe without
    // detaching: if the command goes through, the debugger is ours to use.
    if (/already attached/i.test(msg) && await probeAttached(tabId)) {
      attachedTabs.set(tabId, { timer: null });
      return { ok: true };
    }
    return { ok: false, fatal: true, error: msg };
  }
}

function clearIdleTimer(state) {
  if (state && state.timer != null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
}

async function detachTab(tabId) {
  const state = attachedTabs.get(tabId);
  if (!state) return;
  attachedTabs.delete(tabId);
  clearIdleTimer(state);
  expectedDetaches.add(tabId);
  try {
    await chrome.debugger.detach({ tabId });
  } catch {}
  // onDetach normally clears this; the timeout is a fallback for cases where
  // Chrome does not emit the event for our own detach call.
  setTimeout(() => expectedDetaches.delete(tabId), 2000);
}

function scheduleIdleDetach(tabId) {
  const state = attachedTabs.get(tabId);
  if (!state) return;
  clearIdleTimer(state);
  state.timer = setTimeout(() => {
    detachTab(tabId).catch(() => {});
  }, IDLE_DETACH_MS);
}

async function sendMouse(tabId, type, x, y, extra) {
  await chrome.debugger.sendCommand(
    { tabId },
    'Input.dispatchMouseEvent',
    Object.assign({ type, x, y }, extra)
  );
}

async function handleArm(tabId, sender) {
  if (!isIntercelestialSender(sender || {})) {
    return { ok: false, fatal: true, error: 'Bukan halaman intercelestial.com.' };
  }
  const attached = await ensureAttached(tabId);
  if (!attached.ok) return attached;
  // If the page never follows up with a click, release the debugger again.
  scheduleIdleDetach(tabId);
  return { ok: true };
}

async function handleClick(tabId, msg) {
  if (!isIntercelestialSender(msg.sender || {})) {
    return { ok: false, fatal: true, error: 'Bukan halaman intercelestial.com.' };
  }
  const x = Number(msg.x);
  const y = Number(msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > 20000 || y > 20000) {
    return { ok: false, fatal: true, error: 'Koordinat klik tidak valid.' };
  }

  const attached = await ensureAttached(tabId);
  if (!attached.ok) return attached;

  try {
    await sendMouse(tabId, 'mouseMoved', x, y, { button: 'none', buttons: 0 });
    await sendMouse(tabId, 'mousePressed', x, y, { button: 'left', buttons: 1, clickCount: 1 });
    await sleep(60);
    await sendMouse(tabId, 'mouseReleased', x, y, { button: 'left', buttons: 0, clickCount: 1 });
    scheduleIdleDetach(tabId);
    return { ok: true };
  } catch (err) {
    const msgText = errorText(err);
    // A failed command usually means the debugger was detached mid-click
    // (tab closed, user canceled, DevTools replaced it). Clear our state so
    // the next request can try a clean attach.
    const state = attachedTabs.get(tabId);
    if (state) {
      attachedTabs.delete(tabId);
      clearIdleTimer(state);
    }
    return { ok: false, fatal: true, canceled: canceledTabs.has(tabId), error: msgText };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || (msg.type !== 'IC_AUTOCLICK' && msg.type !== 'IC_AUTOCLICK_ARM')) return undefined;
  const tabId = sender.tab && sender.tab.id;
  if (typeof tabId !== 'number') {
    sendResponse({ ok: false, fatal: true, error: 'Tab tidak diketahui.' });
    return undefined;
  }
  const senderInfo = { url: sender.url, tab: { url: sender.tab && sender.tab.url } };
  const task = msg.type === 'IC_AUTOCLICK_ARM'
    ? () => handleArm(tabId, senderInfo)
    : () => handleClick(tabId, {
      x: msg.x,
      y: msg.y,
      text: msg.text,
      sender: senderInfo
    });
  enqueue(task).then(sendResponse, (err) => {
    sendResponse({ ok: false, fatal: true, error: errorText(err) });
  });
  return true; // keep the message channel open for the async response
});

chrome.debugger.onDetach.addListener((source, reason) => {
  const tabId = source && source.tabId;
  if (typeof tabId !== 'number') return;
  const state = attachedTabs.get(tabId);
  if (state) {
    attachedTabs.delete(tabId);
    clearIdleTimer(state);
  }
  if (expectedDetaches.has(tabId)) {
    expectedDetaches.delete(tabId);
    return;
  }
  if (reason === 'canceled_by_user') canceledTabs.add(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const state = attachedTabs.get(tabId);
  if (state) {
    attachedTabs.delete(tabId);
    clearIdleTimer(state);
  }
  expectedDetaches.delete(tabId);
  canceledTabs.delete(tabId);
});
