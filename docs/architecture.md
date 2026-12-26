# Architecture

- `contracts/veyra` — Soroban contract: pockets (goal/allowance/free),
  locks, per-period caps. Source of truth for balances and rules.
- `src/pockets.js` — pure pocket logic mirrored in the web app, unit-tested.
- `src/statement.js` — pocket statement CSV export (pure, unit-tested), downloaded from the pocket detail view.
- `src/index.html` / `src/server.js` — PWA shell (low-data first).
- Roadmap: SAC token transfer wiring, SEP-24 anchor flows, ajo circles,
  federation, scheduled auto-save. Each is a scoped Wave issue.
