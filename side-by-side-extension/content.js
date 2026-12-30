(() => {
  if (window.__duplicateOnSide) return;
  window.__duplicateOnSide = true;
  let mode = "off", revision, scroller, anchor, applied, frame, timer;
  const post = msg => chrome.runtime.sendMessage(msg).catch(() => {});
  const position = () => ({x: scroller.scrollLeft, y: scroller.scrollTop});
  const range = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);

  function findScroller() {
    const root = document.scrollingElement || document.documentElement;
    if (root.scrollHeight > root.clientHeight + 1) return root;
    let best = root, area = 0;
    for (const el of document.querySelectorAll("body *")) {
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      const size = el.clientWidth * el.clientHeight;
      if (size > area && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        best = el;
        area = size;
      }
    }
    return best;
  }

  function refresh() {
    if (scroller?.isConnected && range()) return;
    const next = findScroller();
    if (next !== scroller) {
      scroller = next;
      anchor = position();
      applied = null;
    }
  }
  function publish() {
    frame = null;
    if (mode === "off") return;
    refresh();
    const {x, y} = position();
    const echo = applied && x === applied.x && y === applied.y;
    applied = null;
    if (!echo) post({type: "scroll", revision, dx: x - anchor.x, dy: y - anchor.y,
      ratio: y / (range() || 1)});
  }
  function onScroll(event) {
    if (mode === "off" || frame != null) return;
    refresh();
    if (event.target === scroller || (event.target === document && scroller === document.scrollingElement))
      frame = requestAnimationFrame(publish);
  }
  function apply(msg) {
    if (mode === "off" || msg.revision !== revision) return;
    refresh();
    const before = position();
    scroller.scrollTo({
      left: mode === "ratio" ? before.x : anchor.x + msg.dx,
      top: mode === "ratio" ? range() * msg.ratio : anchor.y + msg.dy,
      behavior: "instant"
    });
    const after = position();
    if (before.x !== after.x || before.y !== after.y) applied = after;
  }

  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;right:16px;bottom:48px;z-index:2147483647";
  const shadow = host.attachShadow({mode: "open"});
  shadow.innerHTML = `
    <style>
      section {color-scheme:light dark;display:flex;align-items:center;padding:4px;
        background:light-dark(#fff,#21252b);color:light-dark(#243245,#edf3fa);
        border:1px solid #8796a744;border-radius:22px;box-shadow:0 3px 16px #091d4026;
        opacity:.6;transition:opacity .2s;font:500 13px system-ui}
      section:is(:hover,:has(:focus-visible),.confirm){opacity:1}
      section:not(:hover,:has(:focus-visible),.confirm) :is(span,#ratio,#close,i){display:none}
      button,i {all:unset;display:flex;align-items:center;justify-content:center;
        min-width:32px;height:32px;border-radius:18px;cursor:pointer}
      section:not(.left),section:not(.left) #link{flex-direction:row-reverse}
      section:not(.left) span{padding:0 0 0 10px}
      button:hover{background:#8295ab30}
      button:focus-visible{outline:2px solid #519dff}
      button[aria-pressed=true]{background:#155cca;color:white}
      span {padding-right:10px;white-space:nowrap}
      i {min-width:20px;cursor:grab;touch-action:none;user-select:none}
      svg {width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;
        stroke-linecap:round;stroke-linejoin:round;margin:0 7px}
      #close:hover,.confirm #close{background:#b92838;color:white}
      .confirm #close{padding:0 9px}
      @media print {section{display:none}}
      @media(prefers-reduced-motion:reduce){section{transition:none}}
    </style>
    <section role="group" aria-label="Side copy controls">
      <button id="link" aria-label="Linked scrolling" title="Toggle linked scrolling">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19"/>
          <path id="slash" d="M3 3L21 21"/>
        </svg><span></span>
      </button>
      <button id="ratio" title="Match vertical scroll percentage" aria-label="Proportional scrolling">%</button>
      <button id="close" title="Close the side copy" aria-label="Close the side copy">✕</button>
      <i title="Drag to a corner" aria-hidden="true">⠿</i>
    </section>`;
  const get = selector => shadow.querySelector(selector);
  const bar = get("section"), link = get("#link"), ratio = get("#ratio"), close = get("#close");
  link.onclick = () => post({type: "toggle"});
  ratio.onclick = () => post({type: "ratio"});
  close.onclick = () => post({type: "close"});
  const grip = get("i");
  grip.onpointerdown = e => grip.setPointerCapture(e.pointerId);
  grip.onpointerup = e => {
    if (!grip.hasPointerCapture(e.pointerId)) return;
    const corner = {left: e.clientX < innerWidth / 2, top: e.clientY < innerHeight / 2};
    moveTo(corner);
    post({type: "corner", corner});
  };
  function moveTo({left, top}) {
    bar.classList.toggle("left", left);
    Object.assign(host.style, {left: left ? "16px" : "auto", right: left ? "auto" : "16px",
      top: top ? "16px" : "auto", bottom: top ? "auto" : "48px"});
  }

  function setState(msg) {
    cancelAnimationFrame(frame);
    frame = applied = scroller = null;
    mode = msg.mode;
    revision = msg.revision;
    if (msg.corner) moveTo(msg.corner);
    if (mode !== "off") refresh();
    get("span").textContent = {off:"Separate", linked:"Linked", ratio:"Proportional"}[mode];
    get("#slash").style.display = mode === "off" ? "" : "none";
    link.style.background = mode === "ratio" ? "#155cca" : "";
    link.style.color = mode === "ratio" ? "white" : "";
    link.setAttribute("aria-pressed", mode === "linked");
    ratio.setAttribute("aria-pressed", mode === "ratio");
    link.title = mode === "off" ? "Link scrolling from here" : "Scroll separately";
  }
  function onMessage(msg) {
    if (msg.type === "scroll") apply(msg);
    if (msg.type === "state") setState(msg);
    if (msg.type === "align") publish();
    if (msg.type === "confirm") {
      close.setAttribute("aria-label", "Page changed. Close anyway?");
      clearTimeout(timer);
      bar.classList.add("confirm");
      close.textContent = "Close anyway?";
      timer = setTimeout(() => {
        bar.classList.remove("confirm");
        close.setAttribute("aria-label", "Close the side copy");
        close.textContent = "✕";
      }, 4000);
    }
    if (msg.type === "end") {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      document.removeEventListener("scroll", onScroll, true);
      chrome.runtime.onMessage.removeListener(onMessage);
      host.remove();
      window.__duplicateOnSide = false;
    }
  }
  setState({mode: "off"});
  document.documentElement.append(host);
  document.addEventListener("scroll", onScroll, {capture: true, passive: true});
  chrome.runtime.onMessage.addListener(onMessage);
  post({type: "hello"});
})();
