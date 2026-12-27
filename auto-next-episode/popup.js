/*
 * popup.js - Auto Next Episode - v1.1.0
 * Reads and writes the settings in browser.storage.local. Content scripts
 * watch that storage, so changes reach open pages straight away.
 */
"use strict";

// Keep in sync with DEFAULTS in content.js.
const DEFAULTS = { enabled: true, allSites: true, domains: [], selectors: [], delay: 5 };

const $ = (id) => document.getElementById(id);
let settings = { ...DEFAULTS };
let currentHost = null; // Hostname of the active tab, or null on browser pages.

/* ------------------------------- Domains -------------------------------- */

// Keep in sync with matchesPattern() in content.js.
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

// Turns user input, including a pasted address, into a hostname pattern.
// Returns null if it isn't one.
function normalizeDomain(input) {
  const text = input.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  const hostPart = text.split(/[/?#]/)[0];
  // URL() converts international names to the form pages report. It may reject
  // "*", so wildcards are swapped for a placeholder while it runs.
  const placeholder = "wildcard0";
  let hostname;
  try {
    hostname = new URL(`http://${hostPart.replace(/\*+/g, placeholder)}`).hostname;
  } catch {
    return null;
  }
  const pattern = hostname.replaceAll(placeholder, "*").replace(/\.$/, "");
  const wildcards = (value) => (value.match(/\*+/g) || []).length;
  const isValid =
    /^[a-z0-9._*-]+$/.test(pattern) &&
    /[a-z0-9]/.test(pattern) && // A bare "*" would switch on every site.
    wildcards(pattern) === wildcards(hostPart);
  return isValid ? pattern : null;
}

// "www." is dropped so that the whole site is covered.
const siteName = (hostname) => hostname.replace(/^www\.(?=.+\.)/, "");

async function readCurrentHost() {
  let tabs = await browser.tabs.query({ active: true, currentWindow: true });
  // Firefox for Android may count the popup as its own window.
  if (!tabs.some(isWebPage)) tabs = await browser.tabs.query({ active: true });
  const tab = tabs.find(isWebPage);
  return tab ? new URL(tab.url).hostname : null;
}

const isWebPage = (tab) => /^https?:/.test(tab.url || "");

/* ------------------------------- Storage -------------------------------- */

async function save(changes, message = "") {
  try {
    await browser.storage.local.set(changes);
    Object.assign(settings, changes);
    showMessage(message);
    return true;
  } catch (error) {
    showMessage(`Could not save: ${error.message}`, true);
    return false;
  } finally {
    render();
  }
}

async function addItem(key, value) {
  if (settings[key].includes(value)) {
    showMessage(`${value} is already in the list.`, true);
    return false;
  }
  return save({ [key]: [...settings[key], value] }, `Added ${value}`);
}

function removeItem(key, value) {
  return save({ [key]: settings[key].filter((item) => item !== value) }, `Removed ${value}`);
}

/* ------------------------------ Rendering ------------------------------- */

function showMessage(text, isError = false) {
  $("message").textContent = text;
  $("message").classList.toggle("error", isError);
}

function render() {
  $("enabled").checked = settings.enabled;
  $("all-sites").checked = settings.allSites;
  $("delay").value = settings.delay;
  renderDelay(settings.delay);
  renderCurrentSite();
  renderList("domains", "No sites yet.");
  renderList("selectors", "None. Automatic detection is used.");
}

function renderDelay(seconds) {
  $("delay-value").textContent = Number(seconds) === 0 ? "Off, plays at once" : `${seconds}s`;
}

function renderCurrentSite() {
  const button = $("add-current");
  const isAdded =
    currentHost !== null && settings.domains.some((p) => matchesPattern(currentHost, p));
  button.disabled = currentHost === null || isAdded;
  if (currentHost === null) button.textContent = "Open a website to add it";
  else if (isAdded) button.textContent = "Current site is on your list";
  else button.textContent = "Add Current Site";
}

function renderList(key, emptyText) {
  const items = settings[key].map((value) => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    const button = document.createElement("button");
    label.textContent = value;
    button.type = "button";
    button.textContent = "Remove";
    button.setAttribute("aria-label", `Remove ${value}`);
    button.addEventListener("click", () => removeItem(key, value));
    item.append(label, button);
    return item;
  });
  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty";
    empty.textContent = emptyText;
    items.push(empty);
  }
  $(key).replaceChildren(...items);
}

/* -------------------------------- Events -------------------------------- */

function isValidSelector(selector) {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

function bindEvents() {
  $("enabled").addEventListener("change", (event) => save({ enabled: event.target.checked }));

  $("all-sites").addEventListener("change", (event) => save({ allSites: event.target.checked }));

  // "input" updates the label while dragging; "change" saves on release.
  $("delay").addEventListener("input", (event) => renderDelay(event.target.value));
  $("delay").addEventListener("change", (event) => save({ delay: Number(event.target.value) }));

  $("add-current").addEventListener("click", () => addItem("domains", siteName(currentHost)));

  $("domain-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const domain = normalizeDomain($("domain-input").value);
    if (!domain) showMessage("Enter a domain such as example.com.", true);
    else if (await addItem("domains", domain)) $("domain-input").value = "";
  });

  $("selector-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const selector = $("selector-input").value.trim();
    if (!selector || !isValidSelector(selector)) showMessage("That is not a valid CSS selector.", true);
    else if (await addItem("selectors", selector)) $("selector-input").value = "";
  });
}

async function init() {
  settings = await browser.storage.local.get(DEFAULTS);
  currentHost = await readCurrentHost();
  render();
  bindEvents();
}

init().catch((error) => showMessage(`Could not load settings: ${error.message}`, true));
