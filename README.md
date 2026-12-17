<p align="center">
  <img src="docs/logo.svg" alt="LG Injector logo" width="120" height="120">
</p>

<h1 align="center">LG Injector</h1>

<p align="center">
  Wallpaper manager, non-destructive Gallery injector and custom app installer for rooted LG webOS TVs.
</p>

<p align="center">
  <img src="docs/screenshot.png" alt="LG Injector web UI" width="900">
</p>

LG Injector converts your photos to 4K (`3840x2160`) baseline sRGB JPEGs and mounts them over LG's built-in Gallery (`igallery`) themes using read-only-safe bind mounts on `/media/developer/lginjector`. LG's stock squashfs wallpapers stay untouched, and you can restore stock at any time.

## Requirements

- **Node.js 18+** on macOS or Windows 10/11
- A rooted LG webOS TV with Homebrew Channel (`webosbrew`) and SSH (or Telnet for one-click SSH key authorization)

## Quick Start

### macOS
Double-click **`Start LG Injector.command`** (or run `npm start` in Terminal).

If macOS blocks the first double-click, right-click `Start LG Injector.command` -> **Open** once.

### Windows
Double-click **`Start LG Injector.bat`** (or run `npm start` in PowerShell / Command Prompt).

On first run, both launchers install `node_modules` automatically, start the local server at `http://127.0.0.1:4747`, and open your browser.

Pass `--no-open` (or set `LGINJECTOR_NO_OPEN=1`) to run headless without opening a browser tab.

## Managing Wallpapers

1. Drop images (`.jpg`, `.jpeg`, `.png`, `.webp`, `.tif`, `.tiff`) into the `Wallpapers/` folder or upload them through the web UI.
2. Reorder, toggle enabled/disabled, and pick fit mode per wallpaper:
   - **`cover`** — fills the full 16:9 screen (center crop)
   - **`contain`** — keeps the entire image visible with black bars if needed
3. Click **Inject to TV**. LG Injector normalizes each enabled image into `.cache/tv/` as a verified `3840x2160` baseline JPEG (your original files in `Wallpapers/` are never modified), uploads them to `/media/developer/lginjector/wallpapers/`, hardlinks them across every slot in your selected themes (`spring`, `artgallery`, `artphotos`), installs `/var/lib/webosbrew/init.d/30-lginjector`, and mounts them immediately.

## Installing Your Own Apps

Click **Apps** in the top bar.

1. Put your app in the local `Apps/` folder, either as
   - a **folder** containing an `appinfo.json` (`id`, `version`, `type`, `title`, `main`, `icon`) plus your files, or
   - a ready-made **`.ipk`** (you can also upload one from the Apps panel).
2. Click **Install**. For folders, LG Injector builds the `.ipk` itself (no `ares-package` needed), uploads it over SSH to `/media/developer/temp/`, and installs it with webOS's `appInstallService`. Installed apps appear on the TV home screen and survive reboots.
3. The panel also lists developer-installed apps on the TV, with **Launch** and **Remove** buttons.

A working example lives in `Apps/hello-lg-injector/`. App ids must be lowercase (`com.yourname.app`) and versions look like `1.0.0`.

Apps are installed under `/media/developer/apps`, which is protected by the TV's `devmode_enabled` state from rooting. Nothing in the system partitions is changed.

## TV Authentication

- **SSH Key (recommended):** LG Injector auto-detects keys in `~/.ssh/` (`lginjector_ed25519`, `id_ed25519`, `id_rsa`). If your TV has Telnet enabled (port 23) from Homebrew Channel, click **Authorize Key via Telnet** to create/find an ed25519 keypair, install the public key into `/home/root/.ssh/authorized_keys`, and verify SSH access automatically.
- **SSH Password:** Select password mode and enter the password for the current session. Passwords are kept in memory only and are never written to `config.json`.

## Restoring Stock Wallpapers

Click **Restore Stock** in the UI. LG Injector disables `/media/developer/lginjector/enabled` and unmounts all bind overlays under `/mnt/lg/appstore/preload/igallery/files/data/*`. Your local `Wallpapers/` folder and the TV's stock squashfs remain untouched.

## Safety & Boot Persistence

- Stock files on `/mnt/lg/appstore/preload/igallery/files/data` are never overwritten.
- `/var/lib/webosbrew/init.d/30-lginjector` runs asynchronously in a background subshell and exits `0` immediately during boot so it never delays webOS startup or triggers Homebrew Channel failsafe mode.
- Each theme is checked against `/proc/mounts` before binding so repeated runs never stack duplicate mounts.

## Running Tests

```bash
npm test
```

Tests run purely locally against fixtures and the `test/fixtures/Wallpaper1.jpg` fixture without connecting to any TV.
