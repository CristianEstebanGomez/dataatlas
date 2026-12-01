# Deploying DataAtlas for €0 / $0 per Month

For a verified GitHub Actions release, use the [production deployment guide](release.md). Oracle may reclaim idle free instances.

DataAtlas runs end-to-end (Angular 21 + MapLibre GL, Java 21 Spring Boot + GraphQL, Python 3.12 DuckDB + Polars, **multi-arch PostGIS 3.5**, Redis, and Caddy automatic HTTPS) inside ~2.3 GB peak container memory limits, fitting comfortably inside free cloud tiers.

---

## Option A (Recommended): Oracle Cloud Always Free ARM64 + Caddy HTTPS (Always Free quota)

Oracle Cloud Free Tier grants **2 Ampere A1 ARM64 OCPUs and 12 GB RAM** permanently at **$0/month**.
Notice DataAtlas uses **`imresamu/postgis:16-3.5-alpine`**, which ships native **`linux/arm64` and `linux/amd64`** multi-arch builds—no QEMU emulation needed!

### 1. Provision & Harden VM
1. Create `VM.Standard.A1.Flex` (**2 OCPU / 12 GB RAM**, Ubuntu 24.04 Minimal ARM64).
2. Open inbound TCP ports **22** (SSH restricted), **80** (HTTP), and **443** (HTTPS) in your VCN Security List. Leave `5432`, `6379`, `8001`, `8080` closed (`docker-compose.prod.yml` resets internal host port bindings).
3. Install Docker Engine + UFW firewall rules:
   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw enable
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   ```

### 2. Configure Secrets & Free Domain (e.g. DuckDNS)
```bash
git clone https://github.com/CristianEstebanGomez/dataatlas.git
cd dataatlas
cp .env.example .env
openssl rand -hex 32   # Use unique 64-char secrets for POSTGRES_PASSWORD and JWT_SECRET
```

Set in `.env`:
```env
POSTGRES_PASSWORD=<64-hex-secret>
JWT_SECRET=<64-hex-secret>
SITE_ADDRESS=dataatlas-demo.duckdns.org
CORS_ALLOWED_ORIGINS=https://dataatlas-demo.duckdns.org
OPENROUTER_API_KEY=<optional-free-openrouter-key>
COPILOT_ALLOW_PAID_SERVER_MODELS=false
```

### 3. Launch Production Stack
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up --build -d
```

Caddy automatically obtains Let's Encrypt TLS certificates and reverse-proxies traffic to Nginx (`frontend:80`).

---

## Option B: Cloudflare Tunnel (€0/month, Zero Inbound Firewall Ports)

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
cloudflared tunnel --url http://localhost:80
```
Or configure a persistent Zero Trust named tunnel pointing `dataatlas.yourdomain.com` -> `http://localhost:80` with free Cloudflare DDoS mitigation and TLS termination.
