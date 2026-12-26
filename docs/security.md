# Security model

- Non-custodial: keys generated and encrypted on-device (Web Crypto AES-GCM,
  PBKDF2 from user password). No server ever sees a secret key or seed phrase.
- Pocket locks and allowance caps are enforced by the Soroban vault contract.
  A locked goal only opens early through the owner-requested emergency unlock,
  which waits 24 hours and can be cancelled during the wait.
  The web app mirrors the rules for UX only; it cannot override the contract.
- No secret, signed XDR or password is ever logged or sent to analytics.
  Error messages pass through a redaction helper before display.
- Testnet only until the vault is audited. Mainnet launch is gated on audit.
