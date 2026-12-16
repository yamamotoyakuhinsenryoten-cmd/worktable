// DB の構造（列、制約、インデックス。public だけ）を読み、docs/design/source/ の JSON 3つを書き直す。
// 使い方: npm run design:schema（.env.local の DATABASE_URL につなぐ）
// 読むのは構造だけで、テーブルの中のデータは読まない。接続先の文字列や鍵は、画面にもログにも出さない。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { SOURCE_FILES } from "./lib/source.mjs";
import { formatSchemaJson, mergeRows, missingTables, splitQueries } from "./lib/schema-json.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sourceDir = join(root, "docs", "design", "source");

/** public のテーブルの名前（pg_class は、権限のないテーブルも名前は見える） */
const TABLES_QUERY = `SELECT c.relname AS table_name
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY c.relname`;

/** エラーの文から、接続先の文字列を伏せる */
function hideSecrets(message) {
  let text = String(message ?? "");
  const url = process.env.DATABASE_URL;
  if (url) text = text.split(url).join("[非表示]");
  return text.replace(/postgres(?:ql)?:\/\/\S+/gi, "[非表示]");
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL がありません（npm run design:schema は .env.local を読みます）");
  const sql = neon(url);

  const queries = splitQueries(readFileSync(join(sourceDir, "schema-queries.sql"), "utf8"));
  if (queries.length !== 3) throw new Error(`schema-queries.sql の問い合わせは3本のはずです（今: ${queries.length}本）`);
  const results = [];
  for (const query of queries) results.push(await sql.query(query));
  const tables = (await sql.query(TABLES_QUERY)).map((r) => r.table_name);

  // 列が読めないテーブルがあれば、書き直さずに止める（今の接続ユーザーに権限がない）
  const unreadable = missingTables(tables, results[0]);
  if (unreadable.length > 0) {
    throw new Error(`今の接続ユーザーでは、次のテーブルの列が読めません。JSON は書き直していません: ${unreadable.join(", ")}`);
  }

  const kinds = ["columns", "constraints", "indexes"];
  let changed = 0;
  kinds.forEach((kind, i) => {
    const path = join(sourceDir, SOURCE_FILES[kind]);
    const before = readFileSync(path, "utf8");
    const eol = before.includes("\r\n") ? "\r\n" : "\n";
    const after = formatSchemaJson(mergeRows(JSON.parse(before), results[i], kind), eol);
    if (after === before) {
      console.log(`変わっていません: ${SOURCE_FILES[kind]}（${results[i].length} 行）`);
    } else {
      writeFileSync(path, after, "utf8");
      changed += 1;
      console.log(`書き直しました: ${SOURCE_FILES[kind]}（${results[i].length} 行）`);
    }
  });
  console.log(`テーブル ${tables.length} 個の構造を読みました。`);
  if (changed > 0) console.log("npm run design:check を流し、出た違いに合わせて docs/design/data/tables.yaml を直してください。");
}

main().catch((error) => {
  console.error(`DB の構造を読めませんでした: ${hideSecrets(error?.message)}`);
  process.exit(1);
});
