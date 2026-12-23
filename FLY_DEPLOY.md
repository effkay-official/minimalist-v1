# Fly.io deployment

Fly.io free allowance and persistent-volume pricing can change. Verify current plans before deployment.

## 1. Install and authenticate Fly CLI

Install `flyctl`, then authenticate:

```powershell
flyctl auth login
```

## 2. Create or choose the app

The included `fly.toml` expects app name `minimalist-bot`. Change it if the name is unavailable:

```toml
app = "your-unique-app-name"
```

Create the app/volume when needed:

```powershell
cd C:\Users\USER\Desktop\Minimalist
flyctl apps create your-unique-app-name
flyctl volumes create minimalist_session --region iad --size 1
```

If `minimalist-bot` is already available, skip `apps create`.

## 3. Set secrets

Do not put `.env` in the image or commit it.

```powershell
flyctl secrets set `
  MODE=private `
  PUBLIC=false `
  CHATBOT=true `
  AUTO_STATUS_VIEW=true `
  AUTO_STATUS_REACT=true `
  WELCOME=true `
  OWNER_NUMBER= `
  SUDO_USERS=2348029359790 `
  PREFIX=. `
  LOG_LEVEL=silent
```

Set `OWNER_NUMBER` to a real international number when available.

## Hosted dashboard

Set a dashboard login and enable the web server:

```powershell
flyctl secrets set DASHBOARD_ENABLED=true DASHBOARD_USER=admin DASHBOARD_PASSWORD='use-a-long-random-password'
```

Deploy, then open `https://minimalist-bot.fly.dev/`. The browser will prompt for HTTP Basic Auth. `/health` is unauthenticated for Fly health checks. The dashboard shows connection, mode, maintenance, uptime, warning/group counts, controls, and recent logs.

## 4. Deploy

```powershell
flyctl deploy
```

## 5. Pair WhatsApp

The Docker image starts with no session credentials and the pairing flow is interactive. Run:

```powershell
flyctl ssh console
cd /app
npm start
```

Enter the WhatsApp number at the SSH terminal prompt. WhatsApp's pairing code should be displayed there. If SSH output/input is not interactive enough, pairing locally first and copying `session/` is not safe unless the destination has the same credentials and permissions; it may also leak credentials. Prefer Fly's interactive SSH when supported.

After successful linking, keep `session/` on the attached Fly volume.

## Notes

- Fly machines may stop/restart without guaranteed persistent runtime availability.
- Verify persistent-volume attachment and current machine/volume allocation.
- Free/allowance machines may sleep or be unavailable.
- WhatsApp may revoke sessions or require relinking after region/IP/session changes.
- Pairing and message handling cannot be guaranteed to work over every PaaS.
