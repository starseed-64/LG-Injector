<p align="center">
  <img src="docs/logo-banner.svg" alt="LG Injector" width="420">
</p>

<br>

<p align="center">
  <strong>Non-Destructive Injector for UI Themes, Custom-Apps and Screensavers for rooted LG webOS TVs.</strong>
</p>

<br>

<p align="center">
  <img src="docs/screenshot.png" alt="LG Injector web UI" width="900">
</p>

<br>

---

<br>

## Features

| | |
| --- | --- |
| 🖼️ **Wallpapers** | Put your own photos into the TV's Gallery app. They are converted to 4K automatically. |
| 🎨 **Home bar themes** | Restyle the Home bar with themes from [**LG Themes**](https://github.com/starseed-64/LG-Themes), with a live preview before you apply. |
| 🧹 **Clean-up options** | Hide app names (icons are centred), hide the preview row above the bar, and hide the recent apps slot. Works with every theme and the stock look. |
| 🔁 **Custom app icons** | Don't like an app's icon (for example SmartTube)? Upload your own and it replaces the icon on the Home bar. |
| 📦 **Your own apps** | Install your own webOS apps or `.ipk` files, then launch or remove them. |
| ↩️ **Always reversible** | Nothing on the TV's system partition is changed. One click brings back the stock wallpapers, Home bar or icons. |

<br>

## Home bar themes

<p align="center">
  <img src="https://raw.githubusercontent.com/starseed-64/LG-Themes/main/screenshots/glass-dock-hideAppNames+hideSubmenu+hideRecent.jpg" alt="Glass Dock theme" width="900">
</p>

| Glass Dock | Side Rail |
| --- | --- |
| <img src="https://raw.githubusercontent.com/starseed-64/LG-Themes/main/screenshots/glass-dock-hideAppNames+hideSubmenu+hideRecent.jpg" width="430"> | <img src="https://raw.githubusercontent.com/starseed-64/LG-Themes/main/screenshots/side-rail-hideAppNames+hideSubmenu+hideRecent.jpg" width="430"> |
| **Neon City** | **OLED Noir** |
| <img src="https://raw.githubusercontent.com/starseed-64/LG-Themes/main/screenshots/neon-city-hideAppNames+hideSubmenu+hideRecent.jpg" width="430"> | <img src="https://raw.githubusercontent.com/starseed-64/LG-Themes/main/screenshots/oled-noir-hideAppNames+hideSubmenu+hideRecent.jpg" width="430"> |

<sub>Real screenshots from an LG OLED55C97LA (webOS 4.5) with app names, preview row and recent apps slot hidden. The themes are free: get them from <a href="https://github.com/starseed-64/LG-Themes/releases/latest">LG Themes releases</a>.</sub>

<br>

---

<br>

## Requirements

- **Node.js 18+** on macOS or Windows 10/11
- A **rooted LG webOS TV** with Homebrew Channel and SSH enabled

<br>

## Quick Start

1. **Download** this repository (green **Code** button → **Download ZIP**) and unzip it.
2. **Start it.**
   - macOS: double-click **`Start LG Injector.command`** (first time: right-click → **Open**).
   - Windows: double-click **`Start LG Injector.bat`**.

   Your browser opens **http://127.0.0.1:4747**.
3. **Connect your TV.** In **TV Connection**, enter the TV's IP address and click **Save & Test Connection**. If the TV has Telnet enabled in Homebrew Channel, click **Authorize This Computer via Telnet** once to set up an SSH key.

<br>

## Wallpapers, step by step

1. Drop photos into the `Wallpapers/` folder or upload them in the web app.
2. Turn the ones you want on, drag to reorder, and pick **cover** (fill the screen) or **contain** (show the whole photo).
3. Click **Inject to TV**.
4. On the TV, open **Gallery** and pick **Art Gallery**, **Art Photos** or **Colorful Spring**.

**Restore Stock Paintings** brings LG's own wallpapers back.

<br>

## Themes, step by step

1. Click **Themes** in the top bar.
2. Click **Download themes** (it opens the [LG Themes releases](https://github.com/starseed-64/LG-Themes/releases/latest)) and download a **Theme Pack** (all themes) or a single theme `.zip`. Do not unzip it.
3. Click **Import theme pack (.zip)** and pick the file.
4. Pick a theme and set the options:
   - **Hide app names**: icons only, centred in the bar.
   - **Hide the preview row**: removes the second menu above the app bar.
   - **Hide the recent apps slot**: removes the recently opened app on the far left.

   The **Preview** shows how it will look on the TV.
5. Click **Apply to TV**. The Home bar restarts once (15 to 30 seconds).

**Restore stock Home** brings LG's original Home bar back. The options also work without a theme: pick **LG Stock**.

<br>

## Custom app icons, step by step

1. Click **Apps** in the top bar and scroll to **App icons**.
2. Find the app (for example SmartTube) and click **Change icon**.
3. Pick a square PNG or JPG (it is resized for you). The Home bar refreshes with your icon.

**Reset** puts the original icon back.

<br>

## Your own apps

1. Put an app folder (with `appinfo.json`) or a `.ipk` into the `Apps/` folder, or upload a `.ipk` in the **Apps** panel.
2. Click **Install**. LG Injector packages and installs it, and it appears on the Home bar.

`Apps/hello-lg-injector/` is a working example: the **LG Injector** tile with its logo.

<br>

---

<br>

## How it stays safe

- **No system files are changed.** Wallpapers, themes and icons are laid over the originals with bind mounts that vanish when removed.
- **Themes are checked first.** Every patch must match your TV's launcher exactly, otherwise the theme is refused instead of half-applied. If the Home bar does not draw afterwards, LG Injector restores the stock launcher on its own.
- **Survives reboots, not firmware updates.** Small startup scripts in `/var/lib/webosbrew/init.d/` re-apply your setup in the background without delaying boot. After an LG firmware update, themes switch themselves off until you apply them again.
- **Your SSH password is never saved.** It stays in memory for the current session only.

<br>

## Running tests

```bash
npm test
```

Tests use local fixtures and never connect to a TV.

<br>

---

<br>

<sub>LG, webOS and all app names and logos belong to their owners. This project is not affiliated with LG Electronics.</sub>
