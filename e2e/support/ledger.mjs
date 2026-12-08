// テストが作った DB の行と R2 のキーを書きためる台帳（1行1件の JSON）
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { STATE_DIR } from "./env.mjs";

export const LEDGER_FILE = path.join(STATE_DIR, "ledger.jsonl");

export function record(entry) {
  mkdirSync(STATE_DIR, { recursive: true });
  appendFileSync(LEDGER_FILE, `${JSON.stringify({ ...entry, at: new Date().toISOString() })}\n`);
}

export function readLedger(file = LEDGER_FILE) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
}
