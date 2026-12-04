# TweetMarket

Turn any tweet into a USDC prediction market on Solana. This repo holds the web app (landing site, docs, markets feed, market page, create flow) and the written spec for the Solana program.

Built with [Arc Studio](https://studio.arc.io)

## Status

The app runs a local sandbox: markets, trades and balances live in your browser with test USDC, using the same pool math as the program spec. The Solana devnet program is built separately in Solana Playground and will replace the sandbox.

## Tech stack

- React 18, Vite, TypeScript, Tailwind CSS
- React Router, Framer Motion, Lucide icons
- Solana program (Anchor, spec only in this repo): `contracts/TweetMarket-design.md`

## Development

Prerequisites: [Bun](https://bun.sh).

```bash
bun install
bun run dev
```

Other scripts:

- `bun run check` runs lint and typecheck
- `bun run typecheck` runs the TypeScript check

### Environment variables

None.

## Docs

- Program design: `contracts/TweetMarket-design.md`
- Solana Playground build steps: `contracts/TweetMarket-playground-steps.md`
