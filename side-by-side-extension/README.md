# Duplicate on the Side

Chrome extension: right-click a page, choose **Duplicate this page on the side**,
and a copy opens in a second window filling the other half of the screen.

## Install

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.

## Use

- Start it from the right-click menu, the toolbar icon, or Alt+Shift+D.
- The button at the bottom right of each page switches between **Scrolling separately**
  (the default) and **Scrolling together**. Together keeps the current offset, so you can
  line up a figure with its text first and then move both.
- ✕ closes the copy and puts the original window back to its previous size.

## Limits

- PDFs open side by side, but Chrome does not let extensions control its PDF viewer,
  so they always scroll separately and show no buttons.
- For local files, enable **Allow access to file URLs** in the extension's details.

The extension can read pages because it needs that to scroll them. It only runs
in the two paired tabs, and sends nothing over the network.
