// コードを読み、API（app/api/**/route.ts のパスとメソッド）と、使っている環境変数の名前を拾う。
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      out.push(...walk(path));
    } else {
      out.push(path);
    }
  }
  return out;
}

/** 行頭の // コメントと /* … *\/ コメントを除く（コメントにした export を拾わないため） */
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** @returns {{path: string, method: string}[]} パス、メソッドの順に並べる */
export function scanApiRoutes(appDir) {
  const apiDir = join(appDir, "api");
  const routes = [];
  for (const file of walk(apiDir)) {
    if (!/[\\/]route\.ts$/.test(file)) continue;
    const dir = relative(appDir, file).split(sep).slice(0, -1);
    const path = `/${dir.join("/")}`;
    const text = stripComments(readFileSync(file, "utf8"));
    const found = new Set();
    for (const m of text.matchAll(/^\s*export\s+(?:async\s+function|function|const|let)\s+([A-Z]+)\b/gm)) {
      if (METHODS.includes(m[1])) found.add(m[1]);
    }
    for (const method of found) routes.push({ path, method });
  }
  return routes.sort((a, b) =>
    a.path === b.path ? METHODS.indexOf(a.method) - METHODS.indexOf(b.method) : a.path < b.path ? -1 : 1,
  );
}

/** @returns {string[]} 重ねず、名前の順。NODE_ENV は除く */
export function scanEnvNames(dirs) {
  const names = new Set();
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      if (!/\.(ts|tsx)$/.test(file)) continue;
      for (const m of readFileSync(file, "utf8").matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        if (m[1] !== "NODE_ENV") names.add(m[1]);
      }
    }
  }
  return [...names].sort();
}
