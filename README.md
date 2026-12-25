# Open WebUI Phase 5A — Home Assistant OS app

Custom Open WebUI `v0.14.3` image with Phase 5A features:

- Composer Search / Deep Research effort control and depth selector
- Project/Space instructions, sources and project-scoped connectors
- Persistent Source Rail
- Mid-run steering for standard chat tool loops

## Install on Home Assistant OS

1. In Home Assistant: **Settings → Apps → App store → ⋮ → Repositories**.
2. Add `https://github.com/emdee52/ha-openwebui-addon`.
3. Install **Open WebUI (Phase 5A)** (amd64).
4. Set the `webui_secret_key` option to the old container's `WEBUI_SECRET_KEY` before first start if migrating sessions. Leave empty to generate a new key under `/data`.
5. Start the app. It listens on host port `3001` (IPv4 and IPv6) and persists data in the app's `/data` directory.

The app builds a tiny local wrapper (`open-webui/Dockerfile`, `ha-proxy.py`, `addon-run.sh`) on top of the published image `ghcr.io/emdee52/open-webui-phase5a:0.14.3.6`, built by GitHub Actions from upstream `v0.14.3` + the Phase 5A patch (see `image/` and `.github/workflows/build-image.yml`). The wrapper listens on both `0.0.0.0:3001` and `[::]:3001` and forwards TCP to Open WebUI on `127.0.0.1:8080`, so both `http://192.168.0.130:3001` and `http://homeassistant.local:3001` work. Home Assistant's `webui` schema only allows `[HOST]`/`[PORT]` templates, so direct links use the same hostname as the HA page; the dual-stack proxy makes that hostname work. Ingress is also enabled (`ingress: true`, port `8099`, panel `Open WebUI`): the Supervisor-only listener on `172.30.32.1:8099` redirects to `http://<current-HA-hostname>:3001/` because Open WebUI's built frontend uses absolute `/_app` and `/api` paths that don't work under an ingress subpath. On first start, if `/data/webui.db` is absent and `/share/openwebui-migration.tar` exists, the entrypoint extracts that archive into `/data`.

## Updating

Bump `version` in `open-webui/config.yaml`, update the matching image tag in `.github/workflows/build-image.yml` and `open-webui/Dockerfile` (`FROM ghcr.io/emdee52/open-webui-phase5a:<tag>`), push to `main`, then use **Settings → Apps → Open WebUI (Phase 5A) → Update** (or `ha apps update 35ce22b1_open_webui_phase5a`). The workflow builds from upstream `v0.14.3` + `patches/owui-phase5a.patch` + `patches/new-files/`. If you only need to retag an already-published image without rebuilding, run the `Retag published image` workflow.

## Reddit Browser Reader app

The repository also provides **Reddit Browser Reader** (`reddit-browser/`, slug `35ce22b1_reddit_browser`). It runs headless Chromium via Playwright in host-network mode, listening only on `127.0.0.1:3011` with the bearer token from the `reddit_browser_token` option. Build it with the `Build and publish Reddit browser reader image` workflow (`ghcr.io/emdee52/ha-reddit-browser:1.1.0`). In Open WebUI, the `search_web` tool valves must point at `http://127.0.0.1:3011` (same token) and use `REDDIT_BROWSER_TIMEOUT_SECONDS=90`. Plain Reddit HTTP requests are blocked (`403 Blocked`), so the browser reader is required for Reddit threads.

Version 1.1.0 reads threaded comments (not a flat top-25 list): scrolls to lazy-load comments, expands visible `faceplate-partial.more-comments-partial` reply controls up to a 30-click/28s budget, rebuilds the parent/child tree from `shreddit-comment` attributes (`thingid`, `parentid`, `depth`, `score`, `author`), and renders rooted chains (`1`, `1.1`, `1.1.1`, ...) with omitted/unexpanded markers. Defaults: 10 top-level threads, up to 20 comments per root, max depth 5, 80 loaded comments, 18,000 chars (post capped at 4,000); very large threads truncate deepest/lowest-score branches with explicit markers.

## Troubleshooting HA Supervisor "no host internet connection"

Home Assistant OS NetworkManager checks `http://checkonline.home-assistant.io/online.txt` (HTTP port 80). If your network blocks outbound port 80, HA reports `host_internet: false` and Supervisor blocks app install/update/rebuild even though `supervisor_internet: true`. Fix outbound port 80 on the router, or temporarily set NetworkManager's D-Bus `ConnectivityCheckEnabled` property to `false` for the install and restore it to `true` afterwards. Do not leave connectivity checks disabled.

## Data paths

- `/data/webui.db` — SQLite database (models, prompts, tools, filter, notes, chats, provider config)
- `/data/uploads/`, `/data/vector_db/`, `/data/tools/` — copied with the DB
- `/data/cache/` — regenerated at runtime; excluded from backups with `backup_exclude`

Keep Open WebUI branding and license files untouched per upstream `BRANDING.md` / `LICENSE`.
