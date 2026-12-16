// 設計書の YAML の形と、DB 構造（docs/design/source/）・コード（app/ と lib/ の API と環境変数）とのずれを確かめる。
// 使い方: npm run design:check
//         npm run design:check -- --done <slug>（その要件定義書の予定と変更予定が残っていたら落とす。実装の最後に流す）
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDesign } from "./lib/load.mjs";
import { validateDesign } from "./lib/validate.mjs";
import { loadDbSchema } from "./lib/source.mjs";
import { diffSchema } from "./lib/schema-diff.mjs";
import { scanApiRoutes, scanEnvNames } from "./lib/code-scan.mjs";
import { diffCode } from "./lib/code-diff.mjs";
import { doneProblems } from "./lib/planned.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const designDir = join(root, "docs", "design");

/** --done <slug> を読む。なければ null */
function doneSlug(args) {
  const at = args.indexOf("--done");
  if (at < 0) return null;
  const slug = args[at + 1];
  if (!slug || slug.startsWith("--")) throw new Error("--done の後に要件定義書の slug を書いてください（例: npm run design:check -- --done worktable-media-publish）");
  return slug;
}

try {
  const done = doneSlug(process.argv.slice(2));
  const design = loadDesign(designDir);
  const code = {
    routes: scanApiRoutes(join(root, "app")),
    envNames: scanEnvNames([join(root, "app"), join(root, "lib")]),
  };
  const problems = [
    ...validateDesign(design),
    ...diffSchema(design.tables, loadDbSchema(join(designDir, "source"))),
    ...diffCode(design, code),
    ...(done ? doneProblems(design, done) : []),
  ];
  if (problems.length > 0) {
    console.error(`設計書に ${problems.length} 件の問題があります:`);
    for (const line of problems) console.error(`- ${line}`);
    process.exit(1);
  }
  console.log("設計書と DB 構造・コードは一致しています");
  if (done) console.log(`${done} の予定と変更予定は残っていません`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
