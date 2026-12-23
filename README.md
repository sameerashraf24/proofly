# Proofly — Digital Proof of Service

A digital service passport for repaired electronics, appliances and vehicles.
Repair shops create a record by simply telling **Claude** what they repaired.
Proofly generates a **QR code** for every repair — the customer scans it anytime
to see repair history, parts used and warranty status. No paper bill, no warranty fights.

**There is no AI inside Proofly and no AI API keys anywhere.** Claude does the
thinking and writing on the shop owner's own Claude plan, connected through MCP
(Model Context Protocol). Proofly only stores records, serves QR pages and keeps
them live — so it costs almost nothing to run per customer.

## The app — 4 screens

1. **Dashboard** (`#/dashboard`) — total records, active/expiring warranties, claims, recent repairs, quick actions, MCP connect link + example Claude prompt.
2. **Service records** (`#/records`) — search + status filter table of all repairs.
3. **Record editor** (`#/new`, `#/edit/<id>`) — create/edit customer, device, repair, amount, warranty, status.
4. **Public certificate** (`record.html?id=<id>`, QR target; also `#/certificate/<id>` in-app) — repair + warranty proof the customer scans/shares, with Claim warranty button.

One Node.js deployment serves the web app, REST API and the MCP endpoint (`POST /mcp`). No login, no AI inside.

## How it works

1. Shop owner tells Claude: *"Ramesh ka Redmi Note 12 display change kiya,
   original display, ₹3,499 liye, 90 din warranty. Proofly record banao."*
2. Claude calls the Proofly MCP tool `create_service_record`.
3. Proofly saves the record and returns a public QR page link + QR image.
4. Shop prints/WhatsApps the QR. Customer scans it → sees repair + warranty.
5. In the Proofly dashboard the shop can edit the record and change status
   (active → claimed → completed). Customers can tap **Claim warranty** on their page.

## MCP tools

| Tool | What it does |
|---|---|
| `create_service_record` | Create a repair record; returns ID, public certificate URL, QR image URL |
| `list_service_records` | Search/list records by customer, phone, device, ID or status |
| `update_service_record` | Edit customer/device/repair/amount/warranty, or mark claimed/completed/expired |

Old names (`create_repair_record`, `list_repairs`, `update_warranty_status`, `get_repair_record`) still work as aliases.

Transport: **Streamable HTTP, stateless**, single endpoint `POST /mcp`
(official `@modelcontextprotocol/sdk`).

## Connect Claude

After deploying (below), your MCP link is `https://YOUR-APP.onrender.com/mcp`.

**Claude (web/desktop/mobile):** Customize → Connectors → **Add custom connector**
→ name `Proofly`, paste the MCP link → Add. Then in a chat, enable the Proofly
connector and ask Claude to create a repair record.
(Custom connectors need a public HTTPS URL; localhost will not work from claude.ai.)

**Claude Code:** `claude mcp add --transport http proofly https://YOUR-APP.onrender.com/mcp`

## Run locally

```bash
npm install
npm start          # http://localhost:3000  (dashboard), /mcp (MCP endpoint)
npm test           # smoke test: REST + MCP + QR
```

Demo data is seeded automatically (2 records). No login needed for the demo —
the dashboard is open so evaluators can edit records and change status.

## Deploy free (pick one)

### Option A — Render (recommended, one service does everything)
1. Push this folder to a GitHub repo.
2. render.com → New → **Web Service** → connect the repo.
3. Build command: `npm install` · Start command: `npm start` · Instance: Free.
4. Deploy. Your app: `https://proofly-xxxx.onrender.com`, MCP: `.../mcp`.
   (A `render.yaml` is included, so "New → Blueprint" also works.)
5. Optional env var `PUBLIC_BASE_URL=https://proofly-xxxx.onrender.com` so QR
   links always use the public domain.

Notes: free instances sleep after inactivity (first request takes ~30–60s —
open the app once before recording the demo). The JSON data file is on ephemeral
disk: records survive restarts of the same instance but reset on redeploy.
Fine for the assignment; production would move to a hosted Postgres/Supabase.

### Option B — Railway / Fly.io
Same idea: deploy the Node app, start command `npm start`, port from `PORT` env
(already handled). Railway has a free trial credit; Fly.io needs a card.

### Option C — Vercel / Cloudflare (static front-end only)
`public/` can be hosted statically on Vercel/Cloudflare Pages, and the dashboard
falls back to localStorage — but the MCP server and shared QR records need the
Node service, so use Option A for the full demo.

## Data & persistence

- Server: `data/repairs.json` (created + seeded on first run; path overridable
  with `DATA_FILE` env var).
- Browser fallback: if the API is unreachable, the dashboard uses localStorage,
  so the demo still works opened as static files.

## Pricing (business model)

- **Free:** up to 20 records/month — get shops hooked.
- **Shop plan ₹299/month:** unlimited records, QR stickers, warranty claims,
  WhatsApp sharing. One avoided warranty dispute pays for the month.
- **Chain plan ₹999/month:** multiple branches, staff accounts, reports.
- Cost to run: hosting only (~₹0–500/month total at small scale) because the
  customer's own Claude plan pays for the AI. Gross margin stays very high.

## Limitations (honest list)

- No shop login/auth yet — demo dashboard is open; production needs accounts so
  each shop sees only its own records, plus OAuth on the MCP endpoint.
- JSON file storage (ephemeral on free hosting) — move to Postgres for production.
- No SMS/WhatsApp sending yet — QR link is copied/shared manually.
- Single-shop demo data; no multi-branch support yet.

## Files

- `server.js` — Express app: static site + REST API + QR PNG + MCP endpoint
- `store.js` — JSON-file data store with seed records
- `public/index.html` — shop dashboard (create / edit / status / QR)
- `public/record.html` — public customer page the QR opens (claim warranty)
- `test/smoke.mjs` — automated smoke test
- `PITCH.md` — 5-minute pitch video script
