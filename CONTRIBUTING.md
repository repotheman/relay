# Contributing to Relay

Install dependencies with `pnpm install`, copy `.env.example` to `.env.local`, and start the development server with `pnpm dev`. Never commit credentials or room links.

Before submitting a change, run `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, and `pnpm test:browser`. The signaling test requires a production build. Install the browser used by the browser tests once with `pnpm exec playwright install chromium`; those tests use simulated camera and microphone devices. For media or signaling changes, also test a call on the same network and across different networks with a working TURN server.

Keep changes focused and explain the behavior and verification in your pull request. Avoid including room IDs, messages, credentials, SDP, or ICE addresses in logs or issue reports.

For a suspected security vulnerability, use the repository host's private security advisory feature if available, or contact a maintainer privately. Do not publish exploit details in a public issue before maintainers can investigate.
