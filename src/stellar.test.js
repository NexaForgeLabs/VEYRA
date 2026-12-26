import { test } from "node:test"; import assert from "node:assert/strict";
import { isValidPublicKey, parseFederationAddress, redactSensitive, trustlineStatus, resolveFederation, offRampDemoUrl, USDC_TESTNET } from "./stellar.js";
const G = "G" + "A".repeat(55);
test("keys + federation parse", () => { assert.equal(isValidPublicKey(G), true); assert.equal(isValidPublicKey("S"+"A".repeat(55)), false);
  assert.deepEqual(parseFederationAddress("tee*veyra.app"), { name: "tee", domain: "veyra.app" }); assert.equal(parseFederationAddress("nope"), null); });
test("redaction masks secrets", () => { const s = redactSensitive("key S"+"B".repeat(55)+" password=hunter2"); assert.ok(!s.includes("hunter2")); assert.ok(s.includes("[redacted]")); });
test("trustline status", () => { const a = { balances: [{ asset_type: "native", balance: "100.0" }, { asset_code: "USDC", asset_issuer: USDC_TESTNET.issuer, balance: "5", limit: "1000", is_authorized: true }] };
  assert.deepEqual(trustlineStatus(a), { xlm: "100.0", asset: "5", hasTrustline: true, authorized: true, limit: "1000" });
  assert.equal(trustlineStatus({ balances: [] }).hasTrustline, false); });
test("federation resolve mocked", async () => { const f = async u => u.includes("stellar.toml")
  ? { ok: true, text: async () => 'FEDERATION_SERVER="https://fed.example/federation"' }
  : { ok: true, json: async () => ({ account_id: G, memo_type: "text", memo: "rent" }) };
  assert.equal((await resolveFederation("tee*example.com", f)).accountId, G); });
test("offramp demo url", () => assert.ok(offRampDemoUrl({ amount: "25" }).includes("amount=25")));

import { pocketTopUpUri, SEP7_MEMO_MAX_BYTES } from "./stellar.js";
test("sep-7 pocket top-up uri pins destination, asset, amount and pocket memo", () => {
  assert.equal(pocketTopUpUri({ destination: G, pocketId: "rent", amount: 10 }),
    `web+stellar:pay?destination=${G}&amount=10&asset_code=USDC&asset_issuer=${USDC_TESTNET.issuer}&memo=rent&memo_type=text`);
  const q = new URL(pocketTopUpUri({ destination: G, pocketId: "Mum's allowance", amount: "12.5" })).searchParams;
  assert.equal(q.get("memo"), "Mum's allowance"); assert.equal(q.get("memo_type"), "text"); assert.equal(q.get("amount"), "12.5");
  assert.equal(SEP7_MEMO_MAX_BYTES, 28);
});
test("sep-7 omits amount when open, and issuer for native XLM", () => {
  const q = new URL(pocketTopUpUri({ destination: G, pocketId: "rent" })).searchParams;
  assert.equal(q.has("amount"), false); assert.equal(q.get("asset_code"), "USDC"); assert.equal(q.get("asset_issuer"), USDC_TESTNET.issuer);
  const xlm = new URL(pocketTopUpUri({ destination: G, pocketId: "rent", asset: { code: "xlm" } })).searchParams;
  assert.equal(xlm.get("asset_code"), "XLM"); assert.equal(xlm.has("asset_issuer"), false);
});
test("sep-7 rejects secret keys, empty or oversized memos, bad amounts and bad assets", () => {
  assert.throws(() => pocketTopUpUri({ destination: "S" + "A".repeat(55), pocketId: "rent" }), /public key/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "  " }), /pocket id/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "x".repeat(29) }), /28-byte memo/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "é".repeat(15) }), /28-byte memo/);
  assert.ok(pocketTopUpUri({ destination: G, pocketId: "é".repeat(14) })); // 28 bytes exactly fits
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "rent", amount: 0 }), /positive/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "rent", amount: -5 }), /positive/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "rent", amount: "abc" }), /positive/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "rent", asset: { code: "US DOLLAR", issuer: USDC_TESTNET.issuer } }), /asset code/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "rent", asset: { code: "USDC" } }), /asset issuer/);
  assert.throws(() => pocketTopUpUri({ destination: G, pocketId: "rent", asset: { code: "USDC", issuer: "S" + "A".repeat(55) } }), /asset issuer/);
});
