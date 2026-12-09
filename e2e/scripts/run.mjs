// npm test の入口: 事前確認 → next build → テストデータ生成 → Playwright → 後始末
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { E2E_DIR, ROOT_DIR, STATE_DIR } from "../support/env.mjs";
import { preflight } from "./preflight.mjs";
import { cleanup, APPROVED_FILE } from "./cleanup.mjs";
import { LEDGER_FILE } from "../support/ledger.mjs";

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");
const playwrightArgs = args.filter(arg => arg !== "--skip-build");
mkdirSync(STATE_DIR, { recursive: true });

const { problems, notes } = await preflight();
for (const note of notes) console.log(`確認: ${note}`);
if (problems.length > 0) {
  console.error("実行前の確認で衝突が見つかったため止めます:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(2);
}

// 前回の台帳が残っていれば、先に片づける（了承前なら一覧だけ出して止める）
if (existsSync(LEDGER_FILE)) {
  console.log("前回の台帳が残っています。");
  const { executed, errors, waiting } = await cleanup({ quiet: true });
  if (!executed || errors.length || waiting) {
    console.error("前回の後始末が済んでいないため止めます。");
    process.exit(3);
  }
}

if (!skipBuild) {
  console.log("next build を実行します…");
  const build = spawnSync(process.execPath, [path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next"), "build"], { cwd: ROOT_DIR, encoding: "utf8", env: { ...process.env, NODE_ENV: "production" } });
  writeFileSync(path.join(STATE_DIR, "build.log"), `${build.stdout ?? ""}\n${build.stderr ?? ""}`);
  if (build.status !== 0) {
    console.error("next build に失敗しました（e2e/.state/build.log）");
    process.exit(build.status ?? 1);
  }
}

const gen = spawnSync(process.execPath, [path.join(E2E_DIR, "scripts", "generate-fixtures.mjs")], { stdio: "inherit" });
if (gen.status !== 0) process.exit(gen.status ?? 1);

const cli = path.join(E2E_DIR, "node_modules", "@playwright", "test", "cli.js");
const result = spawnSync(process.execPath, [cli, "test", ...playwrightArgs], { cwd: E2E_DIR, stdio: "inherit" });

console.log("\n後始末をします…");
try {
  const { executed } = await cleanup();
  if (!executed && !existsSync(APPROVED_FILE)) console.log("（初回の確認待ち）");
} catch (error) {
  console.error("後始末に失敗しました。npm --prefix e2e run cleanup で続きができます:", error.message);
}
process.exit(result.status ?? 1);
