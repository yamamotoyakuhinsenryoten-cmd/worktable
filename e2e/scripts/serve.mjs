// next start -H 127.0.0.1 -p <port> を起動し、出力をログファイルに残す。
//   node scripts/serve.mjs 3100
//   node scripts/serve.mjs 3101 --wrong-r2-secret   … R2 のシークレットアクセスキーを間違えた値にする
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT_DIR, STATE_DIR, WRONG_R2_SECRET } from "../support/env.mjs";

const port = Number(process.argv[2]);
const wrong = process.argv.includes("--wrong-r2-secret");
mkdirSync(STATE_DIR, { recursive: true });
const log = createWriteStream(path.join(STATE_DIR, `server-${port}.log`), { flags: "w" });

// 先に環境変数で渡すと、Next は .env.local の値で上書きしない
const childEnv = { ...process.env, NODE_ENV: "production", NO_COLOR: "1", FORCE_COLOR: "0" };
if (wrong) childEnv.R2_SECRET_ACCESS_KEY = WRONG_R2_SECRET;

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
