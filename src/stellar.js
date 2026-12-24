// Stellar testnet helpers (Horizon + federation). No keys, no signing here.
import { inspectAsset, USDC_TESTNET_ISSUER } from "./assets.js";
export const HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const USDC_TESTNET = { code: "USDC", issuer: USDC_TESTNET_ISSUER };

export function isValidPublicKey(k) { return typeof k === "string" && /^G[A-Z2-7]{55}$/.test(k); }
export function parseFederationAddress(addr) {
  const m = /^([^*\s]+)\*([a-z0-9.-]+\.[a-z]{2,})$/i.exec(String(addr || "").trim());
  return m ? { name: m[1], domain: m[2].toLowerCase() } : null;
}
export function redactSensitive(text) {
  return String(text ?? "")
    .replace(/S[A-Z2-7]{55}/g, "S…[redacted]")
    .replace(/(password|secret|seed|mnemonic)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .replace(/[A-Za-z0-9+/=]{80,}/g, "[redacted-blob]");
}
export function trustlineStatus(account, asset = USDC_TESTNET) {
  const balances = account?.balances ?? [];
  const line = balances.find(b => b.asset_code === asset.code && b.asset_issuer === asset.issuer);
  const xlm = balances.find(b => b.asset_type === "native");
  return { xlm: xlm?.balance ?? "0", asset: line?.balance ?? null, hasTrustline: Boolean(line),
    authorized: line ? line.is_authorized !== false : false, limit: line?.limit ?? null };
}
export function scanAccountAssets(account, { network = "testnet" } = {}) {
  const balances = account?.balances ?? [];
  const assets = balances.map(b => {
    const isNative = b.asset_type === "native";
    const verdict = isNative
      ? inspectAsset("XLM", null, { network })
      : inspectAsset(b.asset_code, b.asset_issuer, { network });
    return { ...verdict, balance: b.balance ?? "0", limit: b.limit ?? null };
  });
  const warnings = assets.filter(a => a.status === "unverified-lookalike").map(a => a.warning);
  return { assets, warnings, hasFakeUsdc: assets.some(a => a.isFakeUsdc) };
}
export async function fetchAccount(pub, fetchFn = fetch) {
  if (!isValidPublicKey(pub)) throw new Error("invalid Stellar public key");
  const r = await fetchFn(`${HORIZON}/accounts/${pub}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(redactSensitive(`Horizon ${r.status}`));
  return r.json();
}
export async function fundTestnet(pub, fetchFn = fetch) {
  if (!isValidPublicKey(pub)) throw new Error("invalid Stellar public key");
  const r = await fetchFn(`${FRIENDBOT}/?addr=${encodeURIComponent(pub)}`);
  if (!r.ok) throw new Error(redactSensitive(`Friendbot ${r.status}: account may already be funded`));
  return r.json();
}
export async function resolveFederation(addr, fetchFn = fetch) {
  const p = parseFederationAddress(addr);
  if (!p) throw new Error("expected name*domain.tld");
  const toml = await (await fetchFn(`https://${p.domain}/.well-known/stellar.toml`)).text();
  const m = /FEDERATION_SERVER\s*=\s*"([^"]+)"/.exec(toml);
  if (!m) throw new Error(`no federation server for ${p.domain}`);
  const r = await fetchFn(`${m[1]}?q=${encodeURIComponent(addr)}&type=name`);
  if (!r.ok) throw new Error(redactSensitive(`federation ${r.status}`));
  const j = await r.json();
  if (!isValidPublicKey(j.account_id)) throw new Error("federation returned invalid account");
  return { accountId: j.account_id, memoType: j.memo_type ?? null, memo: j.memo ?? null };
}
// SEP-24 off-ramp roadmap demo: builds the interactive URL shape an anchor would serve.
export function offRampDemoUrl({ anchor = "https://testanchor.stellar.org", asset = "USDC", amount = "10" } = {}) {
  const u = new URL("/sep24/transactions/withdraw/interactive", anchor);
  u.searchParams.set("asset_code", asset); u.searchParams.set("amount", String(amount)); u.searchParams.set("demo", "1");
  return u.toString();
}
