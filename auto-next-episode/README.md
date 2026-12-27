<!-- README.md - Auto Next Episode - v1.1.0 -->
# Auto Next Episode (v1.1.0)

A Firefox extension for Android and desktop. When a video ends, it shows a short countdown and then opens the next video or episode. It has no dependencies, no background script and collects no data.

| File | Purpose |
| --- | --- |
| `manifest.json` | Manifest V2, with Android support |
| `content.js` | Detects the end of a video, finds the next item, runs the countdown |
| `content.css` | Countdown overlay |
| `popup.html`, `popup.js` | Settings |

## Use

Play a video. When it ends, wait for the countdown or tap **Play Now** or **Cancel**. There is nothing to set up.

To change settings, open the popup. On Android: menu > **Extensions** > **Auto Next Episode**. A countdown of 0 opens the next item at once.

**Work on every site automatically** is on by default. To avoid acting on adverts and ordinary pages, it only works in the tab on screen, ignores videos under a minute, and needs a clear sign of a next episode or video.

**Add Current Site** lifts those limits for one site, so plain "Next" links, short videos and background tabs work too. Use it if a site is missed. Turn automatic mode off to use only the sites you list.

**Site patterns:** `example.com` covers the domain and its subdomains, `*.example.com` covers subdomains only, and `*` works anywhere, as in `example.*`. Add the site in the address bar, not the site hosting the embedded player.

**Selectors:** if the next item isn't found, add a CSS selector for it. Your selectors are tried first, on every site where the extension is active. Examples:

- `.player-controls .next`: a next button
- `.playlist .active + li a`: the item after the current one

## Test on Android over USB

You need a computer with [Node.js](https://nodejs.org) and [adb](https://developer.android.com/tools/adb).

1. On the phone, open **Settings > About phone** and tap **Build number** seven times. Then turn on **USB debugging** in **Developer options**.
2. In Firefox on the phone, open **Settings** and turn on **Remote debugging via USB**.
3. Connect the phone by USB and accept the debugging prompt.
4. On the computer, in this folder:

   ```sh
   npm install --global web-ext
   adb devices                      # note your device ID
   web-ext lint
   web-ext run -t firefox-android --adb-device <device-id> --firefox-apk org.mozilla.firefox
   ```

   Use `org.mozilla.firefox_beta` for Beta or `org.mozilla.fenix` for Nightly.

The extension reloads when you save a file and is removed when `web-ext` stops. For logs, open `about:debugging` in desktop Firefox and connect to the phone.

## Install permanently on Android

Firefox only installs signed extensions from a file. Signing as *unlisted* keeps yours out of the public store.

1. In `manifest.json`, change `gecko.id` to an ID of your own, such as `auto-next-episode@your-name.example`. IDs are unique across all of Mozilla Add-ons (AMO), so the default may already be taken. Keep the same ID for later versions.
2. Create an account on [addons.mozilla.org](https://addons.mozilla.org/developers/) and generate [API keys](https://addons.mozilla.org/developers/addon/api/key/).
3. In this folder, run:

   ```sh
   web-ext sign --channel unlisted --api-key <JWT issuer> --api-secret <JWT secret>
   ```

   The signed `.xpi` is saved in `web-ext-artifacts/`. You can instead run `web-ext build`, upload the `.zip` on AMO, choose **On your own**, and download the signed file.
4. Copy the signed `.xpi` to the phone.
5. In Firefox on the phone, open **Settings > About Firefox** and tap the Firefox logo 5 times, until it says the debug menu is enabled.
6. Go back to **Settings**, tap **Install extension from file** and choose the `.xpi`.

If step 6 isn't offered, update Firefox or use Firefox Nightly. To release an update, raise `version` and sign again, because AMO accepts each version number once.

## Install on desktop

- **Temporary:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `manifest.json`. It is removed when Firefox closes.
- **Permanent:** open the signed `.xpi` in Firefox.

## Troubleshooting

- **No countdown:** tap **Add Current Site** and try again. If the console says "no next item was found", add a selector.
- **The next video opens but doesn't start:** Firefox blocks autoplay with sound. Allow it under **Settings > Site settings > Autoplay** on Android, or in the address bar's site permissions on desktop.
- **It leaves fullscreen when a video ends:** this is deliberate, because the countdown would otherwise be hidden behind the player.

**Limits:** the next item must be in the top-level page, not inside the player's iframe. Players that hide their `<video>` in a shadow DOM are not detected. Text matching is English only, so use a selector on other sites. Extensions can't run on some Mozilla pages, such as addons.mozilla.org.
