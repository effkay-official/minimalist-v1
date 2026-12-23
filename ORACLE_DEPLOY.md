# Minimalist on Oracle Cloud Always Free

The recommended shape is an Ubuntu 22.04/24.04 ARM or AMD VM with Docker Compose. Check Oracle capacity and account-eligibility before relying on it.

## 1. Create the VM

- Ubuntu 22.04 or 24.04.
- 1 OCPU and at least 1 GB RAM; 2 GB or more is safer.
- Add SSH key access.
- Attach at least 1 GB persistent boot-block storage (more for media/session files).
- Reserve a public IP if desired.

In the Oracle subnet/VNIC security list, allow:

- TCP 22 from your IP (SSH).
- TCP 3000 only if you need the dashboard publicly. Prefer restricting it to trusted IPs or an SSH tunnel.

On the VM, also allow the dashboard port if public:

```bash
sudo ufw allow from YOUR_IP to any port 22 proto tcp
sudo ufw allow from YOUR_IP to any port 3000 proto tcp
sudo ufw enable
```

If the dashboard is public, use an HTTPS reverse proxy and strong authentication rather than exposing port 3000 directly.

## 2. Install Docker

Ubuntu:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo \"$VERSION_CODENAME\") stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-buildx-plugin docker-ce-cli containerd.io docker-compose-plugin
sudo usermod -aG docker "$USER"
newgrp docker
```

Verify:

```bash
docker run --rm hello-world
docker compose version
```

## 3. Deploy

```bash
cd ~
git clone https://github.com/effkay-official/minimalist-v1.git
cd minimalist-v1
cp oracle.env.example .env
nano .env
mkdir -p session data
docker compose up -d --build
docker compose logs -f
```

Set `DASHBOARD_USER` and a strong `DASHBOARD_PASSWORD`. Do not commit `.env`, `session/`, or `data/`.

## 4. Pair WhatsApp

Stop the normal service before an interactive pairing run:

```bash
docker compose stop minimalist
docker compose run --rm -it minimalist npm start
```

Enter the phone number shown by the terminal and complete pairing in WhatsApp.

Stop the one-off container when pairing finishes, then start normal service:

```bash
docker compose up -d minimalist
docker compose logs -f minimalist
```

Keep `session/` and `data/` on the VM disk/volume. Back them up securely outside Git.

## 5. Dashboard

If bound to public port 3000 and firewall/security-list rules allow it:

```text
http://YOUR_ORACLE_PUBLIC_IP:3000/
```

Prefer an SSH tunnel while testing:

```bash
ssh -L 3000:127.0.0.1:3000 ubuntu@YOUR_ORACLE_PUBLIC_IP
```

Then open `http://127.0.0.1:3000/` locally.

For HTTPS, put Caddy or Nginx with TLS in front of port 3000; do not expose Basic Auth-only dashboard unnecessarily.

## 6. Operations

```bash
docker compose ps
docker compose logs -f minimalist
docker compose restart minimalist
docker compose pull
docker compose up -d --build
docker compose down
```

Docker Compose restarts the container unless it is explicitly stopped.

## Risks

- WhatsApp pairing/session persistence depends on `/app/session`.
- Oracle/ISP/IP/account changes can affect WhatsApp checks.
- No provider guarantees reduced restrictions.
- Trial/free VM capacity and billing rules can change.
