# VEYRA

<img src="assets/veyra-logo.jpg" alt="VEYRA" width="180">

**Save with intention. Spend with freedom.**

VEYRA is a non-custodial Stellar wallet built around how people in Nigeria
and across Africa already save: the piggy bank, ajo/esusu circles,
and family allowances. Instead of one balance you can accidentally spend,
VEYRA splits money into named **goal pockets** (rent, school fees, data,
emergency), **allowance pockets** you fund for family or team members with
weekly caps, and a free-spend pocket — all enforced by a Soroban vault
contract, not by willpower.

> Status: early MVP, Stellar testnet only. Do not use with real funds yet.

## Why VEYRA is different

| | General browser wallet (e.g. Nyx) | Keygate | **VEYRA** |
|---|---|---|---|
| Core job | Hold, send, swap any asset | Capability-based access control for apps/agents | Goal savings + allowances for people |
| Balance model | One balance | Policy-guarded signing | Named pockets with locks, targets, caps |
| Audience | Crypto users | Developers / agents | Families, savers, small teams |
| Cash-out | Manual | N/A | SEP-24 anchor off-ramp built into the flow (roadmap) |

## Features (MVP)

- Create goal pockets with target amount, target date and optional lock-until date
- Deposit USDC/XLM into a pocket; withdraw only when unlocked or target met
- Allowance pockets: fund a recipient with a per-period cap they can draw against
- Live testnet demo: Horizon balance + USDC trustline check, Friendbot funding
- Round-up savings, federation (`name*domain`) resolution, SEP-24 off-ramp preview
- Plain-language savings layer: pocket templates (rent/school/business/emergency),
  weekly save helper with streak, add-only family support links, 24-hour
  cancelable emergency unlock, downloadable goal certificates
- Contacts (send to people, fee shown before confirm), SEP-7 receive and pocket
  top-up links (memo-tagged, with QR codes),
  real device passkey create/sign (WebAuthn), session keys with cap/expiry/revoke,
  guardian recovery with 3-day cancelable timelock, inactivity lock, swap preview
  with minimum-received, verified-asset issuer checks (Veil-inspired, adapted;
  on-chain __check_auth enforcement stated honestly as roadmap in-app), enforced-vs-not-yet notes and plain FAQ
- Multi-page SPA (hash routing): Home, Dashboard, Pockets, Send, Receive,
  Activity, Settings/Security and Learn — each its own animated view with
  page transitions, staggered cards, confetti, phone tilt and bottom nav
- Error redaction (secrets never shown), PWA manifest + service worker
- Soroban vault contract with goal locks + allowance caps (unit-tested)

## Live demo

Live: https://veyra-stellar.vercel.app — installable PWA, testnet only.
Mirror: https://nexaforgelabs.github.io/VEYRA/

## On-chain proof (Stellar testnet, deployed 2026-12-17)

- Vault contract: `CB3CVFYNYLEHBIOZUSSHEN7YYQMCKRNNHYPZ4O6CNUSF42OTWTETTDFW`
- Explorer: https://stellar.expert/explorer/testnet/contract/CB3CVFYNYLEHBIOZUSSHEN7YYQMCKRNNHYPZ4O6CNUSF42OTWTETTDFW
- Wasm upload tx: `28dac59c1bbfec25d305f175e7f7e86488b12d12398109abe478aa6e39242ffa` (12,481 bytes, hash `d3b55850f3c74ab1411392da56b836c9ce3e72a353cd6f9e15e2b2e89e14941e`)
- Contract create tx: `3005b74a0f55dfdf9ee21f1a2f6d10a91b57a8c11bb7a250499aacdcf30bb201`
- Proven live: demo goal pocket created (`be840387879ed3d1d82eda8f8dbd2a533a2897b31be9e6ad1f8c00c9bd825757`) and deposit returned balance 50 (`bf589a65931983d3838481a89277e66e1a52c415b766f61435779c0995eebd6b`)
- Machine-readable record: `testnet.json`

## Roadmap

- SEP-24 anchor deposit/withdrawal (NGN off-ramp) inside the pocket flow
- Ajo circle pockets: rotating group savings with on-chain payout order
- Scheduled auto-save rules and round-ups from incoming payments
- Federation addresses (`name*veyra...`) and contact book
- Soroban vault audit + mainnet launch

## Layout

```
contracts/veyra/   Soroban vault: pockets, locks, allowances
src/                    Web app (PWA) + pocket logic
docs/                   Architecture, security model, Wave backlog
```

## Development

```bash
npm install
npm test          # pocket logic unit tests
npm run dev       # local web app
```

Contract (requires Rust + stellar CLI):

```bash
cd contracts/veyra
cargo test
stellar contract build
```

## Security

VEYRA is non-custodial: private keys never leave the device. Pocket locks and
allowance caps are enforced by the Soroban vault contract; the web app cannot
override them. See `docs/security.md`. This is unaudited testnet software.

## Contributing

Issues labelled `Stellar Wave` are scoped for Drips Wave contributors:
one issue, one PR, `Closes #<issue>` in the PR body, CI green.
See `CONTRIBUTING.md`.

MIT © VEYRA
