# Duplicate on the Side

Open a copy of the current page beside it in Chrome 155 or later.

## Install or update

Open chrome://extensions and enable Developer mode. Choose Load unpacked
and select the folder containing manifest.json. If you already loaded this
folder, click Reload on the extension card. Refresh previously paired pages
and start a new split.

## Controls

Right-click a page and choose **Duplicate this page on the side**, or click
the extension icon. Separate any existing split first.

Hover over the chain icon or focus it with Tab to expand the controls.
Drag the dotted handle and release in another corner to move the controls
on that page. The corner is remembered until the split is closed.

- **Separate** is the default. Move each page independently.
- **Linked** keeps the current offset. Line up the two passages first,
  then click the chain. Click again to scroll separately.
- **Proportional** matches vertical scroll percentages. Click **%** on
  the page whose position you want to keep. Click again to disconnect.
- **×** closes the copy from either pane. If it now shows a different page, repeat
  within four seconds to confirm. Jumping to a figure or section does not count. To keep both tabs, separate the split
  using Chrome's own menu.

## Keyboard shortcuts

| Action | Suggested shortcut |
| --- | --- |
| Duplicate | Alt+Shift+Y |
| Toggle linked scrolling | Alt+Shift+S |
| Close copy | Alt+Shift+Q |

Check chrome://extensions/shortcuts to customize keys or resolve conflicts.
An exclamation mark on the toolbar icon means you can hover for details.

## Limits and privacy

Chrome's built-in PDF viewer supports side-by-side viewing only. For local
files, enable Allow access to file URLs in the extension details. If the
copy's URL is unavailable, close it manually. Pages with multiple scrollable
panels may synchronize a different panel than you expect.

The extension injects controls into paired tabs only. It keeps tab IDs,
scroll mode, control positions and URLs used for close confirmation in browser session storage.
It sends no data over the network.
