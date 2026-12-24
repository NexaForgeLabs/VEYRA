import { test } from "node:test";
import assert from "node:assert/strict";
import { createPocket, deposit, withdraw, STROOPS } from "./pockets.js";
import { rankGoalTargets, computeSweepableSources, suggestSweep, applySweep } from "./sweep.js";

test("suggestSweep combines spend round-ups and capped free-pocket surplus above safety buffer", () => {
  const rent = createPocket({ id: "rent", name: "Rent", kind: "goal", target: 500n * STROOPS, lockUntil: 2000 });
  const school = createPocket({ id: "school", name: "School", kind: "goal", target: 300n * STROOPS, lockUntil: 5000 });
  const free = createPocket({ id: "free", name: "Free spend", kind: "free" });
  deposit(rent, 490n * STROOPS); // 10 USDC remaining, earliest deadline
  deposit(school, 100n * STROOPS); // 200 USDC remaining
  deposit(free, 50n * STROOPS); // 30 USDC above 20 USDC safety buffer -> 50% maxSweep = 15 USDC

  const suggestion = suggestSweep({
    pockets: [school, rent, free],
    recentSpends: [12_300_000n * 10n, 4_500_000n * 10n], // 12.30 -> +0.70, 4.50 -> +0.50 => 1.20 USDC round-up
    safetyBuffer: 20n * STROOPS,
    maxSweepBps: 5_000,
    nowSeconds: 1000,
  });

  assert.equal(suggestion.shouldSweep, true);
  assert.equal(suggestion.totalSweep, 15n * STROOPS);
  assert.equal(suggestion.roundUpComponent, 12_000_000n); // 1.20 USDC
  assert.equal(suggestion.surplusComponent, 15n * STROOPS - 12_000_000n);
  // Rent gets 10 USDC (completing its goal), School gets the remaining 5 USDC
  assert.equal(suggestion.allocations.length, 2);
  assert.equal(suggestion.allocations[0].pocketId, "rent");
  assert.equal(suggestion.allocations[0].amount, 10n * STROOPS);
  assert.equal(suggestion.allocations[0].completesGoal, true);
  assert.equal(suggestion.allocations[1].pocketId, "school");
  assert.equal(suggestion.allocations[1].amount, 5n * STROOPS);
  assert.equal(suggestion.allocations[1].completesGoal, false);
});

test("suggestSweep respects safetyBuffer and never sweeps locked goal pockets", () => {
  const rent = createPocket({ id: "rent", name: "Rent", kind: "goal", target: 500n * STROOPS });
  const free = createPocket({ id: "free", name: "Free spend", kind: "free" });
  deposit(rent, 300n * STROOPS);
  deposit(free, 20n * STROOPS); // exact buffer, zero excess

  const res = suggestSweep({
    pockets: [rent, free],
    recentSpends: [12_300_000n],
    safetyBuffer: 20n * STROOPS,
  });
  assert.equal(res.shouldSweep, false);
  assert.equal(res.reason, "no_sweepable_surplus");
  assert.equal(res.totalSweep, 0n);
});

test("suggestSweep sweeps unspent allowance cap only after period has elapsed", () => {
  const goal = createPocket({ id: "emergency", name: "Emergency", kind: "goal", target: 200n * STROOPS });
  const allowance = createPocket({
    id: "mum",
    name: "Allowance",
    kind: "allowance",
    capPerPeriod: 50n * STROOPS,
    periodSeconds: 604800,
  });
  deposit(allowance, 50n * STROOPS);
  withdraw(allowance, 20n * STROOPS, 100); // 30 USDC unspent in current period

  // Mid-period: must not touch active allowance
  assert.equal(suggestSweep({ pockets: [goal, allowance], nowSeconds: 1000 }).shouldSweep, false);

  // Period elapsed: 30 USDC unspent cap -> 50% (15 USDC) suggested sweep
  const after = suggestSweep({ pockets: [goal, allowance], nowSeconds: 604800, maxSweepBps: 5_000 });
  assert.equal(after.shouldSweep, true);
  assert.equal(after.totalSweep, 15n * STROOPS);
  assert.equal(after.debits[0].pocketId, "mum");
});

test("applySweep transfers funds atomically and refuses invalid or underfunded sources", () => {
  const rent = createPocket({ id: "rent", name: "Rent", kind: "goal", target: 500n * STROOPS });
  const free = createPocket({ id: "free", name: "Free spend", kind: "free" });
  deposit(rent, 310n * STROOPS);
  deposit(free, 42_500_000n * 10n); // 42.50 USDC -> 22.50 above 20 buffer

  const suggestion = suggestSweep({
    pockets: [rent, free],
    recentSpends: [18_250_000n * 10n], // 18.25 -> 0.75 round-up + 5% saveRate = 0.9125 => 1.6625 USDC
    saveRateBps: 500,
    safetyBuffer: 20n * STROOPS,
    maxSweepBps: 5_000,
  });

  assert.equal(suggestion.shouldSweep, true);
  const totalBefore = rent.balance + free.balance;
  const out = applySweep([rent, free], suggestion);
  assert.equal(out.applied, true);
  assert.equal(out.swept, suggestion.totalSweep);
  assert.equal(rent.balance + free.balance, totalBefore); // conservation of funds
  assert.ok(free.balance >= 20n * STROOPS); // safety buffer preserved

  // Draining free pocket below debit makes re-applying throw atomically without mutating rent
  const rentSnap = rent.balance;
  free.balance = 1n;
  assert.throws(() => applySweep([rent, free], suggestion), /sweep source insufficient/);
  assert.equal(rent.balance, rentSnap);
});

test("suggestSweep handles completed goals, minSweep threshold, and redacts accidental secrets", () => {
  const doneGoal = createPocket({ id: "done", name: "Done", kind: "goal", target: 100n * STROOPS });
  const free = createPocket({ id: "free", name: "Free", kind: "free" });
  deposit(doneGoal, 100n * STROOPS);
  deposit(free, 80n * STROOPS);
  assert.equal(suggestSweep({ pockets: [doneGoal, free] }).reason, "no_open_goals");

  const tinyFree = createPocket({ id: "tiny", name: "Tiny", kind: "free" });
  const openGoal = createPocket({
    id: "SBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    name: "Goal SBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    kind: "goal",
    target: 50n * STROOPS,
  });
  deposit(tinyFree, 20n * STROOPS + 500_000n); // 0.05 excess -> 50% = 0.025 < 0.10 minSweep
  assert.equal(suggestSweep({ pockets: [openGoal, tinyFree], safetyBuffer: 20n * STROOPS }).reason, "below_min_sweep");

  deposit(tinyFree, 10n * STROOPS);
  const redacted = suggestSweep({ pockets: [openGoal, tinyFree], safetyBuffer: 20n * STROOPS });
  assert.equal(redacted.shouldSweep, true);
  assert.ok(!redacted.allocations[0].pocketId.includes("SBAAAAAAA"));
  assert.ok(!redacted.allocations[0].pocketName.includes("SBAAAAAAA"));
  assert.equal(rankGoalTargets([doneGoal, openGoal]).length, 1);
  assert.equal(computeSweepableSources([doneGoal]).length, 0);
});
