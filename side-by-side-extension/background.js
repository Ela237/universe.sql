// Pairs a tab with its copy in a second window, and relays scrolling between them.
// Pair: { main, side: tab ids, sync: bool, restore: { windowId, state, bounds } }

const MENU_ID = "duplicate-on-side";

let pairsPromise;
function loadPairs() {
  // session storage survives the service worker being put to sleep
  pairsPromise ??= chrome.storage.session.get("pairs").then((r) => r.pairs ?? []);
  return pairsPromise;
}
function savePairs(pairs) {
  pairsPromise = Promise.resolve(pairs);
  return chrome.storage.session.set({ pairs });
}
async function findPair(tabId) {
  return (await loadPairs()).find((p) => p.main === tabId || p.side === tabId);
}
const partnerOf = (pair, tabId) => (pair.main === tabId ? pair.side : pair.main);

// The tab may be closed, still loading, or a page extensions cannot run in.
const send = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg).catch(() => {});
const inject = (tabId) =>
  chrome.scripting
    .executeScript({ target: { tabId }, files: ["content.js"] })
    .catch((e) => console.info("No scroll controls on this page:", e.message));

// Work area of the screen holding most of the window.
async function workAreaFor(win) {
  const overlap = ({ workArea: a }) =>
    Math.max(0, Math.min(win.left + win.width, a.left + a.width) - Math.max(win.left, a.left)) *
    Math.max(0, Math.min(win.top + win.height, a.top + a.height) - Math.max(win.top, a.top));
  const displays = await chrome.system.display.getInfo();
  return displays.reduce((best, d) => (overlap(d) > overlap(best) ? d : best)).workArea;
}

const opening = new Set();

async function openOnSide(tab) {
  if (opening.has(tab.id)) return;
  opening.add(tab.id);
  try {
    const existing = await findPair(tab.id);
    if (existing) {
      // Already side by side: bring the other one forward.
      const other = await chrome.tabs.get(partnerOf(existing, tab.id));
      await chrome.windows.update(other.windowId, { focused: true });
      return;
    }

    const win = await chrome.windows.get(tab.windowId);
    const area = await workAreaFor(win);
    const half = Math.floor(area.width / 2);
    const { top, height } = area;

    // duplicate() keeps the tab's history, then the copy moves to its own window.
    const copy = await chrome.tabs.duplicate(tab.id);
    const pairs = await loadPairs();
    await savePairs([
      ...pairs,
      {
        main: tab.id,
        side: copy.id,
        sync: false,
        restore: {
          windowId: win.id,
          state: win.state,
          bounds: { left: win.left, top: win.top, width: win.width, height: win.height },
        },
      },
    ]);

    const sideWin = await chrome.windows.create({ tabId: copy.id, incognito: tab.incognito });
    // Positions passed to create() are ignored when it adopts a tab, so set them here.
    if (sideWin.state !== "normal") await chrome.windows.update(sideWin.id, { state: "normal" });
    await chrome.windows.update(sideWin.id, {
      left: area.left + half,
      top,
      width: area.width - half,
      height,
    });
    await chrome.tabs.update(tab.id, { active: true });
    // A maximized window must become normal before it can be resized.
    if (win.state !== "normal") await chrome.windows.update(win.id, { state: "normal" });
    await chrome.windows.update(win.id, { left: area.left, top, width: half, height });

    await Promise.all([inject(tab.id), inject(copy.id)]);
  } finally {
    opening.delete(tab.id);
  }
}

async function endPair(pair, closedTabId) {
  await savePairs((await loadPairs()).filter((p) => p !== pair));
  const left = partnerOf(pair, closedTabId);
  send(left, { type: "end" });
  if (left !== pair.main) return;
  const { windowId, state, bounds } = pair.restore;
  await chrome.windows
    .update(windowId, state === "normal" ? bounds : { state })
    .catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() =>
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Duplicate this page on the side",
      contexts: ["page", "frame", "selection", "link", "image", "video", "audio", "editable"],
      documentUrlPatterns: ["http://*/*", "https://*/*", "file:///*"],
    })
  );
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID && tab) openOnSide(tab);
});
chrome.action.onClicked.addListener(openOnSide);

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const pair = await findPair(tabId);
  if (pair) await endPair(pair, tabId);
});

// Put the controls back after a reload or a followed link.
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (change.status === "complete" && (await findPair(tabId))) inject(tabId);
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  (async () => {
    const tabId = sender.tab?.id;
    const pair = await findPair(tabId);
    if (!pair) return;
    const both = (m) => [pair.main, pair.side].forEach((id) => send(id, m));

    if (msg.type === "scroll") {
      if (pair.sync) send(partnerOf(pair, tabId), msg);
    } else if (msg.type === "hello") {
      both({ type: "state", sync: pair.sync });
    } else if (msg.type === "toggle") {
      pair.sync = !pair.sync;
      await savePairs(await loadPairs());
      both({ type: "state", sync: pair.sync });
    } else if (msg.type === "close") {
      await chrome.tabs.remove(pair.side);
    }
  })();
});
