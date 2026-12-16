// DB から読んだ構造を、docs/design/source/ の JSON 3つに書く形にする（DB にはつながない部分）。
// 書く形は Neon の SQL Editor の書き出しと同じ。並びは今の JSON をそのまま保ち、変わっていなければ差分が出ないようにする。

/** 3つの JSON の、行のキーとその並び（schema-queries.sql の SELECT の並び） */
export const ROW_KEYS = {
  columns: ["table_name", "column_name", "data_type", "is_nullable", "column_default"],
  constraints: ["table_name", "conname", "definition"],
  indexes: ["tablename", "indexdef"],
};

const tableOf = (row) => row.table_name ?? row.tablename;
/** 行を見分ける名前（テーブルと、列名・制約名・インデックスの定義） */
const KEY = {
  columns: (r) => `${r.table_name}\u0000${r.column_name}`,
  constraints: (r) => `${r.table_name}\u0000${r.conname}`,
  indexes: (r) => `${r.tablename}\u0000${/INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(\S+)\s+ON\s/i.exec(r.indexdef)?.[1] ?? r.indexdef}`,
};

const pick = (row, keys) => Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));

/**
 * DB から読んだ行を、今の JSON の並びに合わせる。
 * 1. 今の JSON にある行は、その位置のまま、中身を DB の値にする（DB になくなった行は消す）
 * 2. 新しい行は、同じテーブルの最後の行の後ろに、DB が返した順で入れる（新しいテーブルは最後に足す）
 * @param {object[]} existing 今の JSON
 * @param {object[]} fromDb DB から読んだ行
 * @param {"columns" | "constraints" | "indexes"} kind
 */
export function mergeRows(existing, fromDb, kind) {
  const keyOf = KEY[kind];
  const keys = ROW_KEYS[kind];
  const db = new Map(fromDb.map((r) => [keyOf(r), pick(r, keys)]));
  const out = existing.filter((r) => db.has(keyOf(r))).map((r) => db.get(keyOf(r)));
  const placed = new Set(out.map(keyOf));
  for (const row of fromDb) {
    const k = keyOf(row);
    if (placed.has(k)) continue;
    placed.add(k);
    const table = tableOf(row);
    let at = -1;
    out.forEach((r, i) => {
      if (tableOf(r) === table) at = i;
    });
    out.splice(at < 0 ? out.length : at + 1, 0, db.get(k));
  }
  return out;
}

/** Neon の SQL Editor の書き出しと同じ形（[{ … }, { … }]、2つの空白で字下げ、最後に改行）にする */
export function formatSchemaJson(rows, eol = "\n") {
  const text = rows.length === 0 ? "[]" : `[${rows.map((r) => JSON.stringify(r, null, 2)).join(", ")}]`;
  return `${text}\n`.replace(/\n/g, eol);
}

/** 列を読めなかったテーブル（information_schema は、権限のないテーブルの列を返さない） */
export function missingTables(allTables, columns) {
  const seen = new Set(columns.map((c) => c.table_name));
  return allTables.filter((t) => !seen.has(t));
}

/** schema-queries.sql から、コメントを除いた問い合わせを順に取り出す */
export function splitQueries(sqlText) {
  return sqlText
    .replace(/--[^\n]*/g, "")
    .split(";")
    .map((q) => q.trim().replace(/\s+/g, " "))
    .filter(Boolean);
}
