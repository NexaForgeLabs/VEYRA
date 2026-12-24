import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  VERIFIED_ASSETS,
  USDC_TESTNET_ISSUER,
  USDC_MAINNET_ISSUER,
  EURC_TESTNET_ISSUER,
  normalizeHomoglyphs,
  isUsdcLookalikeCode,
  parseAssetQuery,
  inspectAsset,
  classifyAsset,
  searchVerifiedAssets,
} from "./assets.js";

test("verified asset catalog recognizes native XLM, Testnet USDC, Testnet EURC, and Circle reference USDC", () => {
  assert.ok(VERIFIED_ASSETS.length >= 4);
  const xlm = inspectAsset("XLM", null);
  assert.equal(xlm.status, "native");
  assert.equal(xlm.isFakeUsdc, false);
  assert.equal(xlm.warning, null);

  const testnetUsdc = inspectAsset("usdc", USDC_TESTNET_ISSUER);
  assert.equal(testnetUsdc.status, "verified");
  assert.equal(testnetUsdc.isFakeUsdc, false);
  assert.equal(testnetUsdc.matchedAsset.network, "testnet");

  const mainnetUsdc = inspectAsset("USDC", USDC_MAINNET_ISSUER);
  assert.equal(mainnetUsdc.status, "verified");
  assert.equal(classifyAsset("USDC", USDC_MAINNET_ISSUER), "verified");
  assert.equal(classifyAsset("EURC", EURC_TESTNET_ISSUER), "verified");
});

test("detects fake-USDC wrong issuers, missing issuers, and vanity prefix/suffix spoofs", () => {
  const wrong = inspectAsset("USDC", "GFAKEISSUER000000000000000000000000000000000000000000000");
  assert.equal(wrong.status, "unverified-lookalike");
  assert.equal(wrong.isFakeUsdc, true);
  assert.equal(wrong.vanitySpoof, false);
  assert.match(wrong.warning, /Fake-USDC warning/);

  const missing = inspectAsset("USDC", "");
  assert.equal(missing.status, "unverified-lookalike");
  assert.equal(missing.isFakeUsdc, true);

  const vanity = inspectAsset("USDC", "GBBD4700000000000000000000000000000000000000000000LFLA5");
  assert.equal(vanity.status, "unverified-lookalike");
  assert.equal(vanity.isFakeUsdc, true);
  assert.equal(vanity.vanitySpoof, true);
  assert.match(vanity.warning, /vanity prefix\/suffix spoof detected/);
});

test("detects Unicode homoglyph, wrapper, and typosquat fake-USDC lookalikes and issued fake-XLM", () => {
  for (const spoof of ["U\u0405DC", "USD\u0421", "US\u200BDC", "USDC1", "fUSDC", "tUSDC", "USCD", "USDC.e"]) {
    assert.equal(isUsdcLookalikeCode(spoof), true, spoof);
    const res = inspectAsset(spoof, USDC_TESTNET_ISSUER);
    assert.equal(res.status, "unverified-lookalike", spoof);
    assert.equal(res.isFakeUsdc, true, spoof);
  }
  assert.equal(normalizeHomoglyphs("U\u0405D\u0421"), "USDC");

  const fakeXlm = inspectAsset("XLM", "GFAKEISSUER000000000000000000000000000000000000000000000");
  assert.equal(fakeXlm.status, "unverified-lookalike");
  assert.match(fakeXlm.warning, /Fake-XLM warning/);

  const custom = inspectAsset("NGNT", "GCUSTOM0000000000000000000000000000000000000000000000000");
  assert.equal(custom.status, "unlisted");
  assert.equal(custom.isFakeUsdc, false);
});

test("searchVerifiedAssets filters by code, domain, issuer, network, and inspects CODE:ISSUER pairs", () => {
  assert.equal(searchVerifiedAssets("circle", { network: "testnet" }).matches.length, 2);
  assert.equal(searchVerifiedAssets("GBBD47", { network: "testnet" }).matches[0].code, "USDC");
  assert.equal(searchVerifiedAssets("lumens").matches[0].code, "XLM");

  const badPair = searchVerifiedAssets("USDC:GFAKE00000000000000000000000000000000000000000000000000", { network: "testnet" });
  assert.ok(badPair.matches.some(a => a.code === "USDC"));
  assert.ok(badPair.inspected?.isFakeUsdc);
  assert.deepEqual(parseAssetQuery("USDC:GBBD47"), { query: "USDC:GBBD47", code: "USDC", issuer: "GBBD47" });
});

test("never echoes or logs Stellar secret keys if pasted into issuer or search inputs, and web UI wires search + alert", () => {
  const secret = "S" + "A".repeat(55);
  const res = inspectAsset("USDC", secret);
  assert.ok(!res.warning.includes(secret));
  assert.ok(!JSON.stringify(res).includes(secret));
  assert.ok(!JSON.stringify(searchVerifiedAssets(`USDC:${secret}`)).includes(secret));

  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.ok(html.includes('id="assetSearch"'));
  assert.ok(html.includes('id="assetWarn" role="alert"'));
  assert.ok(html.includes("Fake-USDC warning"));
});
