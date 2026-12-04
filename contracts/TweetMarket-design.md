# TweetMarket: Solana Program Design Doc

## 1. Metadata
- Status: Draft v1.1 (hackathon build). Adds Pyth price markets, creator bond, LP fee share, referral cut, creator stats.
- Target chain: Solana (devnet first)
- Language / toolchain: Rust + Anchor, built and deployed from Solana Playground. Pin the Anchor version to whatever Playground ships (UNVERIFIED: check in the Playground build output).
- Collateral: USDC (legacy SPL Token program only, no Token-2022)
- Reviews: [ ] Design  [ ] Security (self-review checklist in section 15)  [ ] Demo walkthrough
- Chosen decisions: constant-product pool, immutable program, separate pauser. Two market kinds: `Manual` (bonded creator resolves) and `Price` (resolved by a free Pyth read, no creator trust). Three-way fee: creator, protocol, LP. Referral cut taken from the protocol fee. Onchain creator stats.
- Build tiers (cut from the bottom if time runs out): A core pool and manual resolve; B LP fee, creator bond, creator stats; C Pyth price markets; D referral.

## 2. Action Items (living)
- [ ] Verify the devnet USDC mint address against Circle's USDC address docs before `initialize_config`.
- [ ] Confirm the Anchor version in Playground, and whether `pyth-solana-receiver-sdk` compiles there (see section 26). If not, use the manual parse fallback.
- [ ] Get a Pyth API key for Hermes (needed to fetch signed updates). Confirm its plan and limits. The onchain read itself has no fee.
- [ ] Verify the Pyth `prev_publish_time` semantics against the SDK source before relying on section 26 rule O3.

## 3. Goals / Non-Goals
Goals
- Anyone can turn a tweet into a binary YES/NO market funded in USDC.
- Trading via a constant-product pool, with prices always between 0 and 1.
- Small, auditable program with no upgrade path. Price questions settle from a Pyth read with no creator trust. Everything else settles by a creator who has posted a bond.
- Every transaction is Blink-friendly: one signer (the trader), no multi-step setup.

Non-Goals
- Trustless resolution of non-price questions. The bonded creator decides (see threat model).
- Dispute games, arbiters, or governance.
- An onchain allowlist of Pyth feeds (the UI labels feeds instead).
- Outcome tokens as SPL mints (positions are program accounts in v1).
- More than two outcomes, order books, leverage, or cross-market positions.
- Governance, token, or upgradeability.

## 4. Requirements
Functional
- F1 Create a market with a question, tweet id, close time, and creator-seeded liquidity.
- F2 Buy and sell YES/NO against the pool with slippage bounds.
- F3 Add and remove liquidity.
- F4 Manual markets: the creator resolves YES, NO, or INVALID after close. If the creator is silent past the deadline, anyone can void the market.
- F5 Winners claim USDC. Creator and protocol claim fees.
- F6 Pauser can halt new risk. Exits stay open.
- F7 Price markets: anyone resolves after close by attaching a verified Pyth update (section 26). The creator has no resolve power.
- F8 Manual creators lock a bond at creation. It returns on a valid resolve and goes to the pool if they resolve INVALID or miss the deadline.
- F9 Trade fee splits into creator, protocol, and LP parts. The LP part is paid into the pool.
- F10 A registered referrer earns a share of the protocol fee on trades that name them.
- F11 Every creator has an onchain stats account (markets created, resolved, invalid, voided).

Security (each is a test assertion)
- S1 Market vault USDC balance always equals `sets_outstanding + creator_fees_accrued + protocol_fees_accrued + bond_held`. The referral vault balance equals the sum of all `Referrer.accrued`.
- S2 `yes_reserve + sum(user yes) == sets_outstanding == no_reserve + sum(user no)`.
- S3 Pool reserves never reach zero (`yes_reserve > 0 && no_reserve > 0`).
- S4 `resolve` works only for `Manual` markets, only for the creator, and only in `[close_ts, resolve_deadline]`. `resolve_with_oracle` works only for `Price` markets.
- S5 No path lets the admin or pauser move USDC or change a market outcome.
- S6 Fees on an existing market can never change after creation.
- S7 Pause never blocks redeem, claim, remove liquidity, claim_bond, or claim_referral.
- S8 An oracle resolution can only use the first Pyth update at or after `close_ts` (O3), so no caller can pick a convenient price.
- S9 A bond is paid out at most once: either back to the creator or into the pool, never both.
- S10 Referral and LP fee parts are computed from the same `fee_total`, so `usdc_in = net + fee_total` always holds exactly.
- S11 A trader can never name themselves as their own referrer.

## 5. Terminology & Actors
- Complete set: 1 YES + 1 NO share, always backed by exactly 1 USDC.
- Share: a claim worth 1 USDC if its outcome wins, 0 otherwise (0.5 if INVALID).
- Price: `p_yes = no_reserve / (yes_reserve + no_reserve)`; `p_no = 1 - p_yes`.

| Actor | Trust | Powers |
| --- | --- | --- |
| Trader / LP | Untrusted | Trade, add/remove liquidity, claim |
| Market creator | Semi-trusted (decides outcome) | Resolve own market, claim creator fees |
| Admin (a multisig such as Squads is recommended) | Trusted, limited | Set pauser, fee recipient, fee rates for future markets, propose admin transfer |
| Pauser | Trusted, narrow | Pause / unpause only |
| Fee recipient | Trusted | Claim protocol fees |
| Resolver / keeper (anyone) | Untrusted | Void an expired market; resolve a Price market with a valid Pyth update |
| Referrer | Untrusted | Registers once, earns a share of the protocol fee on referred trades, claims it |
| Pyth receiver (external program) | Trusted for price data | Owns verified price update accounts |

## 6. Language / Runtime
- Anchor program. Checked integer math everywhere (`checked_*`), `u64` for amounts, `u128` for products.
- USDC has 6 decimals. All amounts are base units. Read decimals from the mint, never hardcode in the UI.
- Time from `Clock::get()?.unix_timestamp`. Treat it as approximate (tolerance of minutes is fine for market close).

## 7. Transaction & Execution Model
- Solana transactions are atomic. Every instruction below completes or reverts fully.
- Accounts are declared up front. Every account the instruction touches must be passed and validated (owner, signer, seeds, mint).
- Only CPI out is `spl_token::transfer` (and ATA creation in the client, not the program). Token program id is pinned via `Program<Token>`.
- Order inside each instruction: validate, update state, then CPI transfer.

## 8. Chain Standards & Interfaces
| EVM concept | Solana equivalent here |
| --- | --- |
| Owner / admin role | `Config.admin` with two-step transfer |
| Pauser | `Config.pauser` |
| Proxy / upgradeable | None. Upgrade authority set to final after launch |
| ERC-20 USDC | SPL Token USDC mint (legacy token program) |
| Per-user balance mapping | `Position` PDA per (market, owner) |
| CREATE2 address | PDA derived from seeds |
| Rescuable | N/A: no path for stray tokens beyond the vault; tokens sent to the vault outside the program are unrecoverable by design (immutable, no admin sweep) |

USDC note: Circle can freeze token accounts. A frozen vault would block exits for that market. Documented as an external dependency risk (section 16).

## 9. Architecture Overview

```mermaid
sequenceDiagram
  participant T as Tweet reply bot
  participant B as Blink API
  participant U as Trader wallet
  participant P as TweetMarket program
  T->>P: create_market (creator signs via app)
  B-->>U: Blink metadata + unsigned tx
  U->>P: buy / sell / add_liquidity
  P-->>U: shares credited to Position
  U->>P: resolve (creator) after close
  U->>P: claim
```

Flow of funds

| Step | Who moves what | Invariant |
| --- | --- | --- |
| create_market | Creator USDC to vault (seed, plus bond for Manual) | sets_outstanding = seed; reserves = seed each; bond_held = bond |
| buy | Trader USDC split: net + LP part to market vault (as sets), creator and protocol parts to vault (accrued), referral part to referral vault | `usdc_in = net + fee_total`; sets += net + lp_fee; S1, S2 hold |
| sell | Vault USDC to trader (`usdc_out`), referral part to referral vault | `gross = out + fee_total`; sets = sets - gross + lp_fee; S1, S2 hold |
| claim_bond | Vault USDC to creator | bond_held = 0, only after a valid manual resolve |
| claim_referral | Referral vault USDC to referrer | accrued = 0 |
| add / remove liquidity | LP USDC in, or shares credited out | S1, S2 hold |
| resolve | No funds move | status set once |
| claim | Vault USDC to winner | payout <= sets_outstanding total |
| claim fees | Vault USDC to creator or recipient | accrued counters decrease |

Resting-state invariant: vault balance = backing for outstanding sets + unclaimed fees. After all claims, only rounding dust remains.

Dependencies: USDC mint, SPL Token program, System program, Clock sysvar, and (Price markets only) the Pyth Solana Receiver program that owns price update accounts. Manual markets never touch Pyth.

## 10. Program Design

### 10.1 Accounts (PDAs)

**Config** `seeds = ["config"]`
| Field | Type |
| --- | --- |
| admin, pending_admin (Option) | Pubkey |
| pauser, fee_recipient, usdc_mint | Pubkey |
| creator_fee_bps, protocol_fee_bps, lp_fee_bps | u16 (each capped at 200; total capped at 300) |
| referral_share_bps | u16 (share of the protocol fee paid to a referrer, max 10000, default 5000) |
| bond_amount | u64 (default 5_000_000, max 50_000_000) |
| paused | bool |
| bump, ref_vault_bump | u8 |

**Market** `seeds = ["market", creator, nonce_le_bytes]`
| Field | Type |
| --- | --- |
| creator | Pubkey |
| nonce, tweet_id | u64, u64 |
| question | String, max 140 bytes |
| criteria_hash | [u8; 32] (hash of the written resolution rules, text kept off-chain and shown in the UI) |
| close_ts, resolve_deadline, created_at, resolved_at | i64 |
| status | u8: 0 Open, 1 Resolved, 2 Voided |
| outcome | u8: 0 None, 1 Yes, 2 No, 3 Invalid |
| yes_reserve, no_reserve, sets_outstanding, lp_supply | u64 |
| creator_fee_bps, protocol_fee_bps, lp_fee_bps, referral_share_bps | u16 (snapshots from Config at creation) |
| creator_fees_accrued, protocol_fees_accrued | u64 |
| kind | u8: 0 Manual, 1 Price |
| bond_held | u64 (Manual only; 0 after it is paid out) |
| bond_state | u8: 0 Held, 1 Claimable, 2 Paid, 3 Forfeited |
| feed_id | [u8; 32] (Price only) |
| threshold | i64 (Price only, scaled by `expo`) |
| expo | i32 (Price only, must equal the update's exponent) |
| direction | u8: 0 Above (YES if price > threshold), 1 Below (YES if price < threshold) |
| oracle_window_secs | u16 (default 120, max 600) |
| max_conf_bps | u16 (default 100 = 1%) |
| bump, vault_bump | u8 |

**Vault** `seeds = ["vault", market]`: USDC token account whose authority is the Market PDA.

**Position** `seeds = ["position", market, owner]`: owner, market, yes, no, lp (u64 each), bump.

**Referrer** `seeds = ["referrer", wallet]`: wallet, accrued (u64), bump. Created by the referrer with `register_referrer`, so a trader never pays rent for it.

**RefVault** `seeds = ["ref_vault"]`: one global USDC token account owned by the Config PDA. Holds all unclaimed referral fees.

**CreatorStats** `seeds = ["creator", creator]`: creator, created (u32), resolved (u32), invalid (u32), voided (u32), bump. Created on the creator's first `create_market`. The UI also reads the creator's own Position in each market (public data) to show whether they trade their own market.

### 10.2 Constants
`MAX_FEE_BPS = 200` (each fee), `MAX_TOTAL_FEE_BPS = 300`, `DEFAULT_BOND = 5_000_000` (Manual markets only), `MIN_SEED = 5_000_000` (5 USDC), `MIN_LP_LOCKED = 1_000` (permanently locked LP units), `MIN_TRADE = 10_000`, `MAX_QUESTION = 140`, `RESOLVE_WINDOW = 7 days` (default `resolve_deadline = close_ts + 7d`, creator may choose 1 to 14 days).

### 10.3 Write instructions

| Instruction | Caller | State change | Reverts when |
| --- | --- | --- | --- |
| `initialize_config(pauser, fee_recipient, usdc_mint, creator_fee_bps, protocol_fee_bps, lp_fee_bps, referral_share_bps, bond_amount)` | Program upgrade authority (checked against ProgramData) | Creates Config and RefVault, admin = signer | Already initialised; any fee over cap; total over cap |
| `propose_admin(new)` / `accept_admin()` | Admin / pending admin | Two-step transfer | Wrong signer; no pending |
| `set_pauser`, `set_fee_recipient` | Admin | Update field | Non-admin; zero address |
| `set_fees(creator_bps, protocol_bps, lp_bps, referral_share_bps)` and `set_bond(amount)` | Admin | Applies to FUTURE markets only | Over cap |
| `pause` / `unpause` | Pauser | Toggle `paused` | Non-pauser |
| `create_market(nonce, tweet_id, question, criteria_hash, close_ts, resolve_window, seed, kind, oracle_params?)` | Anyone | Creates Market, Vault, Position, and CreatorStats if new; seed USDC in; Manual: also locks `bond_amount` as `bond_held`; reserves = seed; lp_supply = seed; MIN_LP_LOCKED locked, rest to creator; `created += 1` | Paused; seed < MIN_SEED; close_ts not in future or over 90 days; question too long; window out of range; Price with a zero feed_id or bad params |
| `register_referrer()` | Anyone | Creates their Referrer account | Already registered |
| `buy(side, usdc_in, min_shares_out)` with optional Referrer account | Trader | Fee split per 10.4; sets and reserves grow; shares to Position | Paused; market not Open or past close; below MIN_TRADE; slippage; referrer wallet equals trader |
| `sell(side, usdc_out, max_shares_in)` with optional Referrer account | Trader | Shares burned from Position; fee split per 10.4; USDC out | Not Open or past close; insufficient shares; slippage; referrer wallet equals trader |
| `add_liquidity(usdc_in, min_lp_out)` | LP | Mints sets; pool gets both sides; leftover shares of the heavier side to Position; LP shares credited | Paused; not Open; slippage |
| `remove_liquidity(lp_in)` | LP | Burns LP; pool shares credited to Position pro rata (any status, even paused) | Insufficient LP; would drop below locked minimum |
| `redeem_sets(amount)` | Holder | Burns `amount` YES + NO, returns USDC (any status, even paused) | Insufficient shares |
| `resolve(outcome)` | Creator only, Manual markets only | status = Resolved; outcome set once. YES or NO: `bond_state = Claimable`. INVALID: bond forfeited into the pool (10.4). `resolved += 1` or `invalid += 1` | Price market; before close_ts; after resolve_deadline; already resolved |
| `resolve_with_oracle()` | Anyone, Price markets only | Reads the attached Pyth update, applies rules O1 to O6 (section 26), sets outcome once. `resolved += 1` | Manual market; not closed; update fails any rule; already resolved |
| `void_expired()` | Anyone | status = Voided, outcome = Invalid. Manual: bond forfeited into the pool, `voided += 1` | Before resolve_deadline; already resolved |
| `claim_bond()` | Creator | Pays `bond_held` back, `bond_state = Paid` | Bond not Claimable |
| `claim_referral()` | Referrer | Pays `accrued` from RefVault, sets 0 | Nothing accrued |
| `claim()` | Position owner | Pays out; zeroes the winning side | Market still Open; nothing to claim |
| `claim_creator_fees()` / `claim_protocol_fees()` | Creator / fee recipient | Pays accrued fees to caller's ATA, zeroes counter | Wrong signer; zero |
| `close_position()` | Owner | Reclaims rent if all fields are zero | Non-empty |

Read helpers (client-side math, no instruction): current price, quote for buy/sell, claimable amount.

### 10.4 Pricing math (all checked, rounding favors the pool)
Let `y, n` be reserves, `k = y * n` (u128).
- Fee split (used by buy and sell). With `total = cf + pf + lf` (creator, protocol, LP bps): `fee_total` as below; `lp_fee = fee_total * lf / total` (floor); `creator_fee = fee_total * cf / total` (floor); `protocol_total = fee_total - lp_fee - creator_fee`; `referral = protocol_total * referral_share_bps / 10000` when a valid Referrer is named, else 0; `protocol_fee = protocol_total - referral`. Remainders always land in `protocol_fee`, so the parts sum to `fee_total` exactly (S10).
- Buy YES: `fee_total = ceil(usdc_in * total / 10000)`; `net = usdc_in - fee_total`. Swap on the old reserves: `n2 = n + net`, `y2 = ceil(k / n2)`, shares out = `y + net - y2`. Then pay the LP part into the pool: final reserves `y' = y2 + lp_fee`, `n' = n2 + lp_fee`, `sets += net + lp_fee`. The vault keeps `net + lp_fee` as backing plus `creator_fee` and `protocol_fee` as accruals; `referral` goes to RefVault.
- Sell YES for exact `usdc_out`: `gross = ceil(usdc_out * 10000 / (10000 - total))`, `fee_total = gross - usdc_out`. Swap: `n2 = n - gross`, `y2 = ceil(k / n2)`, shares in = `y2 + gross - y` (check `<= max_shares_in`). Final reserves `y' = y2 + lp_fee`, `n' = n2 + lp_fee`, `sets = sets - gross + lp_fee`. The vault pays `usdc_out` to the trader and `referral` to RefVault.
- Bond forfeit (resolve INVALID, or void_expired on a Manual market): `y += bond`, `n += bond`, `sets += bond`, `bond_held = 0`, `bond_state = Forfeited`. LP shares are unchanged, so LPs, including the creator's own LP position, receive it pro rata on `remove_liquidity`.
- Add liquidity of `a`: mint `a` sets; `maxR = max(y, n)`; `lp_out = a * lp_supply / maxR`; pool gets `y + a`, `n + a`; send-back shares to LP: `a - a * y / maxR` YES and `a - a * n / maxR` NO (credited to Position).
- Remove liquidity of `l`: shares out = `l * y / lp_supply` YES and `l * n / lp_supply` NO.
- Claim: Yes win pays `pos.yes`; No win pays `pos.no`; Invalid pays `(pos.yes + pos.no) / 2` (floor).

### 10.5 Events
`ConfigInitialized`, `MarketCreated(market, creator, tweet_id, close_ts, criteria_hash, kind, feed_id, threshold, expo, direction, bond)`, `ReferrerRegistered(wallet)`, `BondPaid(market, to)`, `BondForfeited(market, amount)`, `OracleResolved(market, price, conf, publish_time, outcome)`, `ReferralClaimed(wallet, amount)`, `Trade(market, trader, side, usdc, shares, yes_reserve, no_reserve)`, `LiquidityChanged(market, provider, delta_lp, usdc)`, `MarketResolved(market, outcome)`, `MarketVoided(market)`, `Claimed(market, owner, amount)`, `FeesClaimed(market, to, amount)`, `Paused(by)`, `Unpaused(by)`, `AdminProposed`, `AdminAccepted`. The Trade event drives the odds chart and the tweet-reply bot.

### 10.6 Errors
`Paused`, `NotOpen`, `MarketClosed`, `NotClosedYet`, `PastResolveDeadline`, `NotCreator`, `NotAdmin`, `NotPauser`, `Slippage`, `InsufficientShares`, `MathOverflow`, `BadMint`, `FeeTooHigh`, `SeedTooSmall`, `AlreadyResolved`, `NothingToClaim`, `WrongKind`, `BadOracleParams`, `OracleNotVerified`, `OracleWrongFeed`, `OracleWrongExponent`, `OracleTooEarly`, `OracleNotFirstUpdate`, `OracleTooLate`, `OracleTooUncertain`, `SelfReferral`, `BondNotClaimable`.

## 11. Specification Tables
Principles: complete sets are always 1 USDC; no instruction creates shares without collateral; exits are never blocked by pause; resolution is set once.

| Functionality | Restriction | Event | Chain-specific adjustment |
| --- | --- | --- | --- |
| Create market | Not paused, seed >= minimum | MarketCreated | PDA derivation replaces a factory |
| Trade | Not paused, Open, before close | Trade | Slippage arg replaces deadline |
| Resolve | Creator, in window | MarketResolved | Window enforced by Clock |
| Pause | Pauser | Paused | Blocks create, buy, sell, add_liquidity only |

## 12. Deployment & Initialization (Solana Playground runbook)
1. Create an Anchor project, paste the program, build, deploy to devnet.
2. Call `initialize_config` from the upgrade-authority wallet (it is the only wallet allowed to). Set pauser to a different wallet from admin. This also creates the RefVault, so fund the deployer wallet with enough SOL for its rent. Suggested defaults: creator 50 bps, protocol 50 bps, LP 100 bps, referral share 5000, bond 5 USDC.
3. Create test markets on devnet and run the full test script (section 20).
4. When satisfied, lock the program: `solana program set-upgrade-authority <PROGRAM_ID> --final`. Do this last: after it, bugs cannot be fixed. During the hackathon you can redeploy to a fresh program id as often as needed before locking.
5. Keep enough SOL in the deployer wallet for rent (program account plus buffer). Market creators pay rent for their market, vault, and position accounts.

## 13. Upgradeability
Immutable after step 4 above. Migration story: ship a new program id and point the UI at it. Existing markets keep running on the old program until they resolve. The UI should show markets from both ids.

## 14. Key Management & Signing
- Admin: ideally a Squads multisig. Pauser: a separate hot key (can only pause).
- Creator key signs `resolve`. There is no off-chain signed message in v1, so no replay surface. Blink transactions are built server-side but unsigned; the trader signs and the program checks the signer.

## 15. Security Considerations (Solana)
| Vulnerability | Applicable? | Mitigation |
| --- | --- | --- |
| Missing signer check | Yes | `Signer<'info>` on every authority; creator/admin/pauser verified by `has_one` or explicit constraint |
| Missing owner / account substitution | Yes | Typed `Account<'info, T>`; vault and ATA validated by seeds, mint, and authority constraints |
| Wrong mint | Yes | Every token account constrained to `config.usdc_mint` |
| Fake token program | Yes | `Program<'info, Token>` pins the id |
| PDA bump / seed confusion | Yes | Canonical bump stored; seeds include creator + nonce, market, owner |
| Reinitialization | Yes | `init` (never `init_if_needed` on Market or Config); `init_if_needed` only for Position with owner constraint |
| Type cosplay | Yes | Anchor discriminators |
| Arithmetic overflow, rounding drift | Yes | `checked_*`, u128 intermediates, ceil on protocol-favoring side, fuzz S1 to S3 |
| Sandwich / MEV | Yes | `min_shares_out`, `max_shares_in`; market close checked on-chain |
| Pool manipulation, first-depositor | Yes | Minimum seed, permanently locked LP units, reserves never zero |
| Duplicate mutable accounts | Yes | Distinct-account constraints where two Position accounts could alias |
| Account closing / revival | Yes | Only `close_position` closes, and only when empty |
| Token-2022 extensions | N/A | Mint pinned to legacy SPL USDC |
| Clock manipulation | Low | Used only for close and deadline windows, with minute-level tolerance |
| Compute budget | Low | No loops over user data |
| Centralization | Yes | Admin and pauser limited per section 16; no fund control |
| External: USDC freeze | Yes | Documented, no mitigation in v1 |
| Fake or unverified price update | Yes (Price) | `Account<PriceUpdateV2>` owner check, `verification_level == Full`, exact `feed_id` match (rules O1, O2) |
| Cherry-picking an oracle price | Yes (Price) | Only the first update at or after close counts (O3), inside a short window (O4) |
| Oracle exponent or scale mismatch | Yes (Price) | Stored `expo` must equal the update's exponent (O5); threshold stored already scaled |
| Wide confidence interval | Yes (Price) | Reject if `conf * 10000 > abs(price) * max_conf_bps`; threshold inside the band resolves INVALID (O6) |
| Misleading question text on a Price market | Yes | UI renders the question from the onchain oracle params, never from free text alone |
| Bond double-spend | Yes | `bond_state` one-way state machine (S9); `claim_bond` requires Claimable |
| Self-referral and sybil referral | Yes | Direct self-referral rejected (S11). A second wallet only rebates part of the protocol fee, never other users' funds |
| Referral vault drain | Yes | RefVault authority is the Config PDA; `claim_referral` pays only the signer's own `accrued`, decremented first |
| Creator stats griefing | Low | Stats changed only by create, resolve, and void paths for that creator's own markets |

## 16. Trust Model & Threat Analysis
| Actor | Worst case if malicious or compromised | Mitigation / detection |
| --- | --- | --- |
| Market creator (Manual) | Resolves the wrong way, or trades then lies. Traders in that market lose | Bond forfeited on INVALID or silence (does not cover a confident lie); onchain CreatorStats (created, resolved, invalid, voided) and their public Position shown on every market page; written criteria hash; resolve countdown; void path if silent. Price markets avoid this entirely |
| Resolver (Price markets) | Submits a bad update | Cannot: every rule in section 26 is checked onchain; the worst a resolver can do is fail to resolve, after which anyone can retry or void at the deadline |
| Pyth data providers | Publish a wrong price | Trusted dependency for Price markets only; confidence check limits damage; disclosed in the UI |
| Referrer | Earns fees on referred trades | Costs the protocol, not users: the user pays the same total fee either way |
| Admin | Raises fees on future markets (cap 2% each), redirects protocol fees on future claims | Fee caps, snapshotted fees (S6), event monitoring; cannot touch funds |
| Pauser | Freezes new trading | Exits stay open (S7), unpause by pauser; admin can replace the pauser |
| Fee recipient | Nothing beyond its accrued fees | Pull-based claims |
| Circle (USDC issuer) | Freeze the vault or a user account | External dependency, disclose in docs |

## 17. Emergency Response & Circuit Breakers
- `pause` stops create, buy, sell, add_liquidity. Resolve, claim, remove_liquidity, redeem_sets, and fee claims stay live.
- Because the program is immutable there is no emergency patch. Playbook: pause, announce, redeploy fixed program, migrate UI.

## 18. Failure Scenarios
- Creator never resolves: after `resolve_deadline`, `void_expired` makes shares worth 0.5 USDC each. LPs and traders exit via `claim`.
- Transfer CPI fails mid-instruction: whole transaction reverts, no state change.
- Pool nearly empty on one side: price approaches 0 or 1 but never reaches it; large buys return diminishing shares.
- Price market never resolves (feed outage or confidence too wide in the whole window): after `resolve_deadline`, `void_expired` pays 0.50 per share. No bond is involved.
- Creator resolves INVALID or goes silent: bond goes to the pool, so LPs are compensated and the creator pays for the failure.
- Resolver posts the update but the transaction fails: the update account is a normal account; nothing in the market changes. Retry.
- Rounding: dust stays in the vault. S1 is checked as `vault >= expected` with dust under a few units per operation.

## 19. Priorities & Tradeoffs
| ID | Decision | Tradeoff | Rejected |
| --- | --- | --- | --- |
| T1 | Internal positions, no outcome mints | Not composable with other DeFi, far less code and rent | SPL outcome mints |
| T2 | Constant-product pool | Simple, but prices lag fast news | LMSR, order book |
| T3 | Fee split three ways (creator, protocol, LP) | LPs earn from volume, so outside liquidity is plausible. More moving parts in the math | Creator and protocol only |
| T4 | Two kinds: Pyth for price questions, bonded creator for the rest | Oracle only covers questions a feed can answer. A bond limits laziness and INVALID abuse, not a confident lie | Bonded dispute game, one creator-only mode |
| T7 | Bond goes to the pool, not to the protocol | Compensates LPs and avoids a path where the admin profits from voids | Bond to protocol |
| T8 | Referral in a global vault with a self-registered account | Trader never pays rent, but one extra account type and a second vault | Per-market referral accruals |
| T9 | Price resolution accepts only the first update after close | Needs a short window and can void on outages | Any update inside a window |
| T5 | INVALID pays 0.5 per share | Not exact refund, but cheap and symmetric | Cost-basis refunds |
| T6 | Immutable | No bug fixes after lock | Multisig upgrade |

## 20. Testing Strategy
- Anchor TypeScript tests on devnet (or a local validator): create, buy YES, buy NO, sell, add and remove liquidity, resolve each outcome, void, claim, fee claims, pause behaviors.
- Negative tests: wrong signer, wrong mint, resolve too early or late, trade after close, slippage failure, fee over cap, double resolve.
- Property checks after every step in a randomized script: S1, S2, S3.
- Review: run through the section 15 table by hand, then ask Playground's assistant to review each instruction against it.

Add tests for: fee split sums to `fee_total` for random amounts; S1 including `bond_held` and the referral vault; bond paths (claim, forfeit on INVALID, forfeit on void); each oracle rule O1 to O6 with a bad update; self-referral rejected; CreatorStats counters after each outcome. Pyth tests need a mock or a real devnet update, so keep them last.

## 21. Third-party Libraries
Anchor, `anchor-spl` (token), and for Price markets `pyth-solana-receiver-sdk` (see section 26 for version and Playground notes). Off-chain: `@pythnetwork/hermes-client` and `@pythnetwork/pyth-solana-receiver`.

## 22. Monitoring & Alerting
Index the events in 10.5. Alert on: Paused, AdminProposed, fee changes, any market where vault balance < expected (S1 breach), and resolve events from creators with prior voids.

## 23. Stakeholders
You (build and deploy), the judges (demo), the creator community (resolution trust).

## 24. Client & Blink Interface (frontend contract)
Blink endpoints (hosted by the web app):
- `GET /api/actions/market/{marketPubkey}`: returns icon, title (question), description with live YES/NO prices, and action buttons: Buy YES $1/$5/$10, Buy NO $1/$5/$10, custom amount.
- `POST /api/actions/market/{marketPubkey}/buy?side=yes&amount=5`: builds an unsigned transaction (create the trader's USDC ATA if missing, then `buy` with a computed `min_shares_out` at 1% slippage) and returns it for the trader to sign.
- `actions.json` maps the app's market URLs to the Blink endpoints so shared links unfurl as Blinks. (UNVERIFIED: check the current Actions/Blinks spec and X unfurl requirements before the demo.)

Web app routes: `/` landing, `/docs/*`, `/app` markets feed, `/app/market/:pubkey` market page, `/app/create` paste a tweet URL (extract tweet_id), write question and criteria, set close time and seed.

CoinGecko: off-chain only, never used for settlement. It powers the create form's price helper (current price next to the threshold) and the market page's "current price vs threshold" line. Its key stays server-side. Settlement of Price markets uses Pyth only.

Referral links: a Blink URL carries `?ref=<wallet>`. The Blink API includes the Referrer account only if that wallet has registered; otherwise the trade proceeds with no referral.

Frontend design direction is the near-black, orange-signal system we agreed on: YES orange, NO cool grey, mono numerals, dot-grid texture, bottom-sheet trading on mobile.

## 25. Worked Example
Example A, Manual market with a referral.
1. Alice creates "Will this thread pass 10,000 likes in 48h?" (Manual) with a 50 USDC seed plus the 5 USDC bond. Market starts 50/50, `sets_outstanding = 50`, `bond_held = 5`.
2. Carol registers as a referrer and shares the Blink with `?ref=Carol`. Bob buys YES for 10 USDC. Default fees: creator 0.5%, protocol 0.5%, LP 1.0%, so `fee_total = 0.20`: creator 0.05, LP 0.10, protocol total 0.05, of which Carol gets 50% = 0.025 and the protocol keeps 0.025. Net 9.80 buys YES from the pool; the 0.10 LP part is added to both reserves.
3. After close, Alice calls `resolve(Yes)` and then `claim_bond`. Bob claims 1 USDC per YES share. Carol calls `claim_referral`.

Example B, Price market with no creator trust.
1. Dana creates "SOL above $300 at close?" as a Price market with SOL/USD feed, threshold scaled by the feed exponent, direction Above, no bond.
2. After close, any wallet fetches the first Pyth update at or after the close time, posts it, and calls `resolve_with_oracle` in the same transaction. The program checks O1 to O6, sets the outcome, and emits `OracleResolved`.

## 26. Pyth Price Markets (free read)
Cost: reading a Pyth price inside the program has no fee. The resolver pays only the normal Solana transaction fee plus temporary rent for the price update account, which they can close afterwards to get the rent back. Fetching the signed update from Hermes needs a Pyth API key. Check the plan and limits of that key before relying on it (action item). If no key is available, Price markets cannot be resolved automatically and the creator should use a Manual market instead, so nothing else in the program depends on Pyth.

Rules checked by `resolve_with_oracle` (all must pass):
- O1 The update account is owned by the Pyth receiver program and its `verification_level` is Full.
- O2 The update's `feed_id` equals `market.feed_id`.
- O3 `prev_publish_time < close_ts <= publish_time`, so it is the first update at or after close. (UNVERIFIED: confirm in the SDK source that `prev_publish_time` is the previous update for the same feed.)
- O4 `publish_time <= close_ts + oracle_window_secs`.
- O5 `update.exponent == market.expo`.
- O6 `conf * 10000 <= abs(price) * max_conf_bps`, else revert. If `abs(price - threshold) <= conf` the outcome is INVALID. Otherwise Above resolves YES when `price > threshold`, Below resolves YES when `price < threshold`, and the other side wins.

Client flow (resolver): fetch the Hermes update for timestamp `close_ts`, post it with `@pythnetwork/pyth-solana-receiver`, then call `resolve_with_oracle` with that update account in the same transaction.

Dependency notes (UNVERIFIED, check before building):
- `pyth-solana-receiver-sdk` 1.2.0 pairs with Anchor 0.32.1, and 2.0.0 with Anchor 1.0. The `pro-compatible` feature is available from 1.2.0.
- Solana Playground may only allow a limited set of crates. If this crate does not compile there, use the fallback below.

Fallback manual parse (only if the crate is unavailable). Check the account owner equals the Pyth receiver program id, then read the 8-byte discriminator, 32-byte write authority, then the verification level (Borsh enum: `Partial` is tag 0 plus one byte, `Full` is tag 1 with no payload), then `feed_id` [32], `price` i64, `conf` u64, `exponent` i32, `publish_time` i64, `prev_publish_time` i64, `ema_price` i64, `ema_conf` u64, and `posted_slot` u64, all little-endian. Confirm this layout against the SDK source on docs.rs before using it, since a wrong offset would read a wrong price.
