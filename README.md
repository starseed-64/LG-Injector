<p align="center">
  <img src="docs/logo-banner.svg" alt="LG Injector" width="420">
</p>

<br>

<p align="center">
  <strong>Wallpaper Manager, non-destructive Gallery-injector, Home Theme installer and Custom-App Installer<br>for rooted LG webOS TVs.</strong>
</p>

<br>
<br>

<p align="center">
  <img src="docs/screenshot.png" alt="LG Injector web UI" width="900">
</p>

<br>
<br>

LG Injector converts your photos to 4K (`3840x2160`) baseline sRGB JPEGs and mounts them over LG's built-in Gallery (`igallery`) themes using read-only-safe bind mounts on `/media/developer/lginjector`. LG's stock wallpapers stay untouched, and you can restore stock at any time.

It can also build and install your own webOS apps on the same TV.

<br>

---

<br>

## Requirements

- **Node.js 18+** on macOS or Windows 10/11
- A rooted LG webOS TV with Homebrew Channel (`webosbrew`) and SSH (or Telnet for one-click SSH key authorization)

<br>

## Quick Start

### macOS

Double-click **`Start LG Injector.command`** (or run `npm start` in Terminal).

If macOS blocks the first double-click, right-click `Start LG Injector.command` → **Open** once.

### Windows

Double-click **`Start LG Injector.bat`** (or run `npm start` in PowerShell / Command Prompt).

### What happens on first run

Both launchers install `node_modules` automatically, start the local server at **http://127.0.0.1:4747**, and open your browser.

Pass `--no-open` (or set `LGINJECTOR_NO_OPEN=1`) to run headless without opening a browser tab.

<br>

---

<br>

## Managing Wallpapers

1. Drop images (`.jpg`, `.jpeg`, `.png`, `.webp`, `.tif`, `.tiff`) into the `Wallpapers/` folder or upload them through the web UI. Files added to the folder show up in the UI within a few seconds.

2. Reorder, enable or disable, and pick a fit mode for each wallpaper:

   - **`cover`**: fills the full 16:9 screen (center crop)
   - **`contain`**: keeps the whole image visible with black bars if needed

3. Click **Inject to TV**. LG Injector then:

   - converts each enabled image into `.cache/tv/` as a verified `3840x2160` baseline JPEG (your originals are never modified),
   - uploads them to `/media/developer/lginjector/wallpapers/`,
   - hardlinks them across every slot in your selected themes (`spring`, `artgallery`, `artphotos`), including the six Art Gallery paintings that live inside the Gallery app itself,
   - installs `/var/lib/webosbrew/init.d/30-lginjector`, and
   - mounts everything immediately.

With two or more wallpapers enabled they alternate from slot to slot, so the Gallery slideshow flips between them.

### Showing them on the TV

Open the **GALLERY** app on the TV and pick **Art Gallery**, **Art Photos** or **Colorful Spring**. Other themes (such as the video themes or the downloadable seasonal themes) still show LG's own content.

<br>

---

<br>

## Installing Your Own Apps

Click **Apps** in the top bar.

1. Put your app in the local `Apps/` folder, either as:

   - a **folder** containing an `appinfo.json` (`id`, `version`, `type`, `title`, `main`, `icon`) plus your files, or
   - a ready-made **`.ipk`** (you can also upload one from the Apps panel).

2. Click **Install**. For folders, LG Injector builds the `.ipk` itself (no `ares-package` needed), uploads it over SSH to `/media/developer/temp/`, and installs it with webOS's `appInstallService`. Installed apps appear on the TV home screen and survive reboots.

3. The panel also lists developer-installed apps on the TV, with **Launch** and **Remove** buttons.

A working example lives in `Apps/hello-lg-injector/`. App ids must be lowercase (`com.yourname.app`) and versions look like `1.0.0`.

Apps are installed under `/media/developer/apps`. Nothing in the system partitions is changed.

<br>

---

<br>

## Home Themes

<p align="center">
  <a href="https://github.com/starseed-64/LG-Themes"><img src="https://raw.githubusercontent.com/starseed-64/LG-Themes/main/docs/logo-banner.svg" alt="LG Themes" width="300"></a>
</p>

LG Injector can restyle the TV's Home bar with themes from [**LG Themes**](https://github.com/starseed-64/LG-Themes): new colours, or completely new layouts such as a Netflix-style side rail or a floating glass dock.

1. Download `LG-Themes-vX.Y.Z.zip` from the [LG Themes releases](https://github.com/starseed-64/LG-Themes/releases/latest).
2. Click **Themes** in the top bar, then **Import theme pack (.zip)**.
3. Click **Apply to TV** on a theme. The Home bar restarts once (about 15 to 30 seconds) and LG Injector shows a screenshot taken from the TV.
4. **Restore stock Home** brings LG's original Home bar back.

How it works:

- LG Injector copies the launcher's QML from `/usr/palm/applications/com.webos.app.home/qml`, applies the theme's patches to the copy and bind-mounts it over the original. Stock files are never changed.
- Every patch must match your TV's files exactly. If a firmware update moved LG's code, the theme is refused instead of half-applied.
- webOS restores the Home bar from a saved snapshot (CRIU), so LG Injector discards that snapshot and cold-starts Home once. webOS then saves a new snapshot that already contains the theme.
- If the Home bar does not render after applying, LG Injector restores the stock launcher automatically.
- `/var/lib/webosbrew/init.d/31-lginjector-theme` re-mounts the theme after a reboot. It switches itself off after a firmware update.

You can also unzip theme packs into the local `Themes/` folder yourself.

<br>

---

<br>

## TV Authentication

- **SSH key (recommended):** LG Injector auto-detects keys in `~/.ssh/` (`lginjector_ed25519`, `id_ed25519`, `id_rsa`).

  If your TV has Telnet enabled (port 23) in Homebrew Channel, click **Authorize This Computer via Telnet** in the **TV Connection** panel. It creates or finds an ed25519 key, installs the public key into `/home/root/.ssh/authorized_keys`, and verifies SSH access automatically. Telnet can be switched off again afterwards.

- **SSH password:** select password mode and enter the password for the current session. Passwords are kept in memory only and are never written to `config.json`.

<br>

---

<br>

## Restoring Stock Wallpapers

Click **Restore Stock** in the UI. LG Injector disables `/media/developer/lginjector/enabled` and unmounts every overlay it created. Your local `Wallpapers/` folder and the TV's stock files remain untouched.

<br>

---

<br>

## Safety & Boot Persistence

- Stock files on the TV are never overwritten. Everything is done with bind mounts that disappear when unmounted.

- `/var/lib/webosbrew/init.d/30-lginjector` runs in a background subshell and exits `0` immediately during boot, so it never delays webOS startup or triggers Homebrew Channel failsafe mode.

- Each target is checked against `/proc/mounts` before binding, so repeated runs never stack duplicate mounts.

- Long remote commands are streamed over stdin because the TV's Dropbear SSH server rejects commands over roughly 9 KB.

<br>

---

<br>

## Running Tests

```bash
npm test
```

Tests run locally against fixtures (including `test/fixtures/Wallpaper1.jpg`) and never connect to a TV.
