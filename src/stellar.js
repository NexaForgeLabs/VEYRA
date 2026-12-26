// Stellar testnet helpers (Horizon + federation). No keys, no signing here.
export const HORIZON = "https://horizon-testnet.stellar.org";
export const FRIENDBOT = "https://friendbot.stellar.org";
export const USDC_TESTNET = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };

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
// --- SEP-7: pocket top-up request (web+stellar:pay). The memo tags the payment with the
// pocket id so the vault credits the right pocket. Stellar MEMO_TEXT is limited to 28 bytes. ---
export const SEP7_MEMO_MAX_BYTES = 28;
export function pocketTopUpUri({ destination, pocketId, amount = null, asset = USDC_TESTNET } = {}) {
  if (!isValidPublicKey(destination)) throw new Error("invalid Stellar public key");
  if (typeof pocketId !== "string" || !pocketId.trim()) throw new Error("pocket id required");
  const memo = pocketId.trim();
  if (new TextEncoder().encode(memo).length > SEP7_MEMO_MAX_BYTES) throw new Error(`pocket id exceeds ${SEP7_MEMO_MAX_BYTES}-byte memo limit`);
  const code = String(asset?.code ?? "").toUpperCase();
  if (!/^[A-Z0-9]{1,12}$/.test(code)) throw new Error("invalid asset code");
  const native = code === "XLM";
  if (!native && !isValidPublicKey(asset.issuer)) throw new Error("invalid asset issuer");
  const params = [`destination=${destination}`];
  if (amount != null) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) throw new Error("amount must be positive");
    params.push(`amount=${value}`);
  }
  params.push(`asset_code=${code}`);
  if (!native) params.push(`asset_issuer=${asset.issuer}`);
  params.push(`memo=${encodeURIComponent(memo)}`, "memo_type=text");
  return `web+stellar:pay?${params.join("&")}`;
}
