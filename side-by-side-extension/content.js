// Injected only into the two paired tabs: the small control bar and scroll syncing.
(() => {
  if (window.__duplicateOnSide) return;
  window.__duplicateOnSide = true;

  let sync = false;
  let scroller = null;
  let anchor = { x: 0, y: 0 }; // where this page was when "together" was turned on
  let applied = null; // position we set ourselves, so it isn't echoed back
  let queued = false;

  const post = (msg) => chrome.runtime.sendMessage(msg).catch(() => {});

  // Usually the document, but some sites scroll a large inner panel instead.
  function findScroller() {
    const root = document.scrollingElement || document.documentElement;
    if (root.scrollHeight > root.clientHeight + 1) return root;
    let best = root;
    let bestArea = 0;
    for (const el of document.querySelectorAll("body *")) {
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        best = el;
        bestArea = area;
      }
    }
    return best;
  }
  const position = () => ({ x: scroller.scrollLeft, y: scroller.scrollTop });
  const near = (a, b) => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;

  function onScroll(e) {
    if (!sync || queued) return;
    if (e.target !== document && e.target !== scroller) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!sync) return;
      const now = position();
      const echo = applied && near(now, applied);
      applied = null;
      if (!echo) post({ type: "scroll", dx: now.x - anchor.x, dy: now.y - anchor.y });
    });
  }

  function applyScroll({ dx, dy }) {
    if (!sync) return;
    const before = position();
    scroller.scrollTo({ left: anchor.x + dx, top: anchor.y + dy, behavior: "instant" });
    const after = position();
    if (!near(before, after)) applied = after;
  }

  // Sits above the small tab label Chrome shows in the corner of a split view.
  const host = document.createElement("div");
  host.style.cssText =
    "all:initial;position:fixed;right:16px;bottom:48px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      div { display:flex; gap:2px; padding:3px; border-radius:8px; background:#202124;
            box-shadow:0 1px 6px #0006; opacity:.55; transition:opacity .15s }
      div:hover, div:focus-within { opacity:1 }
      button { all:unset; box-sizing:border-box; padding:5px 10px; border-radius:6px;
               font:13px system-ui,sans-serif; color:#fff; cursor:pointer }
      button:hover { background:#3c4043 }
      button:focus-visible { outline:2px solid #8ab4f8 }
      #sync[aria-pressed=true] { background:#1a73e8 }
      @media print { div { display:none } }
    </style>
    <div>
      <button id="sync" aria-pressed="false"></button>
      <button id="close" title="Close the side copy" aria-label="Close the side copy">✕</button>
    </div>`;
  const button = shadow.getElementById("sync");
  button.onclick = () => post({ type: "toggle" });
  shadow.getElementById("close").onclick = () => post({ type: "close" });

  function setState(on) {
    sync = on;
    applied = null;
    scroller = findScroller();
    anchor = position();
    button.textContent = on ? "Scrolling together" : "Scrolling separately";
    button.title = on ? "Click to scroll separately" : "Click to scroll together from here";
    button.setAttribute("aria-pressed", on);
  }

  function onMessage(msg) {
    if (msg.type === "scroll") applyScroll(msg);
    else if (msg.type === "state") setState(msg.sync);
    else if (msg.type === "end") {
      document.removeEventListener("scroll", onScroll, true);
      chrome.runtime.onMessage.removeListener(onMessage);
      host.remove();
      window.__duplicateOnSide = false;
    }
  }

  setState(false);
  document.documentElement.append(host);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  chrome.runtime.onMessage.addListener(onMessage);
  post({ type: "hello" });
})();
