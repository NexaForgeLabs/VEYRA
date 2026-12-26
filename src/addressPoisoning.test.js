import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkRecipientPoisoning,
  splitAddressForDiff,
  commonPrefixLength,
  commonSuffixLength,
  hammingDistance,
} from "./addressPoisoning.js";
import { checkRecipientPoisoning as checkFromStellar } from "./stellar.js";

const LEGIT_MAMA = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7";
// Poisoned vanity address sharing first 6 chars ('GAAZI4') and last 5 chars ('CCWN7'), different middle
const POISON_MAMA = "GAAZI4BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBCCWN7";
// Near-duplicate with 2 characters swapped in the middle
const TYPO_MAMA = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKZCCWN2";
// Completely unrelated valid Stellar address
const OTHER_ADDR = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
// Long prefix match (9 chars) with different suffix
const LONG_PREFIX = "GAAZI4TCR77777777777777777777777777777777777777777777777";
// Long suffix match (8 chars) with different prefix
const LONG_SUFFIX = "G77777777777777777777777777777777777777777777777NVKOCCWN7".slice(0, 56);
// Secret key (must never be accepted or leaked)
const SECRET_KEY = "S" + "B".repeat(55);

test("re-exports checkRecipientPoisoning from stellar.js", () => {
  assert.equal(checkFromStellar, checkRecipientPoisoning);
});

test("flags classic prefix+suffix address poisoning with high severity", () => {
  const res = checkRecipientPoisoning(POISON_MAMA, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(res.valid, true);
  assert.equal(res.warning, true);
  assert.equal(res.exactMatch, false);
  assert.equal(res.severity, "high");
  assert.equal(res.matches.length, 1);
  assert.equal(res.matches[0].label, "Mama");
  assert.equal(res.matches[0].reason, "prefix-and-suffix-lookalike");
  assert.ok(res.matches[0].prefixMatch >= 6);
  assert.ok(res.matches[0].suffixMatch >= 5);
  assert.ok(res.summary.includes("Mama"));
});

test("exact match for saved contact is safe and not flagged", () => {
  const res = checkRecipientPoisoning(LEGIT_MAMA, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(res.valid, true);
  assert.equal(res.warning, false);
  assert.equal(res.exactMatch, true);
  assert.equal(res.severity, "none");
  assert.equal(res.matchedContact, "Mama");
  assert.equal(res.matches.length, 0);
});

test("unrelated valid Stellar address produces no poisoning warning", () => {
  const res = checkRecipientPoisoning(OTHER_ADDR, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(res.valid, true);
  assert.equal(res.warning, false);
  assert.equal(res.exactMatch, false);
  assert.equal(res.severity, "none");
  assert.equal(res.matches.length, 0);
});

test("flags near-duplicate address differing by only a few characters", () => {
  assert.equal(hammingDistance(LEGIT_MAMA, TYPO_MAMA), 2);
  const res = checkRecipientPoisoning(TYPO_MAMA, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(res.warning, true);
  assert.equal(res.severity, "high");
  assert.equal(res.matches[0].hammingDistance, 2);
});

test("flags long-prefix and long-suffix lookalikes with medium severity", () => {
  const preRes = checkRecipientPoisoning(LONG_PREFIX, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(preRes.warning, true);
  assert.equal(preRes.severity, "medium");
  assert.equal(preRes.matches[0].reason, "long-prefix-lookalike");

  const sufAddr = "G77777777777777777777777777777777777777777777777VKOCCWN7";
  assert.equal(sufAddr.length, 56);
  const sufRes = checkRecipientPoisoning(sufAddr, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(sufRes.warning, true);
  assert.equal(sufRes.severity, "medium");
  assert.equal(sufRes.matches[0].reason, "long-suffix-lookalike");
});

test("escalates to dust-lookalike high severity when recent dust tx came from candidate", () => {
  const res = checkRecipientPoisoning(
    LONG_PREFIX,
    [{ name: "Mama", addr: LEGIT_MAMA }],
    { recentTxs: [{ from: LONG_PREFIX, amount: 0.00001 }] }
  );
  assert.equal(res.warning, true);
  assert.equal(res.severity, "high");
  assert.equal(res.matches[0].reason, "dust-lookalike");
  assert.ok(res.summary.includes("dust"));
});

test("rejects Stellar secret key without leaking it", () => {
  const res = checkRecipientPoisoning(SECRET_KEY, [{ name: "Mama", addr: LEGIT_MAMA }]);
  assert.equal(res.valid, false);
  assert.equal(res.warning, true);
  assert.equal(res.severity, "high");
  assert.equal(res.recipient, null);
  assert.ok(!JSON.stringify(res).includes(SECRET_KEY));
});

test("handles invalid address inputs and string-only known list gracefully", () => {
  const invalid = checkRecipientPoisoning("not-a-key", [LEGIT_MAMA]);
  assert.equal(invalid.valid, false);
  assert.equal(invalid.warning, false);

  const fromStrings = checkRecipientPoisoning(POISON_MAMA, [LEGIT_MAMA, "bad-entry"]);
  assert.equal(fromStrings.warning, true);
  assert.equal(fromStrings.matches[0].label, null);
});

test("splitAddressForDiff preserves full address across prefix, middle, and suffix", () => {
  const parts = splitAddressForDiff(POISON_MAMA, commonPrefixLength(POISON_MAMA, LEGIT_MAMA), commonSuffixLength(POISON_MAMA, LEGIT_MAMA));
  assert.equal(parts.prefix + parts.middle + parts.suffix, POISON_MAMA);
  assert.equal(parts.prefix, "GAAZI4");
  assert.equal(parts.suffix, "CCWN7");
});
