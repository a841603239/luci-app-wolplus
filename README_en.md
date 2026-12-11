# luci-app-wolplus (Wake on LAN +)

<br>English | [简体中文](README.md)

A lightweight **Wake on LAN** LuCI application for OpenWrt — manage LAN hosts in LuCI and optionally expose a dedicated password-protected HTTP port to wake devices without logging into OpenWrt.

## Credits & License

Adapted from **[@sundaqiang](https://github.com/sundaqiang/openwrt-packages/tree/master/luci-app-wolplus)**'s `luci-app-wolplus`, modernized for **OpenWrt 24.10 / 25.12** (JS frontend + `ucode`/`rpcd` backend) and extended with a standalone wake portal. Licensed under **Apache-2.0**.

## Features

- **Clean Two-Tab LuCI UI** — Native top tabs separating **Host Clients** and **Standalone Web Access**.
- **Host Management** — Add/edit/remove hosts, drag-and-drop sorting, LAN MAC address autocomplete, interface selection, one-click Wake-on-LAN, and **manual on-demand online status check** (zero background polling).
- **Standalone Wake Portal (No OpenWrt Login Required)**:
  - Runs as an isolated `procd`-managed `uhttpd` instance without modifying `/etc/config/uhttpd`.
  - Strictly **view + wake + manual status check only** (editing hosts and settings stays restricted to LuCI).
  - Mobile-friendly, dark-mode-aware, zero-external-CDN static UI with EN/ZH toggle.
- **Security Hardening**:
  - Independent access password stored in `/etc/config/wolplus` (`0600` permissions) as a salted SHA-512-crypt (`$6$`) hash via `openssl`, verified with constant-time comparison (never stored or echoed in plaintext).
  - 256-bit random `HttpOnly; SameSite=Strict` session cookies + per-session CSRF token, configurable session timeout (`1m / 5m / 15m / 30m / 1h / 6h`, default `5m`), and one-click session revocation.
  - Per-IP brute-force rate limiting (5 consecutive failures within 10 minutes triggers a 10-minute lockout).
  - Disabled by default; refuses to start without a configured password; defaults to LAN-only binding (`lan` or `all` selectable).
- **OpenWrt 25.12 `.apk` & 24.10 `.ipk` Support** — Architecture-independent (`LUCI_PKGARCH:=all`) with automated GitHub Actions builds.

## Installation

### Option 1: GitHub Actions Auto-Build (Recommended)

Push to GitHub or trigger **Actions → Build OpenWrt Packages (.apk / .ipk)** ([build.yml](.github/workflows/build.yml)) to build architecture-independent packages for both OpenWrt 25.12 (`.apk`) and OpenWrt 24.10 (`.ipk`), including Chinese translations.

Install on your router:

```bash
# OpenWrt 25.12 (apk)
apk add --allow-untrusted /tmp/luci-app-wolplus-*.apk /tmp/luci-i18n-wolplus-zh-cn-*.apk

# OpenWrt 24.10 (opkg)
opkg install /tmp/luci-app-wolplus_*.ipk /tmp/luci-i18n-wolplus-zh-cn_*.ipk
```

### Option 2: Build Locally with OpenWrt SDK / Buildroot

```bash
cd package
git clone https://github.com/sakura-builder1/luci-app-wolplus.git
cd ..
./scripts/feeds update -a && ./scripts/feeds install luci-base
make package/luci-app-wolplus/compile V=s
```

Runtime dependencies: `luci-base`, `etherwake`, `rpcd`, `ucode`, `ucode-mod-fs`, `ucode-mod-uci`, `uhttpd`, `openssl-util`.

## Usage

1. Open **Services → Wake on LAN +** in LuCI (if the menu does not appear immediately, refresh the browser or run `/etc/init.d/rpcd restart`).
2. Add your target devices under the **Host Clients** tab and click **Save & Apply**.
3. Switch to the **Standalone Web Access** tab, set an access password (6+ characters), check **Enable Standalone Port**, choose port (default `8099`), listen scope (default LAN only), and session timeout (default `5 minutes`), then click **Save & Apply**.
4. Open the displayed LAN URL (e.g., `http://192.168.1.1:8099`) directly from any browser or phone to sign in and wake devices.
   - > For remote access over the internet, place a reverse proxy with HTTPS (e.g., Nginx / Caddy / Cloudflare Tunnel) in front of the standalone port or connect via VPN (WireGuard / Tailscale).

## Compatibility

| OpenWrt Version | Package Format | Status |
|---|---|---|
| 25.12 | `.apk` | Supported (CI auto-build) |
| 24.10 | `.ipk` | Supported & tested |
| 23.05 | `.ipk` | Legacy Lua/CBI required |
