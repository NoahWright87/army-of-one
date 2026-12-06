# Army of One

A game where you control an army, one soldier at a time.

You play one soldier per life. When you die, your past lives replay as **echoes** beside your
next soldier. Save a soldier you previously watched die, and you can later resume them from an
**O** on the timeline. Read the full vision in
[`army-of-one-product-design.html`](army-of-one-product-design.html), the product owner's rulings
in [`docs/DECISIONS.md`](docs/DECISIONS.md), and the build plan in [`todos/`](todos/README.md).

## Quick start

```sh
npm install
npm run dev       # play in the browser (Vite dev server)
npm run test      # headless unit + scenario tests
npm run sim       # run the simulation headless from the CLI
```

Contributors (human or AI): start with [`AGENTS.md`](AGENTS.md).

## Multiplayer PR previews

Open **Play multiplayer preview** in the PR comment. Tap **Host battle** and **Share invite**.
Open that invite on a second phone or tab. Both players choose a spawn. This is a shared,
forward-only Breach playtest with one rifleman at a time per player.

The Multiplayer preview workflow builds the site and deploys it alongside the room relay as a
separate Cloudflare Worker for each in-repository PR. It posts the verified link and deletes
that Worker when the PR closes. Gameplay messages go through the relay, so the devices don't
need a direct peer connection. The room has no database or persistent battle data.

### One-time account setup

1. In the Cloudflare account you use for VR or Bet on Anything, open **My Profile → API Tokens**.
   Create a token from **Edit Cloudflare Workers** and scope it to that account. If you already
   have a token with the account and Workers permissions, you can reuse it. The account needs
   a `workers.dev` subdomain, which you already have if those previews use it.
2. In **Army of One → Settings → Secrets and variables → Actions**, add the
   `CLOUDFLARE_API_TOKEN` repository secret and the `CLOUDFLARE_ACCOUNT_ID` repository
   variable. The account ID is available in the Cloudflare Workers & Pages overview. A
   repository secret named `CLOUDFLARE_ACCOUNT_ID` also works.
3. Rerun **Multiplayer preview** from the PR's Actions checks, or push another commit.

For local testing, run `VITE_MULTIPLAYER_PREVIEW=1 npm run build` then
`npx wrangler@4.169.1 dev --config worker/wrangler.toml`. Open
`http://localhost:8787/?scene=multiplayer`.
