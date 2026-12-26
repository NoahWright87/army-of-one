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

## About the WW2 theme

World War II gives this game a theme. It doesn't mean we agree with the atrocities committed before,
during and after it. There are no Nazi symbols in this repo, and none will be accepted. If the game
ever makes money, part of the earnings will go to a charity that supports people such as Jewish
communities, Holocaust survivors or war veterans. The full rulings are [D270] and [D271] in
[`docs/DECISIONS.md`](docs/DECISIONS.md).

## Multiplayer PR previews

Open the regular PR preview and tap **👥 Multiplayer** beside pause and callouts. One player
creates a seven-character room code and the other enters it. Creating or joining from a
battle takes you to HQ to group up. The host picks a skirmish or campaign, and both players
walk through its door. On the campaign map, the host chooses the next battle.

Both players use the ordinary battlefield timeline and spawn picker. When both are picking,
both choices are locked in before the countdown. A surviving teammate's clock appears on the
timeline. If a spawn is within five seconds ahead on a compatible branch, the incoming player
joins it. Other spawns start their own attempt. Players can resume only their own soldiers.

Each device simulates the battlefield. The room carries player input, spawn decisions, and
finished recordings. The host resolves completed lives in the order it receives them and
publishes the resulting history. A player's active attempt keeps its original history.

Each in-repository PR has a Cloudflare Worker used by its GitHub Pages preview (no PR comment
of its own: the game preview uses it automatically). It is deleted when the PR closes. The main
GitHub Pages build and Netlify's production site at `https://army.noahwright.dev` use the same
production Worker. The main workflow deploys that Worker with both site origins allowed, and
`netlify.toml` supplies its URL to the production build. Cloudflare keeps temporary room seats
across navigation. Battle history lives in the playing browsers.

### One-time account setup

1. In the Cloudflare account you use for VR or Bet on Anything, open **My Profile → API Tokens**.
   Create a token from **Edit Cloudflare Workers** and scope it to that account. If you already
   have a token with the account and Workers permissions, you can reuse it. The account needs
   a `workers.dev` subdomain, which you already have if those previews use it. Set the GitHub
   Actions variable `CLOUDFLARE_WORKERS_SUBDOMAIN` and update the production Worker URL in
   `netlify.toml` if using a subdomain other than `noahwright87`.
2. In **Army of One → Settings → Secrets and variables → Actions**, add the
   `CLOUDFLARE_API_TOKEN` repository secret and the `CLOUDFLARE_ACCOUNT_ID` repository
   variable. The account ID is available in the Cloudflare Workers & Pages overview. A
   repository secret named `CLOUDFLARE_ACCOUNT_ID` also works.
3. Rerun **Multiplayer preview** from the PR's Actions checks, or push another commit.

For local testing, run `VITE_MULTIPLAYER_PREVIEW=1 npm run build` then
`npx wrangler@4.169.1 dev --config worker/wrangler.toml`. Open
`http://localhost:8787/?scene=multiplayer`.
