const MENU_ID = "duplicate-on-side";
const title = "Duplicate this page on the side";
const pairs = chrome.storage.session.get("pairs").then(r => r.pairs ?? []);
const save = list => chrome.storage.session.set({ pairs: list });
const findPair = async id => (await pairs).find(p => p.main === id || p.side === id);
const send = (id, msg) => chrome.tabs.sendMessage(id, msg).catch(() => {});
const both = (p, msg) => Promise.all([send(p.main, msg), send(p.side, msg)]);
const state = p => Promise.all([p.main, p.side].map(id =>
  send(id, { type: "state", mode: p.mode, revision: p.revision, corner: p.corners?.[id] })));
// Jumping to a figure or section only changes the #fragment, so it is still the same page.
// Fragments such as #/inbox are kept: some sites use them for separate pages.
const pageOf = url => url?.replace(/#(?![/!]).*$/, "");
const inject = id => chrome.scripting.executeScript({target: {tabId: id}, files: ["content.js"]})
  .catch(e => console.info("Scroll controls unavailable:", e.message));

async function status(id, message = "") {
  await Promise.all([
    chrome.action.setBadgeText({tabId: id, text: message ? "!" : ""}),
    chrome.action.setTitle({tabId: id, title: message || title})
  ]).catch(() => {});
}

const opening = new Set();
async function openOnSide(tab) {
  if (!tab || opening.has(tab.id)) return;
  const id = tab.id;
  opening.add(id);
  try {
    await status(id);
    if (await findPair(id)) return;
    const current = await chrome.tabs.get(id);
    if (current.splitViewId !== chrome.tabs.SPLIT_VIEW_ID_NONE)
      return status(id, "Separate the existing split before duplicating this page.");
    const copy = await chrome.tabs.duplicate(id);
    try {
      await chrome.tabs.createSplit([id, copy.id]);
    } catch (error) {
      await chrome.tabs.remove(copy.id).catch(() => {});
      throw error;
    }
    const list = await pairs;
    list.push({main: id, side: copy.id, mode: "off", revision: 0, original: pageOf(current.url)});
    await save(list);
    await chrome.tabs.update(id, {active: true});
    await Promise.all([inject(id), inject(copy.id)]);
  } catch (error) {
    await status(id, error.message);
  } finally {
    opening.delete(id);
  }
}

async function endPair(p) {
  const list = await pairs;
  const index = list.indexOf(p);
  if (index < 0) return;
  list.splice(index, 1);
  await Promise.all([save(list), both(p, {type: "end"}), status(p.main), status(p.side)]);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({
    id: MENU_ID, title,
    contexts: ["page", "frame", "selection", "link", "image", "video", "audio", "editable"],
    documentUrlPatterns: ["http://*/*", "https://*/*", "file:///*"]
  }));
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_ID) openOnSide(tab);
});
chrome.action.onClicked.addListener(openOnSide);
chrome.tabs.onRemoved.addListener(async id => {
  const p = await findPair(id);
  if (p) await endPair(p);
});
chrome.tabs.onUpdated.addListener(async (id, change) => {
  if (change.splitViewId === chrome.tabs.SPLIT_VIEW_ID_NONE) await status(id);
  const p = await findPair(id);
  if (!p) return;
  if (change.splitViewId === chrome.tabs.SPLIT_VIEW_ID_NONE) await endPair(p);
  else if (change.status === "complete") await inject(id);
});

async function handle(id, msg) {
  const p = await findPair(id);
  if (!p) return;
  const other = id === p.main ? p.side : p.main;
  if (msg.type === "scroll") {
    if (p.mode !== "off" && msg.revision === p.revision) await send(other, msg);
  } else if (msg.type === "hello" || msg.type === "toggle" || msg.type === "ratio") {
    if (msg.type === "toggle") p.mode = p.mode === "off" ? "linked" : "off";
    if (msg.type === "ratio") p.mode = p.mode === "ratio" ? "off" : "ratio";
    // Both pages need a fresh anchor when either document is replaced.
    p.revision++;
    await Promise.all([save(await pairs), state(p)]);
    if (msg.type === "ratio" && p.mode === "ratio") await send(id, {type: "align"});
  } else if (msg.type === "corner") {
    p.corners = {...p.corners, [id]: msg.corner};
    await save(await pairs);
  } else if (msg.type === "close") {
    const side = await chrome.tabs.get(p.side);
    const url = pageOf(side.pendingUrl || side.url);
    if (!url || url !== p.original) {
      if (!url) return status(id, "Close this tab manually.");
      if (p.confirmUrl !== url || Date.now() > p.confirmUntil) {
        p.confirmUrl = url;
        p.confirmUntil = Date.now() + 4000;
        await save(await pairs);
        await both(p, {type: "confirm"});
        await status(id, "Page changed. Repeat within 4 seconds to close.");
        setTimeout(() => status(id), 4000);
        return;
      }
    }
    await chrome.tabs.remove(p.side);
  }
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.tab) handle(sender.tab.id, msg).catch(e => status(sender.tab.id, e.message));
});
chrome.commands.onCommand.addListener((command, tab) => {
  if (tab && ["toggle", "close"].includes(command))
    handle(tab.id, {type: command}).catch(e => status(tab.id, e.message));
});
