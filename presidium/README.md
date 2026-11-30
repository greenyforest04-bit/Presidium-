# Presidium

Presidium is a web-first messenger and social product. The server relays
ciphertext only — message encryption and decryption happen on the client, so the
backend never sees plaintext. Identity, passwords, rooms, and end-to-end
encrypted delivery are provided by a Matrix homeserver; a FastAPI gateway adds
the Presidium product features (profiles, spaces, social feed, marketplace,
subscription, capsule notes) on top.

The repository is under active development. Some capabilities are intentionally
not enabled yet (see [Status](#status)).

## Architecture

```
Browser (Next.js + Argon UI)
  ├─ matrix-js-sdk + Rust Megolm (WASM)  ── client-side E2EE ──┐
  └─ /api/* same-origin proxy                                   │
        │                                                       │
        ▼                                                       ▼
  FastAPI gateway  :8000  ──── authenticated Matrix proxy ─►  Tuwunel :8008
        │  (whoami per request; ciphertext relay only)        (Matrix, RocksDB)
        │
        └─► Node "argon" domain runtime (worker pool)
                 └─► SQLite product DB  .data/product/product.sqlite3
```

| Component | Location | Responsibility |
|-----------|----------|----------------|
| Matrix homeserver (Tuwunel) | `127.0.0.1:8008` | Accounts, passwords, rooms, E2EE ciphertext delivery |
| FastAPI gateway | `presidium/presidium/api.py` (`presidium.api:app`), `:8000` | Authenticated gateway; `/api/*` product API, `/v1/*` Matrix ops, billing webhook |
| Node domain runtime | `presidium/argon/runtime.ts` → `presidium/features/argon-runtime.mjs` | Executes product modules against SQLite; long-lived worker pool |
| Product database | `.data/product/product.sqlite3` (+ `media/`) | Profiles, spaces, social, marketplace, subscriptions, capsule |
| Auth metadata | `auth.sqlite3` | Matrix token **hashes**, MXID/device IDs, expiry — no passwords |
| Web frontend | `presidium/web/` (Next.js App Router), `:5173` | Original Argon components, Matrix SDK, client-side crypto |

### Request flow

1. The browser talks to the FastAPI gateway through a same-origin `/api` proxy.
   A Matrix token is held in an `HttpOnly`, `SameSite=Strict`, `Path=/api`
   cookie (`Secure` over HTTPS).
2. For every `/api/*` call the gateway calls Matrix `whoami` to verify the
   identity — the client-supplied user id is never trusted for authorization.
3. Product features run in the **Node argon runtime**, which opens SQLite,
   wraps each request in a transaction, and returns one JSON result. FastAPI
   keeps a warm worker pool (`PRESIDIUM_WORKER_POOL`, default `min(4, cpus)`)
   started at application lifespan; secrets travel over the worker's stdin,
   never on the command line. If the pool is unavailable (e.g. direct unit
   tests) each call falls back to a single short-lived process with identical
   behavior.
4. Chat is relayed as Matrix `m.room.encrypted` events; the server stores and
   forwards ciphertext only.

## Requirements

- Python 3.11 or 3.12 (Poetry-managed virtualenv in `presidium/.venv`)
- Node.js 24 (required by the argon runtime; `node:sqlite` + ESM)
- A Matrix homeserver — Tuwunel (bundled in the local runtime and Docker stack)

## Quick start (local)

The single-command stack manager runs all three services without Docker or
systemd. It uses the persistent runtime under `~/.local/share/presidium`
(Node + Tuwunel binaries) and writes logs/PIDs under `~/.local/state/presidium`.

```bash
cd presidium
cp .env.example .env.local        # fill in secrets; never commit this file
```

From the repository root:

```bash
presidium/scripts/presidium-stack.sh start     # Matrix :8008 -> API :8000 -> Web :5173
presidium/scripts/presidium-stack.sh status    # per-service UP/DOWN + port
presidium/scripts/presidium-stack.sh health    # HTTP codes
presidium/scripts/presidium-stack.sh stop      # graceful shutdown
presidium/scripts/presidium-stack.sh restart
```

Open <http://127.0.0.1:5173/>. Before the first start, install the Python and
web dependencies:

```bash
cd presidium
poetry install --with dev          # backend + tests into .venv
npm ci --prefix web                # frontend
npm run build:argon --prefix web   # build the Node runtime bundle
```

The first frontend start may take several minutes to compile; the stack manager
waits for it.

### Alternative: run from `presidium/` directly

```bash
cd presidium
docker compose up -d tuwunel       # just the homeserver
poetry run uvicorn presidium.api:app --host 127.0.0.1 --port 8000
cd web && npm run dev              # http://127.0.0.1:5173
```

`scripts/run-local.py` is a scripted launcher (including optional LAN HTTPS via
`--lan-host`). See [AUTH_IMPLEMENTATION.md](../AUTH_IMPLEMENTATION.md) for the
two-device and HTTPS trust details.

## Docker

`presidium/docker-compose.yml` defines the full stack via profiles:

```bash
cd presidium
docker compose up -d tuwunel                 # homeserver only
docker compose --profile api --profile web up -d
# profiles: storage (Postgres), media (MinIO), api, web
```

The API image is built from `presidium/Dockerfile` (multi-stage: builds the
argon bundle with Node 24, installs Python deps, runs `uvicorn`).

## Configuration

All settings are environment variables (see `presidium/.env.example`). Loaded
from `.env.local` by the stack manager and `uvicorn --env-file`. Key values:

| Variable | Purpose |
|----------|---------|
| `PRESIDIUM_MATRIX_HOMESERVER_URL` / `_PUBLIC_URL` | Homeserver URL used by the API / advertised to clients |
| `PRESIDIUM_PRODUCT_DATA_DIR` | Product SQLite + media directory (default `.data/product`) |
| `PRESIDIUM_NODE_BIN` | Node binary for the argon runtime |
| `PRESIDIUM_WORKER_POOL` | Warm worker count (default `min(4, cpus)`) |
| `PRESIDIUM_MODERATOR_IDS` | Comma-separated Matrix IDs with moderation rights |
| `PRESIDIUM_BILLING_WEBHOOK_SECRET` | Signed billing webhook key (server-only) |
| `COMMISSIONKA_SANDBOX_ORDERS` | `1` enables pretend (sandbox) payments only |
| `CAPSULE_AGENT_URL` / `CAPSULE_AGENT_TOKEN` | Optional cloud AI provider |

## Repository layout

```
presidium/
├── presidium/
│   ├── api.py                  # FastAPI app + authenticated Matrix gateway
│   ├── features/               # auth, gateway, store, migrations, argon bundle
│   └── core/messaging/         # MatrixTransport, service boundary
├── argon/                      # Node domain runtime source (runtime.ts, lib/, server/)
├── web/                        # Next.js App Router frontend + Argon components
├── scripts/                    # presidium-stack.sh, run-local.py, helpers
├── tests/                      # backend pytest suite
├── docs/                       # ADRs and protocol notes
└── Dockerfile, docker-compose.yml
```

The transport boundary is documented in
[docs/adr/ADR-001](docs/adr/ADR-001-messaging-transport-abstraction.md).

## Tests and CI

Backend:

```bash
cd presidium
poetry run pytest tests -q            # QT_QPA_PLATFORM=offscreen for headless
poetry run ruff check presidium tests --select E9,F63,F7,F82
```

Frontend:

```bash
cd presidium/web
npm run typecheck && npm run lint
npm test && npm run test:argon
npm run build
npm run test:e2e                      # Playwright; needs Matrix :8008 + API :8000
```

`.github/workflows/ci.yml` runs three jobs: `python` (3.11/3.12, ruff, argon
build, pytest), `web` (lint, unit + argon tests, build, Playwright e2e against an
isolated Tuwunel + API), and `docker` (image build + import smoke test).

## Security model

- **Client-side E2EE.** The Matrix JS SDK and Rust Megolm run in the browser;
  the server relays ciphertext and stores it as opaque `m.room.encrypted`.
- **Matrix owns identity.** Passwords and login uniqueness live in Tuwunel. The
  gateway keeps only token hashes for expiry/revocation in `auth.sqlite3`; there
  is no second password store.
- **Authorization by `whoami`.** Every protected request is verified against the
  homeserver; client-supplied IDs are not authorization.
- **Device/session control.** Logout performs a real Matrix logout; device
  revocation and password change use Matrix UIA. The legacy product-only revoke
  is rejected with HTTP 410.
- **No secrets in the browser.** Admin secrets, billing keys, and AI provider
  tokens stay server-side; sandbox payments are clearly marked as simulated.

## Status

Phase 1 (persistent local stack, restart verification) is complete and the
backend type baseline is clean (`mypy presidium` passes, enforced in CI). Under
active work: functional testing of auth, messenger, social and marketplace. Not
yet enabled: network file attachments, voice/video messages, message editing,
and cross-device key recovery/verification. Local Capsule notes and some feed
actions remain device-local; cloud AI requires a server provider and real
payments are not wired. See [PRESIDIUM_DEV_STATE.md](../PRESIDIUM_DEV_STATE.md)
and [AUTH_IMPLEMENTATION.md](../AUTH_IMPLEMENTATION.md) for current state.

## History

The repository previously contained an experimental decentralized P2P/Qt desktop
prototype. It has been archived (tag `archive/desktop-p2p-2026-11-30`) and is no
longer part of the product; the current direction is the Matrix-backed web
product described above.

## License

MIT (see `pyproject.toml`).
