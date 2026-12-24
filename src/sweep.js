// Spend-and-save sweep suggestion engine for VEYRA pockets.
// Uses integer stroops (1 unit = 10^7 stroops) to match pockets.js & Soroban vault.
// Testnet-only helpers; never accepts, stores, or logs secret keys.

import { STROOPS, roundUpSaving } from "./pockets.js";
import { redactSensitive } from "./stellar.js";

function toBigInt(v, fallback = 0n) {
  if (typeof v === "bigint") return v;
  if (v === null || v === undefined || v === "") return fallback;
  return BigInt(v);
}

function clampBps(bps) {
  const n = Number(bps);
  if (!Number.isFinite(n)) return 0n;
  return BigInt(Math.min(10_000, Math.max(0, Math.round(n))));
}

/**
 * Rank open goal pockets by urgency (upcoming lockUntil > nowSeconds first),
 * then by highest progress ratio (closest to finishing), then smallest gap.
 */
export function rankGoalTargets(pockets, nowSeconds = 0) {
  return (pockets || [])
    .filter((p) => p && p.kind === "goal" && toBigInt(p.target) > toBigInt(p.balance))
    .slice()
    .sort((a, b) => {
      const aHasDeadline = (a.lockUntil || 0) > nowSeconds;
      const bHasDeadline = (b.lockUntil || 0) > nowSeconds;
      if (aHasDeadline !== bHasDeadline) return aHasDeadline ? -1 : 1;
      if (aHasDeadline && a.lockUntil !== b.lockUntil) return a.lockUntil - b.lockUntil;
      const aBal = toBigInt(a.balance), aTgt = toBigInt(a.target);
      const bBal = toBigInt(b.balance), bTgt = toBigInt(b.target);
      const lhs = aBal * bTgt;
      const rhs = bBal * aTgt;
      if (lhs !== rhs) return lhs > rhs ? -1 : 1;
      const aRem = aTgt - aBal;
      const bRem = bTgt - bBal;
      if (aRem !== bRem) return aRem < bRem ? -1 : 1;
      return String(a.id || a.name).localeCompare(String(b.id || b.name));
    });
}

/**
 * Compute spendable sweep pool from free pockets (above safetyBuffer) and
 * elapsed allowance periods with unspent cap still backed by pocket balance.
 */
export function computeSweepableSources(
  pockets,
  { safetyBuffer = 20n * STROOPS, maxSweepBps = 5_000, nowSeconds = 0 } = {}
) {
  const buffer = toBigInt(safetyBuffer);
  const bps = clampBps(maxSweepBps);
  const sources = [];
  for (const p of pockets || []) {
    if (!p) continue;
    const bal = toBigInt(p.balance);
    if (p.kind === "free" && bal > buffer) {
      const excess = bal - buffer;
      const capped = (excess * bps) / 10_000n;
      if (capped > 0n) {
        sources.push({ pocket: p, id: p.id || p.name, kind: "free", maxRoundUp: excess, surplusSweep: capped });
      }
    } else if (p.kind === "allowance" && toBigInt(p.capPerPeriod) > 0n) {
      const elapsed = (p.periodSeconds || 0) > 0 && nowSeconds - (p.periodStart || 0) >= p.periodSeconds;
      const unspentCap = toBigInt(p.capPerPeriod) - toBigInt(p.drawnThisPeriod);
      if (elapsed && unspentCap > 0n && bal > 0n) {
        const usable = bal < unspentCap ? bal : unspentCap;
        const capped = (usable * bps) / 10_000n;
        if (capped > 0n) {
          sources.push({ pocket: p, id: p.id || p.name, kind: "allowance", maxRoundUp: usable, surplusSweep: capped });
        }
      }
    }
  }
  return sources;
}

/**
 * Build an actionable spend-and-save sweep suggestion from recent spends and
 * safe pocket surplus without touching locked goal funds or safety buffers.
 */
export function suggestSweep({
  pockets = [],
  recentSpends = [],
  unitStroops = STROOPS,
  saveRateBps = 0,
  safetyBuffer = 20n * STROOPS,
  maxSweepBps = 5_000,
  minSweep = STROOPS / 10n,
  nowSeconds = 0,
} = {}) {
  const goals = rankGoalTargets(pockets, nowSeconds);
  if (goals.length === 0) {
    return { shouldSweep: false, reason: "no_open_goals", totalSweep: 0n, roundUpComponent: 0n, surplusComponent: 0n, allocations: [], debits: [] };
  }
  const sources = computeSweepableSources(pockets, { safetyBuffer, maxSweepBps, nowSeconds });
  if (sources.length === 0) {
    return { shouldSweep: false, reason: "no_sweepable_surplus", totalSweep: 0n, roundUpComponent: 0n, surplusComponent: 0n, allocations: [], debits: [] };
  }
  const rateBps = clampBps(saveRateBps);
  let rawSpendSave = 0n;
  for (const s of recentSpends || []) {
    const amt = toBigInt(s);
    if (amt <= 0n) continue;
    rawSpendSave += roundUpSaving(amt, unitStroops) + (amt * rateBps) / 10_000n;
  }
  const maxSafePool = sources.reduce((acc, s) => acc + s.maxRoundUp, 0n);
  const surplusPool = sources.reduce((acc, s) => acc + s.surplusSweep, 0n);
  const roundUpComponent = rawSpendSave < maxSafePool ? rawSpendSave : maxSafePool;
  const remainingSurplusCap = surplusPool > roundUpComponent ? surplusPool - roundUpComponent : 0n;
  const goalDemand = goals.reduce((acc, g) => acc + (toBigInt(g.target) - toBigInt(g.balance)), 0n);
  const desired = roundUpComponent + remainingSurplusCap;
  const totalSweep = desired < goalDemand ? desired : goalDemand;
  if (totalSweep < toBigInt(minSweep)) {
    return { shouldSweep: false, reason: "below_min_sweep", totalSweep: 0n, roundUpComponent: 0n, surplusComponent: 0n, allocations: [], debits: [] };
  }
  const effectiveRoundUp = roundUpComponent < totalSweep ? roundUpComponent : totalSweep;
  const surplusComponent = totalSweep - effectiveRoundUp;
  let toDebit = totalSweep;
  const debits = [];
  for (const src of sources) {
    if (toDebit <= 0n) break;
    const cap = effectiveRoundUp > 0n ? src.maxRoundUp : src.surplusSweep;
    const take = toDebit < cap ? toDebit : cap;
    if (take > 0n) {
      debits.push({ pocketId: redactSensitive(src.id), kind: src.kind, amount: take });
      toDebit -= take;
    }
  }
  const fundedTotal = debits.reduce((a, d) => a + d.amount, 0n);
  let toAllocate = fundedTotal;
  const allocations = [];
  for (const g of goals) {
    if (toAllocate <= 0n) break;
    const gap = toBigInt(g.target) - toBigInt(g.balance);
    const give = toAllocate < gap ? toAllocate : gap;
    allocations.push({
      pocketId: redactSensitive(g.id || g.name),
      pocketName: redactSensitive(g.name),
      amount: give,
      remainingAfter: gap - give,
      completesGoal: give === gap,
    });
    toAllocate -= give;
  }
  return {
    shouldSweep: fundedTotal > 0n && allocations.length > 0,
    reason: "ok",
    totalSweep: fundedTotal,
    roundUpComponent: effectiveRoundUp < fundedTotal ? effectiveRoundUp : fundedTotal,
    surplusComponent: fundedTotal > effectiveRoundUp ? fundedTotal - effectiveRoundUp : 0n,
    debits,
    allocations,
  };
}

/**
 * Atomically apply a validated sweep suggestion across in-memory pockets.
 * Verifies source liquidity before mutating any pocket balance.
 */
export function applySweep(pockets, suggestion, { nowSeconds = 0 } = {}) {
  if (!suggestion || !suggestion.shouldSweep || toBigInt(suggestion.totalSweep) <= 0n) {
    return { applied: false, swept: 0n, reason: suggestion?.reason || "nothing_to_sweep" };
  }
  const byKey = new Map();
  for (const p of pockets || []) {
    if (p) byKey.set(redactSensitive(p.id || p.name), p);
  }
  for (const d of suggestion.debits || []) {
    const src = byKey.get(d.pocketId);
    const amt = toBigInt(d.amount);
    if (!src || amt <= 0n || toBigInt(src.balance) < amt) {
      throw new Error(`sweep source insufficient: ${redactSensitive(d.pocketId)}`);
    }
    if (src.kind === "goal") {
      throw new Error("sweep cannot debit a goal pocket");
    }
  }
  for (const a of suggestion.allocations || []) {
    const dst = byKey.get(a.pocketId);
    if (!dst || dst.kind !== "goal") {
      throw new Error(`sweep target invalid: ${redactSensitive(a.pocketId)}`);
    }
  }
  let swept = 0n;
  for (const d of suggestion.debits || []) {
    const src = byKey.get(d.pocketId);
    const amt = toBigInt(d.amount);
    src.balance = toBigInt(src.balance) - amt;
    if (src.kind === "allowance" && (src.periodSeconds || 0) > 0 && nowSeconds - (src.periodStart || 0) >= src.periodSeconds) {
      src.periodStart = nowSeconds;
      src.drawnThisPeriod = 0n;
    }
    swept += amt;
  }
  for (const a of suggestion.allocations || []) {
    const dst = byKey.get(a.pocketId);
    dst.balance = toBigInt(dst.balance) + toBigInt(a.amount);
  }
  return { applied: true, swept, allocations: suggestion.allocations.length };
}
