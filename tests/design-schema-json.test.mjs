import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatSchemaJson, mergeRows, missingTables, ROW_KEYS, splitQueries } from "../scripts/design/lib/schema-json.mjs";

const source = join("docs", "design", "source");
const read = (file) => readFileSync(join(source, file), "utf8");

test("writes schema json in the same order and format", () => {
  for (const kind of ["columns", "constraints", "indexes"]) {
    const file = `db-${kind}.json`;
    const text = read(file);
    const rows = JSON.parse(text);
    // DB は今の JSON と違う並びで返してくる（問い合わせの ORDER BY の並び）
    const fromDb = [...rows].reverse();
    const merged = mergeRows(rows, fromDb, kind);
    assert.deepEqual(merged, rows, kind);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    assert.equal(formatSchemaJson(merged, eol), text, `${kind} の書く形が今の JSON と違う`);
  }
});

test("new rows go after the same table and removed rows are dropped", () => {
  const existing = [
    { table_name: "a", column_name: "id", data_type: "bigint", is_nullable: "NO", column_default: null },
    { table_name: "a", column_name: "old", data_type: "text", is_nullable: "YES", column_default: null },
    { table_name: "b", column_name: "id", data_type: "bigint", is_nullable: "NO", column_default: null },
  ];
  const fromDb = [
    { table_name: "a", column_name: "id", data_type: "bigint", is_nullable: "NO", column_default: null },
    { table_name: "a", column_name: "memo", data_type: "text", is_nullable: "YES", column_default: null },
    { table_name: "b", column_name: "id", data_type: "integer", is_nullable: "NO", column_default: null },
    { table_name: "c", column_name: "id", data_type: "bigint", is_nullable: "NO", column_default: null },
  ];
  const merged = mergeRows(existing, fromDb, "columns");
  assert.deepEqual(merged.map((r) => `${r.table_name}.${r.column_name}`), ["a.id", "a.memo", "b.id", "c.id"]);
  assert.equal(merged[2].data_type, "integer", "中身は DB の値にする");
  assert.deepEqual(Object.keys(merged[0]), ROW_KEYS.columns);
});

test("formats empty lists and key order like the neon export", () => {
  assert.equal(formatSchemaJson([], "\n"), "[]\n");
  const row = { definition: "PRIMARY KEY (id)", table_name: "a", conname: "a_pkey" };
  assert.equal(formatSchemaJson(mergeRows([], [row], "constraints"), "\n"), '[{\n  "table_name": "a",\n  "conname": "a_pkey",\n  "definition": "PRIMARY KEY (id)"\n}]\n');
});

test("finds tables whose columns cannot be read", () => {
  const columns = [{ table_name: "a" }, { table_name: "a" }, { table_name: "b" }];
  assert.deepEqual(missingTables(["a", "b", "c"], columns), ["c"]);
  assert.deepEqual(missingTables(["a"], columns), []);
});

test("reads the three queries from schema-queries.sql", () => {
  const queries = splitQueries(read("schema-queries.sql"));
  assert.equal(queries.length, 3);
  assert.match(queries[0], /information_schema\.columns/);
  assert.match(queries[1], /pg_constraint/);
  assert.match(queries[2], /pg_indexes/);
  for (const q of queries) assert.doesNotMatch(q, /--/);
});
