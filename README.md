<div align="center">

<img src="extension/icons/128.png" width="88" alt="">

# Arc-ify Chrome

**Make Chrome look and work like Arc.**<br>
Colorful spaces you swipe between, your favorite sites on top, and everything else below the line.

**[Download](https://github.com/Tanmay-Johri/Arc-ify-Chrome/releases/latest/download/Arc-ify-Chrome.zip)** &nbsp;·&nbsp; [How to install](#install) &nbsp;·&nbsp; [Set it up](#set-it-up) &nbsp;·&nbsp; [What it can do](#everything-you-can-do) &nbsp;·&nbsp; [Your data](#your-data)

</div>

![Every tab in its place: Chrome in dark mode with the sidebar on the left. Favorites on top, the space's sites below them, and other tabs under a line](docs/images/sidebar.webp)

It is built on Chrome's own tab groups and bookmarks, so nothing is locked inside the extension.

## Install

You need Chrome 141 or newer. Your version is at the top of `chrome://settings/help`.

1. **Download** [Arc-ify-Chrome.zip](https://github.com/Tanmay-Johri/Arc-ify-Chrome/releases/latest/download/Arc-ify-Chrome.zip) and unzip it.
2. **Move the `Arc-ify Chrome` folder somewhere it can stay**, such as Documents. Chrome runs the extension from that folder, so it stops working if you delete or move it.
3. Open `chrome://extensions` in Chrome and turn on **Developer mode** (top right).
4. Click **Load unpacked** (top left) and choose the `Arc-ify Chrome` folder.
5. Press **⇧⌘S** (**Ctrl+Shift+S** on Windows and Linux) to show the sidebar.
6. Spend a minute on [Set it up](#set-it-up). It makes a big difference.

In Chrome's list, the extension is called **Spaces Sidebar**.

![Chrome's extensions page, with Developer mode marked as step 3 and Load unpacked as step 4](docs/images/install.webp)

If you used GitHub's green **Code > Download ZIP** button instead, choose the `extension` folder inside the unzipped one.

### Update

Download the new zip, replace the contents of your folder with the new files, and click the reload arrow on **Spaces Sidebar** in `chrome://extensions`. Keep the folder in the same place, or Chrome treats it as a new extension and your spaces lose their looks.

## Set it up

This is the layout the sidebar was made for.

![The recommended layout, with six numbered parts: Chrome's tabs as thin icons, the small gray dots, the back, forward and reload buttons, the address bar, the sidebar's button in the toolbar, and the sidebar on the left](docs/images/setup.webp)

### 1. Make Chrome's own tabs small, and put the sidebar on the left

Everything is on one page. Open `chrome://settings/appearance`:

![Chrome's appearance settings, with Tab position marked 1, Auto-expand tabs on hover marked 2 and Chrome panels marked 3](docs/images/settings.webp)

| | Set | To | Why |
|---|---|---|---|
| **1** | **Tab position** | **Vertical** | An extension cannot hide Chrome's tabs. On the side, they can shrink to a thin strip of icons. |
| **2** | **Auto-expand tabs on hover** | **Off** | Otherwise Chrome's tabs open over the sidebar each time your pointer passes them. |
| **3** | **Side panel position**, **Chrome panels** | **Left** | The sidebar then sits beside your tabs, and the hover sidebar slides out from the left as well. |

If you see a row for **Gemini** or **Google Search** there, set it to **Right**, so each side has one job.

Then **collapse the tabs**: click the small arrow at the top of the tab strip until only icons are left. You do not need their names there, because the sidebar shows them.

### 2. Keep the sidebar's button in the toolbar

Once the sidebar is hidden, there is nothing in it to click. The button in Chrome's toolbar brings it back, so keep it in sight. In `chrome://extensions`, click **Details** on **Spaces Sidebar** and turn on **Pin to toolbar** (1). The button (2) then stays beside the address bar.

![The Pin to toolbar switch, marked 1, and the sidebar's button in Chrome's toolbar, marked 2](docs/images/pin.webp)

One click hides the sidebar, and the next brings it back. **⇧⌘S** does the same. Right-click the button for the settings.

![A click on the toolbar button hides the sidebar, and another brings it back](docs/images/toggle.webp)

### 3. Good to know

- **New tabs work as always.** ⌘T opens Google's new tab page, and the tab belongs to the space you are in.
- **Back, forward, reload and the address bar stay at the top of the window.** The sidebar does not repeat them.
- **Ignore the small gray dots in Chrome's tab strip.** Each is an empty page that waits in a space, so that closing your last tab never closes the space or the window. If you close one, another takes its place the next time you switch tabs.
- **The colored blocks in the tab strip are your spaces.** Each space is one of Chrome's tab groups.

## Spaces

Swipe sideways with two fingers on the sidebar to move between spaces. It follows your fingers and decides only when you lift them. Then it snaps into place. One swipe moves one space, however fast it is. Between two empty spaces, the empty page changes color along with the sidebar.

![Swiping through four spaces. The sidebar and the empty page take on the look of each one](docs/images/swipe.webp)

![A space for everything: four spaces side by side, each with its own sites, colors and texture](docs/images/spaces.webp)

From top to bottom, a space has:

1. **Favorites**: icons that are the same in every space. They are saved links, so they stay when their tab is closed. A dot marks the open ones.
2. **Pinned sites**: links that belong to this space. Faded means closed. One click opens the site, or goes to it if it is already open.
3. **Nested tabs**: a link you open in a new tab from a pinned site sits under that site. The number beside the site tucks them away.
4. **Below the line**: everything else you open, newest first. **Clear** closes only these.

**Unspaced**, the plain black one on the far left, holds every tab that is not in a space.

A space with no tabs shows a blank page in its own colors. One such page always waits in the space on screen, so that closing your last tab never closes the space or the window. It uses about 1 MB, and Chrome's own tab strip shows it as a small gray dot.

## Hidden, but at hand

Hide the sidebar, then touch the edge of the window where it lives. A narrower one slides out over the page and goes when the pointer leaves. Drag its inner edge to change its width.

![The pointer touches the left edge of the page, and a narrow sidebar slides out over it, then leaves again](docs/images/hover.webp)

To turn this off, right-click the extension's icon, or use the **⋯** menu of a space.

## Make it yours

Hover a space's name and click **⋯**, then **Edit name and look**. Choose up to three colors, light or dark, one of 42 icons, and a texture: film grain, paper, linen, leather, cement, brick, gravel, grass, wood, marble, metal, clouds, smoke, or your own picture.

![Make it yours: the editor for a space, beside the same sidebar in leather, clouds, grass, smoke, marble and metal](docs/images/look.webp)

## Everything you can do

| Do this | To |
|---|---|
| Swipe sideways with two fingers | Go to the next or previous space |
| Click the space's name | See all spaces |
| Click **+** at the bottom | Make a space |
| Hover a space's name, click **+** | Save a website to this space, or to every space, without opening it |
| Hover a space's name, click **⋯** | Change its name and look, add a folder, move or delete it |
| Right-click a tab | Pin it, add it to favorites, or move it |
| Drag a tab above the line, or onto the icons | Pin it, or make it a favorite |
| Drag a tab onto a pinned site | Nest it there |
| ⌘-click a pinned site | Open one more tab of it, nested |
| Click the pinned site you are on, after it wandered to another site | Go back to the saved page |
| Hover the line, click **Clear** | Close the tabs below it |
| ⌘Z in the sidebar | Undo, including closed tabs |
| Arrow keys, then Enter, Delete or ⇧F10 | Move through the list, then open, close, or see the menu |
| ⌃⇧→ and ⌃⇧← (Alt+Shift+arrows on Windows and Linux) | Next and previous space |

Change the shortcuts at `chrome://extensions/shortcuts`.

## Your data

Nothing leaves your browser. There is no account, no server and no tracking.

- **When you install it, Chrome warns that it can "read and change all your data on all websites".** The hover sidebar needs this, because it has to appear on top of any page. The script that does it, [`extension/edge.js`](extension/edge.js), watches the pointer near the edge and notices when something goes full screen. It does not read what is on the page.
- **Favorites and pinned sites are bookmarks**, in `Other bookmarks > Sidebar Spaces`. The pins of Unspaced are your bookmarks bar.
- **Spaces are tab groups** with the same name.
- If you sync bookmarks, your spaces and their sites reach your other computers that have the extension. Colors and textures stay on each computer.
- A site you saved but have never opened shows its icon, fetched from that site.
- Removing the extension leaves your tabs, groups and bookmarks as they are.

## What Chrome does not allow

- The docked sidebar cannot be narrower than 360 pixels. The hover one goes down to 200.
- An extension cannot hide Chrome's own tab strip. That is why [Set it up](#set-it-up) shrinks it to icons.
- The hover sidebar cannot appear on Chrome's own pages (settings, Google's new tab page, the Web Store) or on the few sites that forbid frames.
- Chrome shows one side panel at a time, so opening another one can close the sidebar.
- When a video goes full screen, the docked sidebar makes room for it and comes back afterwards. If you leave with Esc, Chrome does not let an extension open it again until you click something. Until then the page shows a stand-in, which looks and works the same but covers the edge of the page.

It was made and tested on a Mac. It should also work on Windows and Linux, but has not been tried there.

## For developers

There is nothing to build: `extension` is the whole extension, in plain JavaScript. After a change, click the reload arrow in `chrome://extensions`.

```bash
node --test tests/unit.test.mjs   # quick checks
node tests/run.mjs                # drives Chrome in the background, with a temporary profile
node tools/screenshots.mjs shots  # takes the pictures on this page (Mac only)
node tools/textures.mjs           # draws the textures
```

These need Node 20.11 or newer. Away from a Mac, say where Chrome is: `BROWSER=/path/to/chrome node tests/run.mjs`.

The pictures are captures of a real Chrome window with this extension in it. Only the backgrounds, labels, blue marks and pointer are added. The web page and its tabs are made up. Names and icons of other sites belong to their owners and are there as an example.

## License

[MIT](LICENSE): use it, change it and share it, even commercially, as long as you keep the license and copyright notice.

---

Not made by or connected to Google or The Browser Company, who make Chrome and Arc.
