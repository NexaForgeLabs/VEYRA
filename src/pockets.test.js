import { test } from "node:test";
import assert from "node:assert/strict";
import { createPocket, deposit, withdraw, canWithdraw, progress, roundUpSaving } from "./pockets.js";

test("goal pocket locks until target met or lock expires", () => {
  const p = createPocket({ id: "rent", name: "Rent", target: 100n, lockUntil: 1000 });
  deposit(p, 50n);
  assert.equal(canWithdraw(p, 10n, 500).reason, "locked");
  deposit(p, 50n); // target met
  assert.equal(canWithdraw(p, 10n, 500).ok, true);
  assert.equal(progress(p), 1);
});

test("allowance cap resets each period", () => {
  const p = createPocket({ id: "mum", name: "Mum", kind: "allowance", capPerPeriod: 30n, periodSeconds: 604800 });
  deposit(p, 100n);
  withdraw(p, 30n, 0);
  assert.equal(canWithdraw(p, 1n, 100).reason, "cap_exceeded");
  withdraw(p, 30n, 604800);
  assert.equal(p.balance, 40n);
});

test("round-up saving", () => {
  assert.equal(roundUpSaving(12_300_000n), 7_700_000n);
  assert.equal(roundUpSaving(20_000_000n), 0n);
});

import { weeklyNeeded, EMERGENCY_WAIT_SECONDS, requestEmergencyUnlock, cancelEmergencyUnlock, emergencyUnlockReady, certificateReady, POCKET_TEMPLATES } from "./pockets.js";

test("save helper spreads remaining over weeks, rounding up", () => {
  const p = createPocket({ id: "r", name: "Rent", target: 600n });
  deposit(p, 420n);
  assert.equal(weeklyNeeded(p, 4 * 604800, 0), 45n);
  deposit(p, 180n);
  assert.equal(weeklyNeeded(p, 4 * 604800, 0), 0n);
});

test("emergency unlock waits 24h and can be cancelled", () => {
  const p = createPocket({ id: "e", name: "Emergency", target: 100n, lockUntil: 999999 });
  deposit(p, 50n);
  requestEmergencyUnlock(p, 1000);
  assert.equal(emergencyUnlockReady(p, 1000 + 3600), false);
  assert.equal(emergencyUnlockReady(p, 1000 + 24 * 3600), true);
  cancelEmergencyUnlock(p);
  assert.equal(emergencyUnlockReady(p, 1000 + 48 * 3600), false);
});

test("locked goal opens only after the 24h emergency wait", () => {
  const p = createPocket({ id: "e2", name: "Emergency", target: 100n, lockUntil: 999999 });
  deposit(p, 50n);
  assert.equal(canWithdraw(p, 10n, 1000).reason, "locked");
  requestEmergencyUnlock(p, 1000);
  assert.equal(canWithdraw(p, 10n, 1000 + EMERGENCY_WAIT_SECONDS - 1).reason, "locked");
  assert.equal(canWithdraw(p, 10n, 1000 + EMERGENCY_WAIT_SECONDS).ok, true);
  assert.equal(withdraw(p, 10n, 1000 + EMERGENCY_WAIT_SECONDS).balance, 40n);
  // The unlock stays open until the owner cancels it.
  assert.equal(canWithdraw(p, 10n, 1000 + EMERGENCY_WAIT_SECONDS + 1).ok, true);
  cancelEmergencyUnlock(p);
  assert.equal(canWithdraw(p, 10n, 1000 + 4 * EMERGENCY_WAIT_SECONDS).reason, "locked");
});

test("cancelled emergency unlock keeps the goal locked", () => {
  const p = createPocket({ id: "e3", name: "Emergency", target: 100n, lockUntil: 999999 });
  deposit(p, 50n);
  requestEmergencyUnlock(p, 1000);
  cancelEmergencyUnlock(p);
  assert.equal(canWithdraw(p, 10n, 1000 + 2 * EMERGENCY_WAIT_SECONDS).reason, "locked");
  assert.throws(() => withdraw(p, 10n, 1000 + 2 * EMERGENCY_WAIT_SECONDS), /locked/);
});

test("emergency unlock is goal-only and unneeded once the target is met", () => {
  const allowance = createPocket({ id: "a", name: "Mum", kind: "allowance", capPerPeriod: 30n, periodSeconds: 604800 });
  deposit(allowance, 100n);
  assert.throws(() => requestEmergencyUnlock(allowance, 0), /goal/);
  assert.equal(canWithdraw(allowance, 30n, 0).ok, true);
  const free = createPocket({ id: "f", name: "Free", kind: "free" });
  deposit(free, 10n);
  assert.throws(() => requestEmergencyUnlock(free, 0), /goal/);
  assert.equal(canWithdraw(free, 10n, 0).ok, true);
  const done = createPocket({ id: "g", name: "Done", target: 10n, lockUntil: 999999 });
  deposit(done, 10n);
  assert.equal(canWithdraw(done, 10n, 0).ok, true);
});

test("certificate only when goal target met; templates exist", () => {
  const p = createPocket({ id: "c", name: "School", target: 100n });
  deposit(p, 99n); assert.equal(certificateReady(p), false);
  deposit(p, 1n); assert.equal(certificateReady(p), true);
  assert.ok(POCKET_TEMPLATES.length >= 4);
});

import { createSessionKey, sessionKeySpend, revokeSessionKey, initiateRecovery, cancelRecovery, recoveryReady, swapPreview, classifyAsset } from "./pockets.js";
test("session key caps, expires, revokes", () => {
  const k = createSessionKey({ id: "s1", label: "Auto-save", cap: 100n, expiresAt: 1000 });
  assert.equal(sessionKeySpend(k, 60n, 10).ok, true);
  assert.equal(sessionKeySpend(k, 50n, 10).reason, "cap_exceeded");
  assert.equal(sessionKeySpend(k, 10n, 1000).reason, "expired");
  revokeSessionKey(k); assert.equal(sessionKeySpend(k, 1n, 10).reason, "revoked");
});
test("guardian recovery timelock and cancel", () => {
  const s = {}; initiateRecovery(s, "Mama", 0);
  assert.equal(recoveryReady(s, 3600), false);
  assert.equal(recoveryReady(s, 3 * 24 * 3600), true);
  cancelRecovery(s); assert.equal(recoveryReady(s, 99 * 24 * 3600), false);
});
test("swap preview and asset classification", () => {
  const q = swapPreview({ amountIn: 100, rate: 0.12 });
  assert.ok(q.minReceived < q.amountOut && q.fee > 0);
  assert.equal(classifyAsset("XLM", null), "native");
  assert.equal(classifyAsset("USDC", "GFAKE"), "unverified-lookalike");
});
