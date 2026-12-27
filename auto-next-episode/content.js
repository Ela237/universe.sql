/*
 * content.js - Auto Next Episode - v1.1.0
 *
 * Runs in every frame of every page, in two roles:
 *
 *   1. FRAME LISTENER (all frames): notices when an HTML5 <video> ends and
 *      reports it to the top-level page, even from a cross-origin iframe.
 *   2. PAGE CONTROLLER (top frame only): finds the next item, shows the
 *      countdown and opens it. It acts on sites in the user's list and, in
 *      automatic mode, more cautiously on whichever tab is on screen.
 */
"use strict";

(() => {
  const CHANNEL = "auto-next-episode/v1";
  const IS_TOP = window === window.top;

  // Keep in sync with DEFAULTS in popup.js.
  const DEFAULTS = { enabled: true, allSites: true, domains: [], selectors: [], delay: 5 };
  let settings = { ...DEFAULTS };

  /* ------------------------------ Settings ------------------------------ */

  async function loadSettings() {
    settings = await browser.storage.local.get(DEFAULTS);
  }

  // Popup changes apply immediately, without reloading the page.
  browser.storage.onChanged.addListener(async (_changes, area) => {
    if (area !== "local") return;
    await loadSettings();
    if (IS_TOP && !isActiveSite()) cancelCountdown();
  });

  /* ---------------------------- Domain gating --------------------------- */

  // "example.com"   matches example.com and all of its subdomains.
  // "*.example.com" matches subdomains only; "*" may appear anywhere.
  // Keep in sync with matchesPattern() in popup.js.
  function matchesPattern(hostname, pattern) {
    const host = hostname.toLowerCase().replace(/\.$/, "");
    if (!pattern.includes("*")) {
      return host === pattern || host.endsWith("." + pattern);
    }
    const source = pattern
      .split(/\*+/)
      .map((part) => part.replace(/[.\\+?^${}()|[\]]/g, "\\$&"))
      .join(".*");
    return new RegExp(`^${source}$`).test(host);
  }

  const isAllowedHost = (hostname) =>
    settings.domains.some((pattern) => matchesPattern(hostname, pattern));

  const isListedSite = () => isAllowedHost(location.hostname);
  const isActiveSite = () => settings.enabled && (settings.allSites || isListedSite());

  // On sites the user hasn't listed, act only in the tab on screen and ignore
  // short videos, which are usually adverts or previews.
  const MIN_AUTO_SECONDS = 60;
  const passesAutoChecks = (isShort) => !isShort && document.visibilityState === "visible";

  /* ---------------------- Frame listener (all frames) ------------------- */

  const finishedVideos = new WeakSet();

  function onVideoEnded(event) {
    if (!(event.target instanceof HTMLVideoElement)) return;
    finishedVideos.add(event.target);
    // Live or unknown lengths (Infinity, NaN) don't count as short.
    report("ended", event.target.duration < MIN_AUTO_SECONDS);
  }

  // If playback starts during a countdown, the site moved on by itself, an ad
  // gave way to the real video, or the user hit replay. Looping and muted
  // videos (backgrounds, previews) don't count, unless it is the finished one.
  function onVideoPlaying(event) {
    const video = event.target;
    if (!(video instanceof HTMLVideoElement) || video.loop) return;
    if (video.muted && !finishedVideos.has(video)) return;
    report("playing");
  }

  // An iframe can't see which site embeds it, so it reports to the top page,
  // and the top page decides whether to act. Nothing is sent while the
  // extension has nothing to act on. The message says only what happened and
  // whether the video was short.
  function report(type, isShort = false) {
    if (IS_TOP) {
      handleVideoEvent(type, isShort);
    } else if (settings.enabled && (settings.allSites || settings.domains.length > 0)) {
      window.top.postMessage({ channel: CHANNEL, type, isShort }, "*");
    }
  }

  // Media events don't bubble but they can be captured, so one listener on the
  // document also covers <video> elements added later.
  document.addEventListener("ended", onVideoEnded, true);
  document.addEventListener("playing", onVideoPlaying, true);

  loadSettings().catch((error) => console.error("[Auto Next Episode]", error));

  if (!IS_TOP) return; // Everything below belongs to the top-level page.

  /* ----------------------- Cross-frame messaging ------------------------ */

  window.addEventListener("message", (event) => {
    const { data, source } = event;
    if (!data || data.channel !== CHANNEL) return;
    // Accept messages only from frames embedded in this page. A page could
    // still fake one, but all it gains is moving on to its own next item.
    if (!source || source === window || source.top !== window) return;
    handleVideoEvent(data.type, data.isShort === true);
  });

  let lastAdvance = -Infinity;

  function handleVideoEvent(type, isShort) {
    if (type === "playing") {
      cancelCountdown();
      return;
    }
    if (type !== "ended" || !isActiveSite() || countdown) return;
    if (!isListedSite() && !passesAutoChecks(isShort)) return;
    // Ignore duplicate events right after advancing, so nothing is skipped.
    if (performance.now() - lastAdvance < 1500) return;

    const next = findNext();
    if (!next) {
      console.info("[Auto Next Episode] Video ended, but no next item was found.");
      return;
    }
    if (settings.delay > 0) startCountdown(next, settings.delay);
    else advance(next);
  }

  /* ---------------------------- DOM matching ---------------------------- */

  const CLICKABLE = "a[href], button, [role='button'], [role='link'], [onclick]";

  // Also used for ordinary page-to-page links, so only trusted on listed sites.
  const GENERIC_SELECTORS = ["a[rel~='next']", "link[rel~='next'][href]"];

  const EPISODE_SELECTORS = [
    "[data-testid*='next-episode' i], [data-testid*='next-video' i]",
    "[id*='next-ep' i], [id*='next_ep' i], [id*='nextep' i]",
    "[class*='next-ep' i], [class*='next_ep' i], [class*='nextep' i]",
    "[class*='next-video' i], [class*='next_video' i], [class*='nextvideo' i]",
  ];

  const EPISODE_LISTS =
    "[class*='episode' i], [id*='episode' i], [class*='playlist' i], [id*='playlist' i]";
  const CURRENT_ITEM =
    "[aria-current]:not([aria-current='false']), [aria-selected='true'], " +
    ".active, .current, .playing, .selected";

  const NEXT_PHRASE =
    /^\W*(?:play |watch |go to )?(?:the )?next (?:episode|ep|video|part|chapter|lesson|lecture)\b/i;
  const NEXT_WORD = /^\W*next\W*$/i;

  // Strategies run from most to least specific; the first match wins. Sites
  // that aren't listed need a clear sign of a next episode or video, so that a
  // clip in a news article doesn't lead to the next article.
  function findNext() {
    const listed = isListedSite();
    return (
      findByCustomSelectors() ||
      findByBuiltInSelectors(listed) ||
      findByText(listed) ||
      findInEpisodeList() ||
      findByEpisodeNumber()
    );
  }

  // 1. The user's own selectors. These are trusted, so links to other sites and
  //    links in a collapsed menu are accepted too.
  function findByCustomSelectors() {
    for (const selector of settings.selectors) {
      let matches;
      try {
        matches = document.querySelectorAll(selector);
      } catch {
        continue; // Invalid selector: skip it rather than break the others.
      }
      for (const match of matches) {
        const element = toClickable(match) || match;
        if (isUsable(element, { trusted: true })) return element;
      }
    }
    return null;
  }

  // 2. Common markup, such as rel="next" or class="next-episode".
  function findByBuiltInSelectors(listed) {
    const selectors = listed ? [...GENERIC_SELECTORS, ...EPISODE_SELECTORS] : EPISODE_SELECTORS;
    for (const selector of selectors) {
      for (const match of document.querySelectorAll(selector)) {
        const element = match.matches("link") ? match : toClickable(match);
        if (element && isUsable(element)) return element;
      }
    }
    return null;
  }

  // 3. Visible or accessible text. A bare "Next" counts only on listed sites
  //    and real links, because a "Next" button is often an image carousel control.
  function findByText(listed) {
    const candidates = [...document.querySelectorAll(CLICKABLE)].filter(
      (element) => !element.closest("#" + OVERLAY_ID)
    );
    const hasText = (element, regex) =>
      labelsOf(element).some((label) => label.length <= 80 && regex.test(label));
    return (
      candidates.find((el) => hasText(el, NEXT_PHRASE) && isUsable(el)) ||
      (listed &&
        candidates.find((el) => el.matches("a[href]") && hasText(el, NEXT_WORD) && isUsable(el))) ||
      null
    );
  }

  // 4. The item after the current one in an episode list or playlist.
  function findInEpisodeList() {
    for (const list of document.querySelectorAll(EPISODE_LISTS)) {
      const current =
        [...list.querySelectorAll("a[href]")].find((a) => isCurrentPage(a.href)) ||
        list.querySelector(CURRENT_ITEM);
      // Climb from the current item until it has a sibling of the same kind.
      for (let item = current; item && item !== list; item = item.parentElement) {
        const after = siblingItem(item, "nextElementSibling");
        const before = siblingItem(item, "previousElementSibling");
        if (!after && !before) continue;
        const target = isNewestFirst(before, item, after) ? before : after;
        const element = target && toClickable(target);
        if (element && isUsable(element)) return element;
        break; // Last episode in this list.
      }
    }
    return null;
  }

  function siblingItem(item, direction) {
    const sibling = item[direction];
    return sibling && sibling.tagName === item.tagName ? sibling : null;
  }

  // Some sites list the newest episode first, so "next" is the item above.
  function isNewestFirst(before, item, after) {
    const number = episodeNumber(item);
    if (number === null) return false;
    return (
      (after !== null && episodeNumber(after) === number - 1) ||
      (before !== null && episodeNumber(before) === number + 1)
    );
  }

  function episodeNumber(element) {
    const text = element.textContent;
    const match = /\b(?:episode|ep|e)[\s.:#-]*(\d+)/i.exec(text) || /(\d+)/.exec(text);
    return match ? Number(match[1]) : null;
  }

  // 5. A link that is already on the page and whose address is this one with
  //    the episode number raised by one. Addresses are never guessed blindly.
  function findByEpisodeNumber() {
    const url = stripHash(location.href);
    const matches = [...url.matchAll(/(?<![a-z])(?:episode|ep|e|part|video)[-_=/]?(\d+)/gi)];
    const last = matches.at(-1);
    if (!last) return null;

    const end = last.index + last[0].length;
    const next = String(Number(last[1]) + 1).padStart(last[1].length, "0");
    const nextUrl = url.slice(0, end - last[1].length) + next + url.slice(end);
    return (
      [...document.querySelectorAll("a[href]")].find(
        (a) => stripHash(a.href) === nextUrl && isUsable(a)
      ) || null
    );
  }

  /* ----------------------------- DOM helpers ---------------------------- */

  const stripHash = (url) => url.split("#")[0];
  const isCurrentPage = (url) => stripHash(url) === stripHash(location.href);

  // Matches are often wrappers (<li class="next-ep"><a>) or icons inside a link.
  function toClickable(element) {
    if (element.matches(CLICKABLE)) return element;
    return element.querySelector(CLICKABLE) || element.closest(CLICKABLE);
  }

  function labelsOf(element) {
    return [element.getAttribute("aria-label"), element.title, element.textContent]
      .map((text) => (text || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
  }

  function isUsable(element, { trusted = false } = {}) {
    if (element.disabled || element.closest("[aria-disabled='true'], .disabled, [inert]")) {
      return false;
    }
    const isLink = element.matches("a[href], link[href]");
    if (isLink && !isUsableLink(element, trusted)) return false;
    if (element.matches("link") || (trusted && isLink)) return true;
    return element.checkVisibility();
  }

  function isUsableLink(link, trusted) {
    const href = link.getAttribute("href").trim();
    // "#" and "javascript:" links are buttons driven by the site's own script.
    if (href.startsWith("#") || /^javascript:/i.test(href)) return !link.matches("link");

    let url;
    try {
      url = new URL(link.href);
    } catch {
      return false;
    }
    if (!/^https?:$/.test(url.protocol)) return false;
    if (url.href === location.href) return false; // Would replay this episode.
    // Automatic matches stay on this site or another listed one, so an
    // advert labelled "Next episode" is not followed.
    return trusted || url.hostname === location.hostname || isAllowedHost(url.hostname);
  }

  /* ----------------------------- Navigation ----------------------------- */

  function advance(element) {
    lastAdvance = performance.now();
    // The page may have re-rendered during the countdown.
    const target = element.isConnected ? element : findNext();
    if (!target) return;

    const opensNewTab = target.matches("a[href]") && target.target === "_blank";
    if (target.matches("link") || opensNewTab) {
      location.assign(target.href); // Not clickable, or a click would be popup-blocked.
    } else {
      // Clicking lets single-page sites switch videos without a full reload,
      // which also helps the next video get past autoplay blocking.
      target.click();
    }
  }

  /* ---------------------------- Countdown UI ---------------------------- */

  const OVERLAY_ID = "auto-next-episode-overlay";
  let countdown = null; // { overlay, timer } while a countdown is showing.

  function startCountdown(next, seconds) {
    // The overlay would be hidden behind a fullscreen player.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});

    const { overlay, status, cancelButton, playButton } = buildOverlay(next, seconds);
    const deadline = performance.now() + seconds * 1000;

    const finish = () => {
      cancelCountdown();
      advance(next);
    };
    // Compare with a deadline, because browsers slow timers in background tabs.
    const tick = () => {
      const remaining = Math.ceil((deadline - performance.now()) / 1000);
      if (remaining <= 0) finish();
      else status.textContent = `Playing next in ${remaining}s…`;
    };

    cancelButton.addEventListener("click", cancelCountdown);
    playButton.addEventListener("click", finish);
    document.documentElement.append(overlay);
    countdown = { overlay, timer: setInterval(tick, 200) };
    tick();
  }

  function cancelCountdown() {
    if (!countdown) return;
    clearInterval(countdown.timer);
    countdown.overlay.remove();
    countdown = null;
  }

  function buildOverlay(next, seconds) {
    const create = (tag, className, text = "") => {
      const element = document.createElement(tag);
      element.className = className;
      element.textContent = text; // textContent: page text is never parsed as HTML.
      return element;
    };

    const overlay = create("div", "ane-card");
    overlay.id = OVERLAY_ID;
    overlay.setAttribute("role", "region");
    overlay.setAttribute("aria-label", "Auto Next Episode");
    overlay.style.setProperty("--ane-duration", `${seconds}s`);
    // Keep taps on the overlay from reaching the page's own click handlers.
    overlay.addEventListener("click", (event) => event.stopPropagation());

    const status = create("div", "ane-status");
    const title = create("div", "ane-title", (labelsOf(next).at(-1) || "Next video").slice(0, 100));
    const track = create("div", "ane-track");
    track.append(create("div", "ane-bar"));

    const actions = create("div", "ane-actions");
    const cancelButton = create("button", "ane-button", "Cancel");
    const playButton = create("button", "ane-button ane-primary", "Play Now");
    cancelButton.type = playButton.type = "button";
    actions.append(cancelButton, playButton);

    overlay.append(status, title, track, actions);
    return { overlay, status, cancelButton, playButton };
  }

  // Don't leave a countdown running in the back/forward cache.
  window.addEventListener("pagehide", cancelCountdown);
})();
