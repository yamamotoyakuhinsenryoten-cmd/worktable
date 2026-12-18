// next start -H 127.0.0.1 -p <port> を起動し、出力をログファイルに残す。
//   node scripts/serve.mjs 3100
//   node scripts/serve.mjs 3101 --wrong-r2-secret   … R2 のシークレットアクセスキーを間違えた値にする
//   node scripts/serve.mjs 3103 --wrong-openai-key  … OpenAI の鍵を無効な値にする（第2段）
//   node scripts/serve.mjs 3104 --wrong-github-token … サイトのリポジトリに書く GitHub のトークンを無効な値にする（第2段）
//   node scripts/serve.mjs 3105 --wrong-db-password … DB の接続先のパスワードだけを間違えた値にする（第2段）
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { env, ROOT_DIR, STATE_DIR, WRONG_GITHUB_TOKEN, WRONG_OPENAI_KEY, WRONG_R2_SECRET } from "../support/env.mjs";

const port = Number(process.argv[2]);
const wrong = process.argv.includes("--wrong-r2-secret");
mkdirSync(STATE_DIR, { recursive: true });
const log = createWriteStream(path.join(STATE_DIR, `server-${port}.log`), { flags: "w" });

// 先に環境変数で渡すと、Next は .env.local の値で上書きしない
const childEnv = { ...process.env, NODE_ENV: "production", NO_COLOR: "1", FORCE_COLOR: "0" };
if (wrong) childEnv.R2_SECRET_ACCESS_KEY = WRONG_R2_SECRET;
if (process.argv.includes("--wrong-openai-key")) childEnv.OPENAI_API_KEY = WRONG_OPENAI_KEY;
if (process.argv.includes("--wrong-github-token")) childEnv.SITE_GITHUB_TOKEN = WRONG_GITHUB_TOKEN;
if (process.argv.includes("--wrong-db-password")) {
  // パスワードだけを本物でない値にする（値は出力しない）
  const url = new URL(env().DATABASE_URL);
  url.password = "e2e-wrong-password";
  childEnv.DATABASE_URL = url.toString();
}

const child = spawn(process.execPath, [path.join(ROOT_DIR, "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
  cwd: ROOT_DIR,
  env: childEnv,
  stdio: ["ignore", "pipe", "pipe"],
});
child.stdout.on("data", chunk => { log.write(chunk); process.stdout.write(chunk); });
child.stderr.on("data", chunk => log.write(chunk));
const stop = () => { child.kill(); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);
child.on("exit", code => { log.end(); process.exit(code ?? 0); });
