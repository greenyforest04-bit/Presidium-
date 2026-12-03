# Deploying Presidium on free always-on hosting

Presidium is **not** a static site. The browser talks only to the Next.js server,
which proxies `/_matrix/*` → Tuwunel (Matrix) and `/api/*`, `/v1/*` → FastAPI, and
the client takes its Matrix base URL from `window.location.origin`. So a deploy
needs a **single origin, always-on, with persistent disk** for:

- Tuwunel (RocksDB data) — must stay reachable continuously for Matrix sync,
- FastAPI + Node argon runtime + SQLite (`product_data`, incl. `auth.sqlite3`),
- Next.js (public UI + proxies).

Free PaaS tiers that **sleep on idle** (Render, Koyeb, Fly, Northflank, SnapDeploy,
Deplexo…) will drop Matrix long-polls and break login/delivery. They are the wrong
shape for a homeserver. The only genuinely free, **always-on** option that fits
this stack is **Oracle Cloud Always Free (Ampere A1 ARM)** — up to 4 OCPU / 24 GB
RAM / 200 GB disk, permanently free. Everything below targets it.

> Source of truth for free options: **github.com/ripienaar/free-for-dev**
> (the "Major Cloud Providers" and "PaaS" sections). The repo is an index, not a
> host itself — the deployment mechanism is Docker Compose (below).

## What's in `deploy/`

| File | Purpose |
|------|---------|
| `Dockerfile` | One production image: Next.js + FastAPI + Node argon runtime. |
| `entrypoint.sh` | Runs Next.js (`:5173`, public) and uvicorn (`:8000`, loopback) together. |
| `docker-compose.prod.yml` | caddy (TLS) → app → tuwunel, with named volumes for data. |
| `Caddyfile` | Auto-HTTPS reverse proxy; only public ports are 80/443. |
| `.env.production.example` | Template for `deploy/.env.production`. |

## Step 1 — Create the Oracle Cloud Always Free VM

1. Sign up at <https://www.oracle.com/cloud/free/> (card required for identity
   check; Always Free resources are not charged). Pick a **home region** with
   Ampere capacity.
2. Create a **VM.Standard.A1.Flex** instance: **4 OCPU / 24 GB RAM**, **Ubuntu 22.04**
   (or 24.04) image, assign a public IPv4. If you hit "Out of host capacity",
   retry later or try another availability domain/region — this is the known
   friction point.
3. Keep the boot volume within the 200 GB Always Free block total.

> **Idle reclamation:** Oracle may reclaim Always Free compute that looks idle
> (low CPU/network/memory over ~7 days). Running this real stack (Tuwunel +
> Next + FastAPI) keeps it active; don't leave the VM empty.

## Step 2 — DNS

Point an **A record** (and AAAA if you use IPv6) for your domain at the VM's
public IP. Caddy needs this to issue a Let's Encrypt certificate. Example:
`presidium.example.com → 203.0.113.10`.

## Step 3 — Open firewall ports (80/443)

On the VM (Ubuntu images ship iptables rules that drop everything except SSH):

```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Also add ingress rules for TCP 80 and 443 in the OCI **VCN Security List** for the
instance's subnet (the cloud-side firewall is separate from the VM one).

## Step 4 — Install Docker and get the code

```bash
# Docker Engine + compose plugin
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

git clone https://github.com/greenyforest04-bit/Presidium-.git
cd Presidium-/presidium
```

## Step 5 — Configure

```bash
cp deploy/.env.production.example deploy/.env.production
# edit deploy/.env.production: set PRESIDIUM_DOMAIN and PRESIDIUM_MATRIX_SERVER_NAME
# to your real domain (both usually identical).

# Set the Matrix server_name in the homeserver config. This namespaces all user
# IDs (@user:DOMAIN) and CANNOT change after first start without wiping the DB.
sed -i 's/server_name = "presidium.local"/server_name = "YOUR_DOMAIN"/' \
    docker/tuwunel/tuwunel.toml
```

`PRESIDIUM_DOMAIN` and `PRESIDIUM_MATRIX_SERVER_NAME` should match so that
`@user:yourdomain` resolves on the same origin the app proxies. (For a split
`matrix.yourdomain` scheme you'd also need delegation/`.well-known`; single-origin
avoids that complexity for a first deploy.)

## Step 6 — Build and start

```bash
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production up -d --build
docker compose -f deploy/docker-compose.prod.yml ps
```

First build compiles Next.js and the argon bundle — allow several minutes on the
free ARM instance. Watch logs:

```bash
docker compose -f deploy/docker-compose.prod.yml logs -f app
```

## Step 7 — Verify

```bash
# On the VM:
curl -s http://127.0.0.1:8000/health               # (via container) FastAPI health
docker compose -f deploy/docker-compose.prod.yml exec app \
  curl -s http://127.0.0.1:8000/health
# From anywhere:
curl -sI https://YOUR_DOMAIN | head -1             # expect HTTP/2 200
```

Then open `https://YOUR_DOMAIN`, register an account, send a message, reload —
confirm it is still there (persistent storage) and delivered (Matrix).

## Updating later

```bash
cd Presidium- && git pull
cd presidium
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production up -d --build
```

## Data & backups

- `tuwunel_data` and `product_data` are named volumes → survive restarts and
  `docker compose down`. **`down -v` deletes them.**
- Back up with: `docker run --rm -v presidium_product_data:/d -v $PWD:/b alpine tar czf /b/product.tgz -C /d .` (and likewise for `presidium_tuwunel_data`).

## Alternative: Coolify (self-hosted PaaS UI)

If you prefer a Vercel-like UI with Git deploys on the same free VM, run
**Coolify** (<https://coolify.io>, Apache-2.0) on the Oracle instance and deploy the
`deploy/Dockerfile` as an application, adding Tuwunel as a second compose service.
Same always-on VM and persistent volumes apply; Coolify only replaces the
`docker compose` CLI with a web UI and GitHub webhooks.

## Honest caveats (not tested here)

- This dev box has **no Docker**, so the `deploy/` image and compose file were
  written to mirror the existing Dockerfile/compose and validated by reading, not
  by a local `docker build`. Expect the first build on the VM to surface minor
  fixes (base-image tags, package names). The CI `docker` job builds
  `presidium/Dockerfile`; this production image is new and should be smoke-tested
  the first time.
- Oracle Ampere capacity and idle-reclaim behavior vary by region/tenancy — verify
  in the OCI console.
- For a split Matrix domain (server_name ≠ web domain) add a `.well-known/matrix/client`
  document; out of scope for the single-origin path above.
