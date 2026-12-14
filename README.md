# Relay

Install dependencies with `pnpm install`, then run `pnpm dev`. The custom server provides both the Next.js app and Socket.IO signaling. To use a production build, run `pnpm build` followed by `pnpm start`.

Run `pnpm lint` and `pnpm typecheck` for static checks, `pnpm test` for the signaling integration test, and `pnpm test:browser` for browser tests. The signaling test requires a production build and permission to bind a local port. Install the browser for the browser tests with `pnpm exec playwright install chromium`. See [CONTRIBUTING.md](CONTRIBUTING.md) for contributor guidance.

If a development server is already using the project build directory, `pnpm verify:build` checks a production Webpack build in a temporary copy without stopping that server. This is an additional check; `pnpm build` remains the standard build command.

## Architecture

`server.js` hosts Next.js and Socket.IO signaling and enforces two-person rooms; `lib/turn.cjs` prepares STUN/TURN configuration. `app/page.tsx` coordinates the user flow, while `lib/use-peer-connections.ts` manages peer connections and recovery. `components/video-views.tsx` and `components/chat-panel.tsx` render call views, `lib/media-devices.ts` acquires available devices, `lib/ice-candidates.ts` buffers and serializes candidates, and `lib/room.ts` contains room-ID and chat encryption helpers. Media is exchanged using WebRTC; signaling and encrypted chat messages pass through the server. The app keeps room and participant state in memory, so a server restart disconnects calls.

`lib/call-state.ts` derives the call phase from room membership and separate signaling and peer media connection statuses. Media status describes the WebRTC connection, not camera or microphone permissions. Socket and peer events update the model, and late media events are ignored after departure or ending a call.

## Call troubleshooting

Open Relay over HTTPS (or localhost) so browsers can access camera and microphone. If a call works on the same network but not across networks, check that TURN credentials are configured and that both clients can reach the relay. Test the TURN URL and credentials with the WebRTC Trickle ICE sample and look for a `relay` candidate. Restart Relay after changing environment variables. Test an actual call on two networks; obtaining a relay candidate alone does not prove media can flow between participants.

Relay's application diagnostics use fixed messages and do not include call payloads, room IDs, invite links, credentials, SDP, or ICE addresses. Detailed connection progress is logged only in development. Next.js development request logs and browser-to-terminal forwarding are disabled because invite links contain room IDs. Configure any reverse proxy, hosting platform, and TURN provider separately: their access logs or diagnostics may record URLs, IP addresses, or other connection metadata. Remove sensitive information before sharing logs or screenshots.

## TURN configuration

Copy `.env.example` to `.env.local`. Set `TURN_URLS` to your provider's TURN URL or comma-separated URLs and `TURN_SECRET` to its shared secret. Shared-secret authentication must be enabled by the provider. The server generates one-hour TURN credentials and never sends the shared secret to browsers. Restart the server after changing the file. If using ngrok, share the HTTPS URL with the other participant.

If your account offers only a static TURN username and password, set `TURN_USERNAME` and `TURN_PASSWORD` instead of the secret. These are client credentials and will be exposed to anyone who joins a room; use restricted credentials and monitor usage. Never use your account password or API key. Do not put your TURN shared secret in a `NEXT_PUBLIC_` variable. The legacy `EXPRESSTURN_URLS`, `EXPRESSTURN_SECRET`, `EXPRESSTURN_USERNAME`, and `EXPRESSTURN_PASSWORD` names remain supported; the corresponding `TURN_` value takes precedence when set.

Without configured TURN credentials, direct connections can still work, but calls across restrictive networks may fail. ExpressTURN's relay, account settings, quota, and connectivity must be verified with a real call.

## Privacy

Anyone with the room link can join until the two-person room is full. Share it privately and use the generated room ID. Video and audio are encrypted by WebRTC, but the app does not independently verify the other participant's identity. The server knows the room ID and can therefore derive the chat key. Do not treat chat as protected from the server. TURN providers can observe connection metadata. HTTPS, a trusted server, and a properly configured reverse proxy are required for deployment. Do not use this project for sensitive communications without further security review.


## License

Relay is source-available software licensed under the PolyForm Noncommercial License 1.0.0.

Personal, educational, research and other permitted noncommercial uses are allowed under the terms of the LICENSE file.

Commercial use requires a separate written license from the copyright holder.


Copyright © 2026 Ripudaman Singh Rathore.
