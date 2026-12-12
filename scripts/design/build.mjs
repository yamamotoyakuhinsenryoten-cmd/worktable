// 設計書の YAML から、1枚の HTML（docs/design/dist/index.html）を作る。
// 使い方: npm run design:build
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDesign } from "./lib/load.mjs";
import { validateDesign } from "./lib/validate.mjs";
import { renderHtml } from "./lib/render.mjs";

const designDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "design");

function localTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

try {
  const design = loadDesign(designDir);
  const errors = validateDesign(design);
  if (errors.length > 0) {
    console.error(`設計書に ${errors.length} 件の問題があります:`);
    for (const line of errors) console.error(`- ${line}`);
    process.exit(1);
  }
  const outDir = join(designDir, "dist");
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, "index.html");
  writeFileSync(outFile, renderHtml(design, { generatedAt: localTime(new Date()) }));
  console.log(`作りました: ${outFile}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
