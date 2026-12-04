# TweetMarket: Solana Playground Build Steps (v1.1)

Open https://beta.solpg.io, create a new **Anchor (Rust)** project named `tweet_market`, and connect a devnet wallet. Work one step at a time. After each step: **Build**, fix errors with the assistant, then bring the code back to me and I review it against `contracts/TweetMarket-design.md` before you move on.

Opener prompt (paste the design doc after it):

> I am building a Solana Anchor program called tweet_market. Follow this design doc exactly. Do not add features. Use checked math, legacy SPL Token only, and Anchor account constraints for every check. I will give you one step at a time. [paste contracts/TweetMarket-design.md]

Tiers: A = steps 1 to 6 (core, ship this first). B = step 7. C = step 8. D = step 9. Cut from the bottom if time runs out. The program should be deployable to devnet after every tier.

---

## Step 1: State, errors, events
> Step 1 only. Create the account structs Config, Market, Position, Referrer, CreatorStats (section 10.1), the error enum (10.6), and the events (10.5). Include every field listed, even those used only by later steps. Add explicit space constants. No instructions yet.

Check: seeds match; Market has kind, bond, oracle fields; fee fields are snapshots; CreatorStats and Referrer exist.

## Step 2: Admin instructions
> Step 2 only. Add initialize_config (signer must equal the program upgrade authority via ProgramData; creates Config and the RefVault token account), propose_admin, accept_admin, set_pauser, set_fee_recipient, set_fees, set_bond, pause, unpause. Enforce the fee caps in 10.2.

Check: init cannot run twice or from a random wallet; pauser can only toggle `paused`.

## Step 3: create_market (Manual only for now)
> Step 3 only. Add create_market per 10.3 for kind Manual: init Market, Vault, the creator's Position, and CreatorStats (init_if_needed, increment created). Transfer the seed plus the bond into the vault. Set reserves, sets_outstanding, lp_supply, bond_held, bond_state = Held. Snapshot all fee fields. Reject kind Price for now.

Check: vault mint equals config.usdc_mint; `sets_outstanding == seed`; `bond_held == bond_amount`.

## Step 4: buy and sell with the full fee split
> Step 4 only. Add buy and sell using the exact math in 10.4, including the three-way fee split, the LP part added to both reserves, and an optional Referrer account (reject if the referrer wallet equals the trader). For now accept the Referrer account but credit referral = 0 (referral payout comes in step 9). Add a private math module.

Check: `usdc_in == net + fee_total`; S2 holds after every trade; reserves never zero.

## Step 5: liquidity and redeem
> Step 5 only. Add add_liquidity, remove_liquidity, redeem_sets exactly as in 10.3 and 10.4. remove_liquidity and redeem_sets must work when paused and after resolution.

## Step 6: resolve, void, claim, fees
> Step 6 only. Add resolve (Manual markets, creator only, in window, once; INVALID forfeits the bond into the pool per 10.4 and increments invalid; YES or NO sets bond_state = Claimable and increments resolved), void_expired (anyone, after deadline; Manual forfeits the bond and increments voided), claim, claim_creator_fees, claim_protocol_fees, close_position.

Check: S9 (bond paid or forfeited once). `claim` zeroes shares before the transfer. CreatorStats updated on every path.

Deploy to devnet here and test. Tier A is done.

## Step 7: claim_bond (Tier B)
> Step 7 only. Add claim_bond (creator only, bond_state must be Claimable; pays bond_held from the vault, sets bond_state = Paid, bond_held = 0). Add a test that an INVALID resolve and a void both forfeit the bond into the pool.

## Step 8: Pyth price markets (Tier C)
Do this only after checking the dependency question in section 26 of the design doc.
> Step 8 only. First add the dependency `pyth-solana-receiver-sdk` and tell me if it builds. If it does: extend create_market to accept kind Price with feed_id, threshold, expo, direction, oracle_window_secs, max_conf_bps (no bond for Price), and add resolve_with_oracle implementing rules O1 to O6 in section 26. If it does not build, stop and tell me the exact error.

Check: Price markets reject `resolve`; Manual markets reject `resolve_with_oracle`; all six rules are enforced with distinct errors; INVALID when the threshold is inside the confidence band.

## Step 9: referral (Tier D)
> Step 9 only. Add register_referrer and claim_referral. In buy and sell, when a valid registered Referrer account is passed, move the referral part of the protocol fee to the RefVault and add it to Referrer.accrued. Keep S10 and S11.

## Step 10: tests
> Write a TypeScript Anchor test script covering every instruction, each failure listed in section 20, and after every step assert: vault balance equals sets_outstanding plus accrued fees plus bond_held, and RefVault balance equals the sum of Referrer.accrued.

## Step 11: security pass
> Review this program instruction by instruction against the table in section 15 of the design doc. For each row list the exact code that mitigates it, or the gap. Do not rewrite code, only report.

Bring me the report and I will triage it with you.

## Step 12: devnet run, then lock
1. Deploy to devnet, run `initialize_config` (pauser must be a different wallet from admin). Suggested defaults: creator 50 bps, protocol 50 bps, LP 100 bps, referral share 5000, bond 5 USDC.
2. Run the full test script and create two or three demo markets (one Manual, one Price if Tier C shipped).
3. Send me the program id and the market addresses. I will wire the frontend to the real program.
4. Only when everything passes: `solana program set-upgrade-authority <PROGRAM_ID> --final`.
