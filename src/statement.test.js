import { test } from "node:test";
import assert from "node:assert/strict";
import { pocketStatementCsv, statementFilename } from "./statement.js";

const NOW = Date.UTC(2026, 11, 26, 12, 0);
const rent = { name: "Rent", kind: "goal", target: 500, balance: 310 };
// Stored newest first, as the app's log() keeps them.
const activity = [
  { ic: "round", t: "Round-up saved", s: "Spend 12.30 into Rent", v: "+0.70" },
  { ic: "down", t: "School fees deposit", s: "Goal pocket · locked until target", v: "+25.00", at: Date.UTC(2026, 11, 25, 10, 0) },
  { ic: "up", t: "Rent withdrawal", s: "Demo withdrawal · testnet", v: "-10.00", at: Date.UTC(2026, 11, 25, 9, 0) },
  { ic: "down", t: "Rent pocket deposit", s: "Demo deposit · testnet", v: "+40.00", at: Date.UTC(2026, 11, 24, 9, 0) },
];

test("statement lists only this pocket's entries, oldest first, CRLF lines", () => {
  const lines = pocketStatementCsv(rent, activity, NOW).split("\r\n");
  assert.deepEqual(lines.slice(7), [
    "Timestamp (UTC),Description,Details,Amount (USDC)",
    "2026-12-24T09:00:00.000Z,Rent pocket deposit,Demo deposit · testnet,+40.00",
    "2026-12-25T09:00:00.000Z,Rent withdrawal,Demo withdrawal · testnet,-10.00",
    ",Round-up saved,Spend 12.30 into Rent,+0.70",
    "",
  ]);
  assert.ok(!lines.join("\n").includes("School fees"));
});

test("preamble describes the pocket and generation time; empty log still has a header", () => {
  const lines = pocketStatementCsv(rent, [], NOW).split("\r\n");
  assert.deepEqual(lines, [
    "VEYRA pocket statement", "Pocket,Rent", "Kind,goal", "Target / cap (USDC),500.00", "Balance (USDC),310.00",
    "Generated,2026-12-26T12:00:00.000Z", "", "Timestamp (UTC),Description,Details,Amount (USDC)", "",
  ]);
});

test("pocket match is case-insensitive, whole-word and also checks details", () => {
  const csv = pocketStatementCsv({ name: "Emergency", kind: "goal", target: 200, balance: 0 }, [
    { t: "emergency deposit", s: "demo", v: "+5.00" },
    { t: "Template pocket created", s: "Emergency", v: "+0.00" },
    { t: "Round-up saved", s: "Spend 9.10 into Emergency", v: "+0.90" },
    { t: "Rental deposit", s: "demo", v: "+5.00" },
    { t: "Rent deposit", s: "demo", v: "+5.00" },
  ]);
  assert.ok(csv.includes(",emergency deposit,demo,+5.00"));
  assert.ok(csv.includes(",Template pocket created,Emergency,+0.00"));
  assert.ok(csv.includes(",Round-up saved,Spend 9.10 into Emergency,+0.90"));
  assert.ok(!csv.includes("Rental deposit"));
  assert.ok(!csv.includes("Rent deposit"));
});

test("fields with commas, quotes or newlines are quoted per RFC 4180", () => {
  const csv = pocketStatementCsv({ name: 'Rent, "main"', kind: "free", target: 0, balance: 1.5 },
    [{ t: 'Rent, "main" deposit', s: "line one\nline two", v: "+1.50", at: NOW }], NOW);
  assert.ok(csv.includes('Pocket,"Rent, ""main"""'));
  assert.ok(csv.includes('2026-12-26T12:00:00.000Z,"Rent, ""main"" deposit","line one\nline two",+1.50'));
});

test("amounts are normalised to signed 2dp; unparseable amounts stay blank", () => {
  const csv = pocketStatementCsv({ name: "Rent", kind: "goal", target: 1, balance: 0 }, [
    { t: "Rent deposit", s: "", v: 7 }, { t: "Rent withdrawal", s: "", v: "-3" }, { t: "Rent note", s: "", v: "n/a" },
  ]);
  assert.ok(csv.includes(",Rent deposit,,+7.00"));
  assert.ok(csv.includes(",Rent withdrawal,,-3.00"));
  assert.ok(csv.includes(",Rent note,,\r\n"));
});

test("filename slugs the pocket name", () => {
  assert.equal(statementFilename(rent), "veyra-statement-rent.csv");
  assert.equal(statementFilename({ name: "Mum's allowance" }), "veyra-statement-mum-s-allowance.csv");
  assert.equal(statementFilename({ name: "Épargne" }), "veyra-statement-pargne.csv");
  assert.equal(statementFilename({ name: "💰" }), "veyra-statement-pocket.csv");
});

test("a pocket without a name is refused", () => {
  assert.throws(() => pocketStatementCsv({}, activity), /pocket name required/);
});
