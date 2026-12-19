// 実行前の確認: ポートの空き、同じプロジェクトの next build / next start が動いていないか
import { execFileSync } from "node:child_process";
import net from "node:net";
import { BAD_R2_PORT, GOOD_PORT, LOCAL_START_PORT, ROOT_DIR, STAGE2_PORTS } from "../support/env.mjs";

function portInUse(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("error", () => resolve(false));
  });
}

function nodeProcesses() {
  if (process.platform !== "win32") {
    return execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" }).split("\n").filter(Boolean)
      .map(line => { const m = line.trim().match(/^(\d+)\s+(.*)$/); return { pid: Number(m[1]), cmd: m[2] }; });
  }
  const out = execFileSync("powershell.exe", ["-NoProfile", "-Command",
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { \"$($_.ProcessId)`t$($_.CommandLine)\" }"], { encoding: "utf8" });
  return out.split(/\r?\n/).filter(Boolean).map(line => { const [pid, ...rest] = line.split("\t"); return { pid: Number(pid), cmd: rest.join("\t") }; });
}

/** 衝突があれば理由の一覧を返す（空なら問題なし）。情報だけのものは notes に入れる */
export async function preflight() {
  const problems = [];
  const notes = [];
  for (const port of [GOOD_PORT, BAD_R2_PORT, LOCAL_START_PORT, ...STAGE2_PORTS]) {
    if (await portInUse(port)) problems.push(`ポート${port}がすでに使われています`);
  }
  const root = ROOT_DIR.toLowerCase().replace(/\//g, "\\");
  const mine = nodeProcesses().filter(p => p.cmd && p.cmd.toLowerCase().replace(/\//g, "\\").includes(root) && /next/i.test(p.cmd));
  for (const p of mine) {
    // 子の start-server.js などは見ず、next の入口のコマンドだけで判断する
    const command = p.cmd.match(/bin[\\/]+next"?\s+(build|start|dev)\b/i)?.[1]?.toLowerCase();
    if (command === "build") problems.push(`worktable の next build が動いています（PID ${p.pid}）`);
    if (command === "start") problems.push(`worktable の next start が動いています（PID ${p.pid}）。.next を作り直すと影響するため止めてください`);
    if (command === "dev") notes.push(`worktable の next dev が動いています（PID ${p.pid}）。Next 16 では出力先が .next/dev に分かれているため衝突しません`);
  }
  return { problems, notes };
}
