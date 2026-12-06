# TweetMarket demo video: 2:45 script

Goal: one take that proves the product works end to end on Solana devnet, with real transactions, and stays honest about what is not built.

## Before you record (10 minutes)

- Phantom on devnet. Two wallets, each with devnet SOL (for fees) and devnet USDC: Wallet A (creator, `3e1o...`) and Wallet B (trader, `7cct...`).
- Make Market A now and leave it open: a real tweet link, a clear question, close time 1 day, seed 5 USDC. Buy a little YES and NO from both wallets so the odds chart has a few points.
- Make Market B and let it close: close time 2 minutes. Do not resolve it yet. You will resolve it on camera.
- Register Wallet A as a referrer (any market page, "Earn by sharing").
- Browser: one window, zoom 110%, other tabs hidden, notifications off. Record at 1080p. Do a dry run of the full flow once.
- Tabs ready: landing page, the app, Solana Explorer on the program id `GCxUJ6X36rsCzS3XuUEFkBrzKQuZ5asr77PhU8uqZa9Y` (devnet).

## Script

**0:00 to 0:20. The problem** (screen: an X feed with a prediction tweet, then the landing page hero)

"Every day people post predictions on X. Will this launch ship by Friday? Will SOL hold this level? Nobody can put money behind those posts in one click. TweetMarket turns any tweet into a USDC prediction market on Solana."

**0:20 to 0:40. What it is** (screen: landing, scroll slowly: How it works, then the program id on the Setup page)

"Paste a tweet link, write the question and the rule, seed a pool, and the market is open. It runs on one Solana program, one vault per market, deployed on devnet. Everything you will see is real transactions with test USDC."

**0:40 to 1:20. Create a market** (screen: Create page)

"I paste the tweet, write the question, and write the resolution rule before anyone trades. The rule is saved onchain with the market, and the page checks it against the hash stored in the program. I pick the close time and seed 5 USDC. The creator also locks a 1 USDC bond, returned only if they resolve honestly." Click open, approve in Phantom.
"Confirmed in about a second. That is why this belongs on Solana: trading in a market this small only works if fees and confirmation times are tiny."

**1:20 to 2:00. Trade** (screen: Market A, then switch to Wallet B)

"Now a second wallet. I buy YES with 5 USDC. The price moves along a constant-product pool, so anyone can add liquidity. Here is the odds chart, built from real trades, and the trade list. I sell part of it back, still instant. The quote shows the fee split: creator, liquidity providers, protocol."

**2:00 to 2:25. Settle** (screen: Market B, which is closed)

"This market has closed. The creator resolves it: YES, NO, or Invalid. I pick YES. Now the winner claims, and the creator gets their bond back. Winners get 1 USDC per share. If a creator never resolves, anyone can void the market after the deadline, everyone gets half a USDC per share back, and the bond goes to the pool."

**2:25 to 2:45. Trust, sharing, news** (screen: creator card, Earn by sharing, News tab)

"Creators are accountable: every market page shows their record, including their own trades. Anyone can earn by sharing: a referral link pays about 0.1 percent of trades that come through it, and the buyer pays the same price. There is also a news page with Solana headlines and prices so you can find the next market."

**2:45 to 3:00. Close** (screen: landing, then the GitHub repo)

"TweetMarket is live on devnet. Today every market is created and resolved manually by its creator. Pyth price data is coming soon and is on the roadmap. Try it at tweet-to-market.vercel.app, and the code is on GitHub. Thanks for watching."

## Things not to say

- Do not say Blinks are live. The API reference describes them as a plan.
- Do not say Pyth works. Say "coming soon, on the roadmap".
- Do not say mainnet, audited, or trustless. Resolution trusts the creator, and the bond and public record are the mitigations.
- Say "test USDC on devnet" at least once.

## If something goes wrong on camera

- A market list that spins: wait 10 seconds, press Retry. If it keeps failing, open the Setup page and use the RPC check.
- A transaction that shows "not confirmed yet": open the explorer link it gives, show the confirmed transaction, and carry on.
- Keep going. One clean retake is fine, but a real hiccup handled calmly looks better than a cut.

## Upload

Upload to YouTube (unlisted is fine) or Loom, and put the link in the submission form next to the live demo and GitHub links.
