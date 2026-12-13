# Relay

Install dependencies with `pnpm install`, then run `pnpm dev`. The custom server provides both the Next.js app and Socket.IO signaling. To use a production build, run `pnpm build` followed by `pnpm start`.

## ExpressTURN

Copy `.env.example` to `.env.local`. Set `EXPRESSTURN_URLS` to the TURN URL or comma-separated URLs supplied by your ExpressTURN account and `EXPRESSTURN_SECRET` to its shared secret. Shared-secret authentication must be enabled for that account. The server generates one-hour TURN credentials and never sends the shared secret to browsers. Restart the server after changing the file. Share the HTTPS ngrok URL with the other participant.

If your account offers only a static TURN username and password, set `EXPRESSTURN_USERNAME` and `EXPRESSTURN_PASSWORD` instead of the secret. These are client credentials and will be exposed to anyone who joins a room; use restricted credentials and monitor usage. Never use your account password or API key. Do not put your TURN shared secret in a `NEXT_PUBLIC_` variable.

Without configured TURN credentials, direct connections can still work, but calls across restrictive networks may fail. ExpressTURN's relay, account settings, quota, and connectivity must be verified with a real call.

## Privacy

Anyone with the room link can join until the two-person room is full. Share it privately and use the generated room ID. Video and audio are encrypted by WebRTC, but the app does not independently verify the other participant's identity. The server knows the room ID and can therefore derive the chat key. Do not treat chat as protected from the server. TURN providers can observe connection metadata. HTTPS, a trusted server, and a properly configured reverse proxy are required for deployment. Do not use this project for sensitive communications without further security review.
