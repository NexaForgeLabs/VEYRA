// Address-poisoning lookalike detector for Stellar G... recipient addresses.
// Pure, zero-dependency, testnet/mainnet safe. Never logs or stores secret keys.
import { isValidPublicKey } from "./stellar.js";

export const DEFAULT_POISONING_OPTIONS = Object.freeze({
  minPrefixMatch: 5, // 'G' plus at least 4 matching leading characters
  minSuffixMatch: 4, // at least 4 matching trailing characters
  longPrefixMatch: 8, // 'G' plus at least 7 matching leading characters
  longSuffixMatch: 7,
  maxHammingDistance: 4,
  dustAmountThreshold: 0.01,
});

export function commonPrefixLength(a, b) {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[i] === b[i]) i++;
  return i;
}

export function commonSuffixLength(a, b) {
  const len = Math.min(a.length, b.length);
  let i = 0;
  while (i < len && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

export function hammingDistance(a, b) {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) diff++;
  }
  return diff;
}

export function splitAddressForDiff(address, prefixLen = 5, suffixLen = 4) {
  const safePrefix = Math.min(prefixLen, address.length);
  const safeSuffix = Math.min(suffixLen, Math.max(0, address.length - safePrefix));
  return {
    prefix: address.slice(0, safePrefix),
    middle: address.slice(safePrefix, address.length - safeSuffix),
    suffix: safeSuffix > 0 ? address.slice(address.length - safeSuffix) : "",
  };
}

function normalizeKnownRecipients(knownRecipients) {
  if (!Array.isArray(knownRecipients)) return [];
  const seen = new Set();
  const list = [];
  for (const item of knownRecipients) {
    const rawAddr = typeof item === "string" ? item : item?.addr ?? item?.address ?? "";
    const addr = String(rawAddr).trim().toUpperCase();
    if (!isValidPublicKey(addr) || seen.has(addr)) continue;
    seen.add(addr);
    const label = typeof item === "object" && item?.name ? String(item.name).trim() : null;
    list.push({ addr, label });
  }
  return list;
}

function hasDustActivityFrom(candidate, recentTxs, threshold) {
  if (!Array.isArray(recentTxs) || recentTxs.length === 0) return false;
  return recentTxs.some((tx) => {
    const from = String(tx?.from ?? tx?.source ?? tx?.address ?? "").trim().toUpperCase();
    const amount = Number(tx?.amount);
    return from === candidate && Number.isFinite(amount) && amount >= 0 && amount <= threshold;
  });
}

/**
 * Inspect a recipient Stellar public key against saved contacts and recent known
 * addresses to detect address-poisoning lookalike attacks before signing/sending.
 */
export function checkRecipientPoisoning(recipientAddress, knownRecipients = [], options = {}) {
  const cfg = { ...DEFAULT_POISONING_OPTIONS, ...options };
  const raw = String(recipientAddress ?? "").trim();

  if (/^S[A-Z2-7]{55}$/.test(raw)) {
    return {
      valid: false,
      warning: true,
      exactMatch: false,
      severity: "high",
      recipient: null,
      matches: [],
      summary: "Secret key detected — never paste a Stellar secret key (S…) as a recipient.",
    };
  }

  const candidate = raw.toUpperCase();
  if (!isValidPublicKey(candidate)) {
    return {
      valid: false,
      warning: false,
      exactMatch: false,
      severity: "none",
      recipient: null,
      matches: [],
      summary: "Not a valid Stellar public key (expected 56-character G… address).",
    };
  }

  const known = normalizeKnownRecipients(knownRecipients);
  const exact = known.find((k) => k.addr === candidate);
  if (exact) {
    return {
      valid: true,
      warning: false,
      exactMatch: true,
      severity: "none",
      recipient: candidate,
      matchedContact: exact.label,
      matches: [],
      summary: exact.label
        ? `Exact match for saved contact "${exact.label}".`
        : "Exact match for known recipient address.",
    };
  }

  const dustFlagged = hasDustActivityFrom(candidate, options.recentTxs, cfg.dustAmountThreshold);
  const matches = [];

  for (const entry of known) {
    const prefixMatch = commonPrefixLength(candidate, entry.addr);
    const suffixMatch = commonSuffixLength(candidate, entry.addr);
    const dist = hammingDistance(candidate, entry.addr);

    let reason = null;
    let severity = null;

    if (prefixMatch >= cfg.minPrefixMatch && suffixMatch >= cfg.minSuffixMatch) {
      reason = dustFlagged ? "dust-lookalike" : "prefix-and-suffix-lookalike";
      severity = "high";
    } else if (dist <= cfg.maxHammingDistance) {
      reason = dustFlagged ? "dust-lookalike" : "near-duplicate";
      severity = "high";
    } else if (prefixMatch >= cfg.longPrefixMatch) {
      reason = dustFlagged ? "dust-lookalike" : "long-prefix-lookalike";
      severity = dustFlagged ? "high" : "medium";
    } else if (suffixMatch >= cfg.longSuffixMatch) {
      reason = dustFlagged ? "dust-lookalike" : "long-suffix-lookalike";
      severity = dustFlagged ? "high" : "medium";
    }

    if (reason && severity) {
      const pLen = Math.max(prefixMatch, 4);
      const sLen = Math.max(suffixMatch, 4);
      matches.push({
        knownAddress: entry.addr,
        label: entry.label,
        prefixMatch,
        suffixMatch,
        hammingDistance: dist,
        reason,
        severity,
        highlightedRecipient: splitAddressForDiff(candidate, pLen, sLen),
        highlightedKnown: splitAddressForDiff(entry.addr, pLen, sLen),
      });
    }
  }

  if (matches.length === 0) {
    return {
      valid: true,
      warning: false,
      exactMatch: false,
      severity: "none",
      recipient: candidate,
      matches: [],
      summary: "No lookalike conflict with saved contacts or recent recipients.",
    };
  }

  const rank = { high: 2, medium: 1 };
  matches.sort(
    (a, b) =>
      rank[b.severity] - rank[a.severity] ||
      b.prefixMatch + b.suffixMatch - (a.prefixMatch + a.suffixMatch) ||
      a.hammingDistance - b.hammingDistance
  );

  const top = matches[0];
  const targetLabel = top.label
    ? `"${top.label}" (${top.knownAddress.slice(0, 6)}…${top.knownAddress.slice(-4)})`
    : `${top.knownAddress.slice(0, 6)}…${top.knownAddress.slice(-4)}`;

  const summary =
    top.reason === "dust-lookalike"
      ? `High risk of address poisoning: recipient sent dust and closely resembles ${targetLabel} (matching ${top.prefixMatch} leading and ${top.suffixMatch} trailing characters, but middle differs).`
      : `Possible address poisoning: recipient closely resembles ${targetLabel} (matching ${top.prefixMatch} leading and ${top.suffixMatch} trailing characters), but is a different address. Verify every middle character before sending.`;

  return {
    valid: true,
    warning: true,
    exactMatch: false,
    severity: top.severity,
    recipient: candidate,
    matches,
    summary,
  };
}
