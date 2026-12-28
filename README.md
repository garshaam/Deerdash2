# Deerdash2

Low-poly 3D always-online persistent city deer shooter. Milestone 1 ships the reusable geo-to-map pipeline, **Mequon Madness**, combat, deer, guest accounts, and multiplayer. Milestone 2 adds real DEM terrain, full OSM building exteriors, landcover, textures, and ambient critters.

This repo follows the deerdash hosting format.

## Requirements

- Node.js 24 or newer
- npm

## Local run (PowerShell)

```powershell
npm ci
npm run build
$env:HOST='127.0.0.1'
$env:PORT='9003'
$env:DATA_DIR="$env:TEMP\deerdash2-data"
node --run start
```

Then open `http://127.0.0.1:9003`. Health check: `http://127.0.0.1:9003/health`.

## Local run (macOS / Linux)

```bash
npm ci
npm run build
HOST=127.0.0.1 PORT=9003 DATA_DIR="$(mktemp -d)" node --run start
```

## Development

Vite uses port **5190** (`strictPort`) and preview port **4190**.

```powershell
npm ci
npm run dev
```

The production server binds to `HOST` (default `127.0.0.1`) and `PORT` (default `9003`). Browser WebSockets use the page host:

```js
const socket = new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host);
```

Runtime saves go in `DATA_DIR`, or `os.tmpdir()/deerdash2-data` if unset. Nothing is written inside the repo at runtime. Persistence uses Node 24 `node:sqlite`.

## Map generator

Committed Mequon Madness chunks live in `maps/mequon-madness/` so the game runs with no Overpass calls at runtime.

Regenerate from a city config (fetches OpenStreetMap via Overpass):

```powershell
npm run generate-map -- --config maps/configs/mequon-madness.json --out maps/mequon-madness --fetch
```

Or convert a local OSM JSON cache (`roads.json`, `buildings.json`, `water.json`, `pois.json`, optional `lake.json`):

```powershell
npm run generate-map -- --config maps/configs/mequon-madness.json --out maps/mequon-madness --osm-dir path\to\osm-cache
```

City configs set the bounding box, `scale` (`1.5` means 1 real meter = 1.5 world units horizontally and vertically), fake landmark/business names, enterable rules, spawn points, and hotspot rules. Real business names are never written to minimap labels. Default spawn is **Cowy Mooey**.

Bake real elevation, landcover, Lake Michigan fill, and heightgrids onto the committed map:

```powershell
npm run bake-terrain
```

Every OSM building footprint is a solid exterior. Only curated POIs such as Cowy Mooey stay enterable.

## Google sign-in (optional)

Guest accounts work with no extra setup. To enable Google sign-in and mid-session guest upgrade, set only the client ID:

```powershell
$env:GOOGLE_CLIENT_ID='your-client-id'
```

In Google Cloud, add the game origin under **Authorized JavaScript origins** (for example `http://127.0.0.1:9003` locally, or `https://<your-host>` in production). No `GOOGLE_CLIENT_SECRET` and no redirect URI are required. The browser uses Google Identity Services to obtain an ID token; the server verifies that token and links the account. If `GOOGLE_CLIENT_ID` is missing, the Google button explains that it activates once the client ID is configured.

## Controls

- WASD move, Shift sprint, Space jump
- Mouse look / fire, R reload, 1-5 hotbar
- Left-click a chest or ground loot to open or pick it up; that click does not fire
- Enter opens chat, Esc cancels chat or toggles Settings
- V toggles first-person / third-person
- K collapses or expands Skills, T collapses or expands Teams
- M opens the full Mequon map

Enterable buildings have open doorways and stay seamless (no loading screen). Roofs stay solid indoors. In third person, the camera pulls in so it does not clip through ceilings or walls.

Aim assist never locks onto another player unless that player has hit you.

## Tests

```powershell
npm test
```

## Deerdash deployment notes

- `package.json` and `package-lock.json` live in the repo root
- `engines.node` is `>=24`
- Host runs `npm ci`, then `npm run build`, then `npm start` / `node --run start`
- Do not use `prestart` or `poststart`
- `GET /health` returns `ok` with HTTP 200
- Saves belong in `DATA_DIR`
- Clean `SIGTERM` / `SIGINT` shutdown flushes SQLite and closes sockets
- Stay under the host memory limits by streaming nearby map chunks and disposing unloaded Three.js resources

Later milestones for vehicles, base building, and character animation are intentionally not in this build; shared map, inventory, and server tick hooks are in place for those systems.
