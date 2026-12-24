// Verified Stellar asset catalog, search, and fake-USDC / lookalike detection.
// Testnet-first; never logs or echoes secret keys.

export const USDC_TESTNET_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC_MAINNET_ISSUER = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
export const EURC_TESTNET_ISSUER = "GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO";

export const VERIFIED_ISSUERS = {
  USDC: USDC_MAINNET_ISSUER,
};

export const VERIFIED_ASSETS = Object.freeze([
  Object.freeze({
    code: "XLM",
    name: "Stellar Lumens",
    issuer: null,
    domain: "stellar.org",
    network: "testnet",
    native: true,
  }),
  Object.freeze({
    code: "USDC",
    name: "USD Coin (Circle Testnet)",
    issuer: USDC_TESTNET_ISSUER,
    domain: "circle.com",
    network: "testnet",
    native: false,
  }),
  Object.freeze({
    code: "EURC",
    name: "Euro Coin (Circle Testnet)",
    issuer: EURC_TESTNET_ISSUER,
    domain: "circle.com",
    network: "testnet",
    native: false,
  }),
  Object.freeze({
    code: "USDC",
    name: "USD Coin (Circle Mainnet Reference)",
    issuer: USDC_MAINNET_ISSUER,
    domain: "centre.io",
    network: "mainnet",
    native: false,
  }),
]);

const HOMOGLYPH_MAP = {
  "\u0405": "S", "\u0455": "S", // Cyrillic Dze (Ѕ/ѕ)
  "\u0421": "C", "\u0441": "C", // Cyrillic Es (С/с)
  "\u03F9": "C", "\u039F": "O", "\u041E": "O", "\u043E": "O",
  "\u0410": "A", "\u0430": "A", "\u0415": "E", "\u0435": "E",
  "\u0423": "Y", "\u054D": "U",
};

export function normalizeHomoglyphs(input) {
  return String(input ?? "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u039F\u03F9\u0405\u0410\u0415\u041E\u0421\u0423\u0430\u0435\u043E\u0441\u0455\u054D]/g, ch => HOMOGLYPH_MAP[ch] || ch);
}

function sanitizeIssuerInput(issuer) {
  if (issuer === null || issuer === undefined) return "";
  const trimmed = String(issuer).trim();
  if (/^S[A-Z2-7]{55}$/i.test(trimmed)) return "[redacted-secret-key]";
  return trimmed.replace(/S[A-Z2-7]{55}/gi, "S…[redacted]");
}

const USDC_TYPOS_AND_WRAPPERS = new Set([
  "USDC", "USCD", "UDSC", "USDCC", "UUSDC",
  "TUSDC", "XUSDC", "FUSDC", "SUSDC", "WUSDC", "AUSDC", "MUSDC",
  "USDCX", "USDCT", "USDCE", "USDC0", "USDC1", "USDC2",
]);

export function isUsdcLookalikeCode(rawCode) {
  const raw = String(rawCode ?? "").trim();
  if (!raw) return false;
  const ascii = normalizeHomoglyphs(raw).toUpperCase();
  const stripped = ascii.replace(/[^A-Z0-9]/g, "");
  if (USDC_TYPOS_AND_WRAPPERS.has(stripped)) return true;
  if (/^USDC\d+$/.test(stripped) || /^[A-Z]USDC$/.test(stripped)) return true;
  return ascii === "USDC" && raw.toUpperCase() !== "USDC";
}

export function parseAssetQuery(rawQuery) {
  const text = sanitizeIssuerInput(rawQuery);
  if (!text) return { query: "", code: "", issuer: "" };
  const pair = /^([^\s:]+)\s*[:/]\s*(\S+)$/.exec(text);
  if (pair) return { query: text, code: pair[1].trim(), issuer: pair[2].trim() };
  const parts = text.split(/\s+/);
  if (parts.length === 2 && (/^G[A-Z0-9]{3,}/i.test(parts[1]) || parts[1].includes("redacted"))) {
    return { query: text, code: parts[0], issuer: parts[1] };
  }
  return { query: text, code: "", issuer: "" };
}

export function inspectAsset(rawCode, rawIssuer = null, { network } = {}) {
  const originalCode = String(rawCode ?? "").trim();
  const normalizedCode = normalizeHomoglyphs(originalCode).toUpperCase();
  const safeIssuer = sanitizeIssuerInput(rawIssuer);
  const upperIssuer = safeIssuer.toUpperCase();
  const isNativeIssuer = !safeIssuer || safeIssuer.toLowerCase() === "native";
  const hasUnicodeSpoof = originalCode.toUpperCase() !== normalizedCode;

  if (normalizedCode === "XLM" && !hasUnicodeSpoof && isNativeIssuer) {
    const match = VERIFIED_ASSETS.find(a => a.native);
    return { status: "native", severity: "ok", isFakeUsdc: false, vanitySpoof: false, code: "XLM", issuer: null, matchedAsset: match, warning: null };
  }

  const candidates = VERIFIED_ASSETS.filter(a => !a.native && (!network || a.network === network));
  const exact = !hasUnicodeSpoof && candidates.find(a => a.code === normalizedCode && a.issuer === upperIssuer);
  if (exact) {
    return { status: "verified", severity: "ok", isFakeUsdc: false, vanitySpoof: false, code: exact.code, issuer: exact.issuer, matchedAsset: exact, warning: null };
  }

  const sameCodeVerified = VERIFIED_ASSETS.filter(a => !a.native && a.code === normalizedCode);
  const usdcLookalike = isUsdcLookalikeCode(originalCode);
  const xlmLookalike = normalizedCode === "XLM" && (hasUnicodeSpoof || !isNativeIssuer);

  if (usdcLookalike || sameCodeVerified.length > 0 || xlmLookalike) {
    const vanitySpoof = Boolean(upperIssuer && upperIssuer.length >= 8 && sameCodeVerified.some(a =>
      a.issuer && a.issuer !== upperIssuer &&
      (upperIssuer.startsWith(a.issuer.slice(0, 4)) || upperIssuer.endsWith(a.issuer.slice(-4)))
    ));
    const expected = USDC_TESTNET_ISSUER;
    const warning = usdcLookalike
      ? `Fake-USDC warning: "${originalCode || "USDC"}" (${safeIssuer || "missing issuer"}) does not match verified Stellar Testnet USDC issuer ${expected.slice(0, 6)}…${expected.slice(-6)}${vanitySpoof ? " (vanity prefix/suffix spoof detected)" : ""}.`
      : xlmLookalike
        ? `Fake-XLM warning: native XLM has no issuer; "${originalCode}" (${safeIssuer || "custom"}) is an unverified lookalike.`
        : `Warning: "${originalCode}" issuer (${safeIssuer || "missing"}) does not match verified ${normalizedCode}.`;
    return { status: "unverified-lookalike", severity: "danger", isFakeUsdc: usdcLookalike, vanitySpoof, code: originalCode || normalizedCode, issuer: safeIssuer || null, matchedAsset: null, expectedIssuer: usdcLookalike ? expected : (sameCodeVerified[0]?.issuer ?? null), warning };
  }

  return {
    status: "unlisted",
    severity: "caution",
    isFakeUsdc: false,
    vanitySpoof: false,
    code: originalCode || normalizedCode,
    issuer: safeIssuer || null,
    matchedAsset: null,
    warning: `${originalCode || "Asset"} is unlisted — verify the issuer domain and StellarExpert record before trusting.`,
  };
}

export function classifyAsset(code, issuer) {
  return inspectAsset(code, issuer).status;
}

export function searchVerifiedAssets(rawQuery = "", { network } = {}) {
  const { query, code, issuer } = parseAssetQuery(rawQuery);
  const pool = VERIFIED_ASSETS.filter(a => !network || a.network === network);
  const needle = normalizeHomoglyphs(code || query).trim().toLowerCase();
  const matches = !needle
    ? pool
    : pool.filter(a =>
        a.code.toLowerCase().includes(needle) ||
        a.name.toLowerCase().includes(needle) ||
        a.domain.toLowerCase().includes(needle) ||
        (a.issuer && a.issuer.toLowerCase().includes(needle)) ||
        (isUsdcLookalikeCode(needle) && a.code === "USDC")
      );
  const inspected = code && issuer ? inspectAsset(code, issuer, { network }) : (isUsdcLookalikeCode(query) && query.trim().toUpperCase() !== "USDC" ? inspectAsset(query, null, { network }) : null);
  return { matches, inspected };
}
