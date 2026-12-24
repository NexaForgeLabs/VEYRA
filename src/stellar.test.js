import { test } from "node:test"; import assert from "node:assert/strict";
import { isValidPublicKey, parseFederationAddress, redactSensitive, trustlineStatus, scanAccountAssets, resolveFederation, offRampDemoUrl, USDC_TESTNET } from "./stellar.js";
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
test("scanAccountAssets flags fake-USDC trustlines on Horizon accounts while approving verified Testnet USDC", () => {
  const clean = scanAccountAssets({
    balances: [
      { asset_type: "native", balance: "99.5" },
      { asset_code: "USDC", asset_issuer: USDC_TESTNET.issuer, balance: "42.0", limit: "1000" },
    ],
  });
  assert.equal(clean.hasFakeUsdc, false);
  assert.deepEqual(clean.warnings, []);

  const poisoned = scanAccountAssets({
    balances: [
      { asset_type: "native", balance: "10.0" },
      { asset_code: "USDC", asset_issuer: "GBBD47FAKE0000000000000000000000000000000000000000LFLA5", balance: "500.0" },
    ],
  });
  assert.equal(poisoned.hasFakeUsdc, true);
  assert.equal(poisoned.warnings.length, 1);
  assert.match(poisoned.warnings[0], /Fake-USDC warning/);
});
