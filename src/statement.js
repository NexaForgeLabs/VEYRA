// Pocket statement export (CSV) for the web app.
// Pure: takes the browser-side pocket ({name,kind,target,balance}) and the activity
// log rows ({t,s,v,at?}) and returns RFC 4180 text; the page handles the download.

const EOL = "\r\n";

// Log entries that name this pocket (in the title or the details) as a whole word,
// oldest first (the log stores newest first). Entries are linked by name because the
// log carries no pocket id, so a pocket whose name is a whole-word prefix of another's
// (Emergency / Emergency fund) shares those rows.
function statementEntries(pocket, activity) {
  if (!pocket?.name) throw new Error("pocket name required");
  const name = String(pocket.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mentions = new RegExp(`(^|\\W)${name}($|\\W)`, "i");
  return activity.filter(a => mentions.test(String(a.t ?? "")) || mentions.test(String(a.s ?? ""))).reverse();
}

const csvField = v => { const s = String(v ?? ""); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const signedAmount = v => { const n = Number.parseFloat(v); return Number.isFinite(n) ? (n < 0 ? "-" : "+") + Math.abs(n).toFixed(2) : ""; };
const isoTime = ms => Number.isFinite(ms) ? new Date(ms).toISOString() : "";

export function statementFilename(pocket) {
  const slug = String(pocket?.name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `veyra-statement-${slug || "pocket"}.csv`;
}

export function pocketStatementCsv(pocket, activity, now = Date.now()) {
  const rows = statementEntries(pocket, activity).map(a => [isoTime(a.at), a.t, a.s, signedAmount(a.v)]);
  const lines = [
    ["VEYRA pocket statement"],
    ["Pocket", pocket.name],
    ["Kind", pocket.kind],
    ["Target / cap (USDC)", Number(pocket.target || 0).toFixed(2)],
    ["Balance (USDC)", Number(pocket.balance || 0).toFixed(2)],
    ["Generated", isoTime(now)],
    [],
    ["Timestamp (UTC)", "Description", "Details", "Amount (USDC)"],
    ...rows,
  ];
  return lines.map(l => l.map(csvField).join(",")).join(EOL) + EOL;
}
