// 設計書の YAML の形と、DB 構造（docs/design/source/）とのずれを確かめる。
// 使い方: npm run design:check
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDesign } from "./lib/load.mjs";
import { validateDesign } from "./lib/validate.mjs";
import { loadDbSchema } from "./lib/source.mjs";
import { diffSchema } from "./lib/schema-diff.mjs";

const designDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs", "design");

try {
  const design = loadDesign(designDir);
  const problems = [...validateDesign(design), ...diffSchema(design.tables, loadDbSchema(join(designDir, "source")))];
  if (problems.length > 0) {
    console.error(`設計書に ${problems.length} 件の問題があります:`);
    for (const line of problems) console.error(`- ${line}`);
    process.exit(1);
  }
  console.log("設計書と DB 構造は一致しています");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
