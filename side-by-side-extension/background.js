// Pairs a tab with its copy in Chrome's split view, and relays scrolling between them.
// Pair: { main, side: tab ids, sync: bool }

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

const opening = new Set();

async function openOnSide(tab) {
  if (opening.has(tab.id)) return;
  opening.add(tab.id);
  try {
    if (await findPair(tab.id)) return; // already side by side

    // A tab can only be in one split, so leave any existing one first.
    const { splitViewId } = await chrome.tabs.get(tab.id);
    if (splitViewId !== chrome.tabs.SPLIT_VIEW_ID_NONE) await chrome.tabs.unsplit(splitViewId);

    const copy = await chrome.tabs.duplicate(tab.id);
    try {
      await chrome.tabs.createSplit([tab.id, copy.id]);
    } catch (e) {
      await chrome.tabs.remove(copy.id);
      throw e;
    }
    await savePairs([...(await loadPairs()), { main: tab.id, side: copy.id, sync: false }]);
    await chrome.tabs.update(tab.id, { active: true });
    await Promise.all([inject(tab.id), inject(copy.id)]);
  } finally {
    opening.delete(tab.id);
  }
}

async function endPair(pair) {
  await savePairs((await loadPairs()).filter((p) => p !== pair));
  send(pair.main, { type: "end" });
  send(pair.side, { type: "end" });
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
  if (pair) await endPair(pair);
});

chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  const pair = await findPair(tabId);
  if (!pair) return;
  // Separated from Chrome's own split view menu.
  if (change.splitViewId === chrome.tabs.SPLIT_VIEW_ID_NONE) await endPair(pair);
  // Put the controls back after a reload or a followed link.
  else if (change.status === "complete") inject(tabId);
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
