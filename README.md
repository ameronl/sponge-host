# Sponge Host

Arabic RTL Minecraft-hosting platform starter (Node.js + Express + SQLite) with a responsive landing page, registration/login, user dashboard, plan selection and a Pterodactyl Application API provisioning integration.

## Run locally
1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env`.
3. Set `JWT_SECRET` to a random secret of at least 32 characters.
4. Run `npm install`.
5. Run `npm start`.
6. Open `http://localhost:3000`.

## Required for real Minecraft servers
This project is not itself a physical server. To provision real game servers, you must operate or rent a Linux host, install and configure Pterodactyl Panel + Wings, create a Minecraft Nest/Egg, create an Application API key, and set the matching values in `.env`.

Important environment values:
- `PANEL_URL`: Pterodactyl panel URL.
- `PANEL_APPLICATION_KEY`: Application API key (keep secret; server-side only).
- `PANEL_CLIENT_KEY`: Client API key (the current sample endpoint is only a basic resources check).
- `PANEL_EGG_ID`, `PANEL_LOCATION_ID`, `PANEL_NODE_ID`: IDs from your panel.
- `PANEL_OWNER_USER_ID`: Pterodactyl user ID that owns provisioned servers.

The Minecraft egg must accept the environment variables used by `server.js`. Different eggs (Paper/Fabric/Vanilla) may require different egg IDs and environment fields. Configure separate trusted egg mappings before production use. The sample uses one egg ID and should be treated as a starter integration, not a finished multi-software production provisioner.

## Production checklist
- Use HTTPS and set `ALLOWED_ORIGIN` to the exact website origin.
- Store secrets in your host's secret manager, never in frontend code or Git.
- Add email verification, password reset, OAuth/Google sign-in, CSRF protection if cookie auth is introduced, audit logs, backups, monitoring and abuse controls.
- Add payment processing only after legal/business setup and payment-provider approval. The listed prices are placeholders; no payment is collected.
- Implement server power actions and WebSocket console with per-server Client API credentials; do not expose Application API keys to browsers.
- Add quotas, ownership checks, resource monitoring and admin tooling before inviting public users.

## Current status
The website and account/API starter are included. Real server creation remains disabled until Pterodactyl is configured. Google OAuth, payments, verified business status, custom domain and production infrastructure are not included or claimed.
