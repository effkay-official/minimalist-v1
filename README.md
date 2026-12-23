# Minimalist

Minimalist is a clean WhatsApp bot skeleton rebuilt from the Anita-V5 project structure.

## Requirements

- Node.js 18 or newer
- npm
- A WhatsApp account for linking

## Setup

1. Copy `.env.example` to `.env`.
2. Run `npm install`.
3. Run `npm start`.
4. Enter the WhatsApp phone number when prompted in the terminal.
5. Enter the displayed pairing code on WhatsApp under Linked devices > Link with phone number.

Session credentials are stored in `session/` by default.

## Bot modes

Configure these in `.env`:

```dotenv
MODE=public
PUBLIC=true
CHATBOT=true
AUTO_STATUS_VIEW=true
AUTO_STATUS_REACT=true
WELCOME=true
```

- `public`: anyone can use bot commands.
- `private`: only the owner, SUDO users, and the linked/fromMe account can use commands.
- The owner can switch modes from WhatsApp with `.public` or `.private`.
- `CHATBOT=true` enables a local fallback for basic direct-chat text; it does not use an external AI service.
- `AUTO_STATUS_VIEW=true` marks statuses viewed.
- `AUTO_STATUS_REACT=true` adds a fire reaction to statuses.
- `WELCOME=true` sends a welcome message when users join a group.

## SUDO management

Set the owner in `.env`:

```dotenv
OWNER_NUMBER=2348012345678
```

The owner can then manage SUDO users from WhatsApp:

- `.addsudo 2348012345678`
- `.removesudo 2348012345678`
- `.listsudo`

You can also mention a user in `.addsudo` or `.removesudo`. Changes are saved to `SUDO_USERS` in `.env` immediately.

If WhatsApp reports a 401 or says the session is logged out:

```powershell
npm run reset-session
npm start
```

The reset command removes only the configured Minimalist authentication directory before a fresh pairing.

## Commands

- `.ping`
- `.uptime`
- `.menu`

Set `PREFIX` in `.env` to change the command prefix.

## Validation

```powershell
npm run build
npm test
```
