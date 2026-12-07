<p align="center">
  <img src="./logo.png" width="130" alt="Health logo">
</p>

<h1 align="center">Health</h1>

<p align="center">
  <b>One health dashboard to rule them all.</b><br>
  Bloodwork, InBody scans, smart-scale weight, sleep, exercise and Apple Health<br>
  in one self-hosted dashboard. AI OCR for PDFs and PNGs, plus a REST API.
</p>

<p align="center">
  <a href="https://github.com/spuder/health/pkgs/container/health"><img alt="Docker: ghcr.io" src="https://img.shields.io/badge/docker-ghcr.io-2f6fed?style=for-the-badge&amp;logo=docker&amp;logoColor=white&amp;labelColor=555"></a>
  <a href="#deploying-with-docker--tailscale"><img alt="Self-host: compose.yaml" src="https://img.shields.io/badge/self--host-compose.yaml-e3743b?style=for-the-badge&amp;logo=tailscale&amp;logoColor=white&amp;labelColor=555"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#deploying-with-docker--tailscale">Self-hosting</a> ·
  <a href="#auto-health-export">Apple Health sync</a> ·
  <a href="#import">Import</a> ·
  <a href="#mcp-server-agents">MCP</a> ·
  <a href="#development">Development</a> ·
  <a href="https://github.com/spuder/health/issues">Issues</a>
</p>

<p align="center">
  <a href="https://github.com/spuder/health/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/spuder/health/ci.yml?branch=main&amp;label=CI"></a>
  <a href="https://github.com/spuder/health/pkgs/container/health"><img alt="Image" src="https://ghcr-badge.egpl.dev/spuder/health/latest_tag?label=image&amp;trim=major"></a>
  <a href="https://github.com/spuder/health/pkgs/container/health"><img alt="Image size" src="https://ghcr-badge.egpl.dev/spuder/health/size"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/spuder/health"></a>
  <a href="https://github.com/spuder/health/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/spuder/health"></a>
  <a href="https://github.com/spuder/health/issues"><img alt="Issues" src="https://img.shields.io/github/issues/spuder/health"></a>
  <a href="https://github.com/spuder/health/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/spuder/health"></a>
</p>

## Features

- **Import/Export** CSV or JSON.
- **Self-host** on a Raspberry Pi or any Docker host.
- **Track protocols:** supplements and medications over time.
- **Optional OCR** scanning of bloodwork.
- **REST API** to sync with external services.
- **MCP server** so AI agents (Grok, Claude, ...) can read and update your data (weight, bloodwork, protocols, and more) over the network, using per-profile tokens.

## What it does

- **Ingests health data from anywhere.** Live sync from Apple Health via the [Health Auto Export](https://www.healthexportapp.com/) app, plus manual upload of PDFs, PNGs, and CSVs (lab panels, InBody scans, DNA reports). AI-powered OCR (via the Anthropic API) reads scanned lab reports and PDFs and extracts structured values automatically.
- **Tracks the full picture, not just weight.** Body composition (weight, skeletal muscle mass, body fat %), sleep (per-source, per-stage breakdown), exercise and heart-rate zones, blood/lab markers with reference ranges, DNA traits, life events, and supplement/medication protocols.
- **Multi-user.** Each family member gets their own isolated profile and database, switchable from the sidebar.
- **Self-hosted.** One Docker image, one data volume. Your data never leaves your own infrastructure.

## Screenshots

<table>
  <tr>
    <td><img src="./images/dashboard-body.png" width="420" alt="Body section: weight chart, BMI, muscle mass, body fat"></td>
    <td><img src="./images/dashboard-exercise-heartrate.png" width="420" alt="Exercise and resting heart rate sections"></td>
  </tr>
  <tr>
    <td><img src="./images/dashboard-labs-dna-events.png" width="420" alt="Labs, DNA, and events sections"></td>
    <td><img src="./images/dashboard-protocols-import.png" width="420" alt="Protocols and import sections"></td>
  </tr>
</table>

## Development

```bash
make dev
```

Installs client dependencies, starts the API server on port 3001 and the Vite dev server on port 5173 (with hot reload). Open `http://localhost:5173` in your browser, or use the mobile preview vscode extension

Run the tests with `npm test`.

## Deploying with Docker + Tailscale

The dashboard ships as a single Docker image and is designed to be reachable only over your [Tailscale](https://tailscale.com/) network: no public ports, no reverse proxy or TLS cert to manage. [`compose.yaml`](./compose.yaml) is already set up for **docktail**, a label-based sidecar that watches the Docker socket and auto-publishes containers onto your tailnet, so no manual `tailscale serve` config is needed:

```yaml
labels:
  - "docktail.service.enable=true"   # opt this container into docktail
  - "docktail.service.name=health"   # published as https://health.<your-tailnet>.ts.net
  - "docktail.service.port=3001"     # container port docktail proxies to
  - "docktail.service.service-port=443"  # port exposed on the tailnet (HTTPS)
```

1. **Run docktail** on the Docker host (once, outside this repo), pointed at the Docker socket so it can discover labeled containers.

2. **Run the dashboard:**

   ```bash
   docker compose up --build -d
   ```

   No `ports:` mapping is needed: docktail handles exposing the service on the tailnet, so the container only needs to be reachable on the Docker network. Data persists in a bind-mounted volume (`/data` in the container). Set `ANTHROPIC_API_KEY` in a `.env` file next to `compose.yaml`.

3. **Point Health Auto Export at the tailnet address** (`https://health.<your-tailnet>.ts.net`, not `localhost`) in the automations described below, so your iPhone can sync from anywhere, not just your home Wi-Fi.

Prefer a prebuilt image to `--build`? Images are published to [`ghcr.io/spuder/health`](https://github.com/spuder/health/pkgs/container/health) on every push to `main` (`latest`, `sha-<short>`) and on `v*` tags (`1.2.3`, `1.2`), for `linux/amd64` and `linux/arm64`. To use one, swap `build: .` for `image: ghcr.io/spuder/health:latest` in [`compose.yaml`](./compose.yaml).

## Getting Your User ID

Create a user in the web UI or via `GET /api/users` to list existing users. The ID is auto-generated from the user's name.

## Auto Health Export

Use [Health Auto Export](https://www.healthexportapp.com/) with **three separate automations**, all pointing at:

```
http://your-dashboard:3001/api/{userId}/import/apple-health
```

Metrics are automatically mapped to the dashboard (e.g., `body_mass` → weight).

| Sleep | Health | Workouts |
| :---: | :---: | :---: |
| <img src="./images/sleep.jpg" width="220" alt="Sleep automation: Sleep Analysis only, Summarize Data off"> | <img src="./images/health.PNG" width="220" alt="Health automation: every metric except Sleep Analysis, Summarize Data on"> | <img src="./images/workouts.PNG" width="220" alt="Workouts automation"> |

1. **Sleep.** Data Type: Health Metrics → select only *Sleep Analysis* → turn **Summarize Data off**.
   Sleep needs raw per-session data, not a daily summary. With Summarize Data on, HAE silently collapses every source (Apple Watch, a bed sensor, etc.) into a single point per night and picks just one, dropping the rest, even if you have multiple sources enabled under Preferred Sources. With it off, you get one row per sleep stage per source, which the dashboard reconstructs into a full per-source nightly breakdown itself.

2. **Health.** Data Type: Health Metrics → select every other metric you want tracked (weight, heart rate, labs, etc.). **Explicitly leave Sleep Analysis unchecked** here, since it's handled by the Sleep automation above. Keep Summarize Data on (default) for this one: per-session granularity isn't needed for these metrics, and turning it off can make the sync slow.

3. **Workouts.** Data Type: Workouts.

Keeping Sleep in its own automation (rather than turning off summarization for everything) avoids the slow background-sync issue HAE's own team warns about when disabling summarization across a large metric list.

## Import

You can import from CSV, PNG or PDF 

**Rythm Health**

![](./images/Rythm1.png)

**InBody**

Just drop the PDF/PNG/CSV into the 'import' page, AI will OCR then import values. 

## MCP server (agents)

The dashboard serves a [Model Context Protocol](https://modelcontextprotocol.io/) endpoint at **`/mcp`** (Streamable HTTP). Agents such as Grok, Claude and ChatGPT can use it to query and log your health data, manage your supplement and medication protocols, and add or remove charts on the dashboard. Changes show up in the dashboard right away.

**Each connection is scoped to one profile.** You create access tokens per profile under **Settings → Agent access (MCP)**. A token can only read or write the profile it was created for: no tool takes a user id, so an agent can't reach another family member's data even by mistake. Tokens are either **read only** (write tools are hidden entirely) or **read & write**. You can revoke a token at any time, and deleting a profile revokes all of its tokens. The settings page shows when each token was last used, and the server logs one line per tool call.

### Connecting an agent

Send the token as `Authorization: Bearer <token>`.

**Grok (xAI API)**, using remote MCP tools:

```python
from xai_sdk.tools import mcp
mcp(server_url="https://health.example.com/mcp", server_label="health",
    authorization="Bearer hmcp_...")
```

**Claude Code:**

```bash
claude mcp add --transport http health https://health.<your-tailnet>.ts.net/mcp \
  --header "Authorization: Bearer hmcp_..."
```

**Any other client:** use the URL `https://<your-host>/mcp`, the Streamable HTTP transport, and the same header.

Then ask things like *"Look at my last two blood panels and my current protocol, and suggest changes for next month"*, *"Log 181.4 lb for today"*, or *"Copy my December protocol to January, and swap creatine 5g for 10g."*

### Exposing it to cloud agents (read this)

Grok, ChatGPT and other hosted agents call MCP servers **from their own cloud**, so they can't reach an address that's only on your tailnet. You have to make `/mcp` reachable from the internet, and **only `/mcp`**:

- `/mcp` requires a token. **The rest of the app (`/` and `/api/...`) has no authentication at all**, and that includes the endpoint that creates tokens. If the whole app is public, anyone can read your data and mint themselves a token.
- **With Tailscale Funnel**, use a dedicated port that serves only `/mcp`. Funnel is switched on per host *and port*, not per path, so funneling `:443` on a node that also serves the dashboard on `:443` would make the whole app public. For example:
  ```bash
  tailscale funnel --bg --https=8443 --set-path /mcp http://127.0.0.1:3001/mcp
  # agents then use https://<host>.ts.net:8443/mcp
  ```
  Then **check from a device that is off the tailnet** (phone on cellular): `https://<host>.ts.net:8443/mcp` should answer `401`, while `https://<host>.ts.net:8443/api/users` and `https://<host>.ts.net/` must not load. `tailscale funnel status` shows what is public. With a reverse proxy, forward only `/mcp`.
- Keep the docktail service (`compose.yaml`) tailnet-only.
- `/api` sends no CORS headers and the token routes refuse cross-origin requests, so a website you visit can't use your browser to mint a token. That doesn't make it safe to expose `/api` publicly.
- Agents running on a machine inside your tailnet (Claude Code on your laptop, for example) can use the tailnet URL directly, with no funnel needed.

### Tools

| Tool | What it does |
| --- | --- |
| `get_profile` | The profile this token is bound to, and its access level |
| `list_metrics` | Every metric key with counts, date span, sources and latest value |
| `query_metrics` | Daily series plus min/max/avg/first/last for one or more metrics, by date range or last N days |
| `list_views` | The custom views on the dashboard |
| `get_view_data` | The data a view charts |
| `add_view` | Add a chart (`line`, `bar`, `area`, or `number`) over one or more metrics |
| `update_view` | Rename, re-scope, reorder, or star/unstar (hide) a view |
| `remove_view` | Delete a view (the metric data itself is untouched) |
| `get_bloodwork` | Lab results by draw date, with each marker's unit, lab reference range and optimal zone |
| `get_metric_rows` | Raw rows with ids, one per date, metric and source (use with `delete_metric`) |
| `log_body` | Record weight and body composition for a date |
| `log_bloodwork` | Record lab marker results for a draw date |
| `log_metrics` | Record any numeric metrics for a date (sleep, resting HR, a new marker, ...) |
| `delete_metric` | Delete one metric row by id |
| `list_events` / `add_event` / `delete_event` | Life events annotated on the charts |
| `list_protocols` | Supplement and medication protocols by month, with their items |
| `create_protocol` / `update_protocol` / `delete_protocol` | Manage a month's protocol |
| `add_protocol_item` / `update_protocol_item` / `delete_protocol_item` | Manage a protocol's items |
| `copy_protocol_to_next_month` | Carry a protocol and its items into the next month |

Writes use the source `manual` unless you pass `source`. Writing the same date, metric and source again overwrites the value. Delete tools are marked `destructiveHint`, so MCP clients ask before running them.

### Local stdio (optional)

To run on the same machine without a token, `mcp-server.js` also speaks stdio. It is bound to one profile through `HEALTH_USER_ID`; that's optional only when exactly one profile exists. Set `HEALTH_MCP_READ_ONLY=1` for read-only access.

```bash
claude mcp add health --env DATA_DIR=/path/to/health/data --env HEALTH_USER_ID=your-user-id -- node /path/to/health/mcp-server.js
# or inside the container:  docker exec -i -e HEALTH_USER_ID=your-user-id health node mcp-server.js
```

The same views are available over REST: `GET/POST /api/{userId}/views`, `GET/PATCH/DELETE /api/{userId}/views/{id-or-slug}`, `GET /api/{userId}/views/{id-or-slug}/data`, plus `GET /api/{userId}/metrics` and `GET /api/{userId}/metrics/query?metric=weight&days=30`.

## Related

https://github.com/nixfred/apple-health-dashboard
