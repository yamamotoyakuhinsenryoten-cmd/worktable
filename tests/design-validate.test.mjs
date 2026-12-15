import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateDesign } from "../scripts/design/lib/validate.mjs";
import { loadDesign } from "../scripts/design/lib/load.mjs";

function design() {
  return {
    tables: [
      {
        name: "sessions",
        label: "作業",
        status: "current",
        description: "作業",
        created_by: "不明",
        columns: [{ name: "id", label: "番号", type: "bigint", nullable: false, default: null, description: "番号" }],
        constraints: [{ name: "sessions_pkey", definition: "PRIMARY KEY (id)" }],
        indexes: [],
      },
      {
        name: "messages",
        label: "投稿",
        status: "current",
        description: "投稿",
        created_by: "不明",
        columns: [
          { name: "id", label: "番号", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "session_id", label: "作業の番号", type: "bigint", nullable: false, default: null, description: "作業", values: [] },
        ],
        constraints: [
          { name: "messages_session_id_fkey", definition: "FOREIGN KEY (session_id) REFERENCES sessions(id)", description: "x" },
        ],
      },
      { name: "drafts", label: "下書き", status: "planned", description: "仮の名前" },
    ],
    glossary: [
      { term: "作業", meaning: "ひとまとまり", ui: ["作業"], code: "sessions", table: "sessions" },
      { term: "投稿", meaning: "1回の送信", confusable: [{ term: "作業", difference: "まとまりか1回か" }] },
    ],
  };
}

test("accepts a valid current table and a planned table", () => {
  assert.deepEqual(validateDesign(design()), []);
});

test("rejects unknown keys with a path", () => {
  const d = design();
  d.tables[1].columns[1].nulable = true;
  const errors = validateDesign(d);
  assert.ok(
    errors.some((e) => e.includes("tables.yaml: tables[1].columns[1]: 知らないキー nulable")),
    errors.join("\n"),
  );
  const g = design();
  g.glossary[0].tabel = "sessions";
  assert.ok(validateDesign(g).some((e) => e.includes("glossary.yaml: terms[0]: 知らないキー tabel")));
  const top = design();
  top.tables[0].colums = [];
  assert.ok(validateDesign(top).some((e) => e.includes("tables.yaml: tables[0]: 知らないキー colums")));
});

test("requires fields for current tables", () => {
  const d = design();
  delete d.tables[0].label;
  delete d.tables[0].columns[0].nullable;
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("tables[0]") && e.includes("label")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("tables[0].columns[0]") && e.includes("nullable")), errors.join("\n"));
});

test("requires column labels for current tables", () => {
  const d = design();
  delete d.tables[0].columns[0].label;
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("tables[0].columns[0]") && e.includes("label")), errors.join("\n"));
  const blank = design();
  blank.tables[1].columns[1].label = " ";
  assert.ok(validateDesign(blank).some((e) => e.includes("tables[1].columns[1]") && e.includes("label")));
});

test("rejects wrong value kinds", () => {
  const d = design();
  d.tables[0].status = "draft";
  d.tables[0].columns[0].nullable = "no";
  d.tables[0].columns[0].default = 0;
  d.glossary[0].ui = "作業";
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("tables[0]") && e.includes("status")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("columns[0]") && e.includes("nullable")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("columns[0]") && e.includes("default")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("terms[0]") && e.includes("ui")), errors.join("\n"));
});

test("rejects columns on planned tables", () => {
  const d = design();
  d.tables[2].columns = [];
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("tables[2]") && e.includes("columns")), errors.join("\n"));
});

test("rejects a foreign key to an unknown table", () => {
  const d = design();
  d.tables[1].constraints[0].definition = "FOREIGN KEY (x) REFERENCES nosuch(id)";
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("nosuch")), errors.join("\n"));
});

test("rejects a glossary term pointing to an unknown table", () => {
  const d = design();
  d.glossary[0].table = "nosuch";
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("glossary.yaml") && e.includes("nosuch")), errors.join("\n"));
});

test("rejects duplicate table names and duplicate terms", () => {
  const d = design();
  d.tables.push({ ...d.tables[2] });
  d.glossary.push({ term: "作業", meaning: "重複" });
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("tables.yaml") && e.includes("drafts")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("glossary.yaml") && e.includes("作業")), errors.join("\n"));
});

test("loadDesign reads both files and names the file on a syntax error", () => {
  const dir = mkdtempSync(join(tmpdir(), "design-"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data", "tables.yaml"), "tables:\n  - name: a\n    status: planned\n");
  writeFileSync(join(dir, "data", "glossary.yaml"), "terms: []\n");
  const loaded = loadDesign(dir);
  assert.equal(loaded.tables[0].name, "a");
  assert.deepEqual(loaded.glossary, []);

  writeFileSync(join(dir, "data", "glossary.yaml"), "terms:\n  - term: a\n   meaning: [\n");
  assert.throws(() => loadDesign(dir), /glossary\.yaml/);
});

test("loadDesign rejects a missing top-level key", () => {
  const dir = mkdtempSync(join(tmpdir(), "design-"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data", "tables.yaml"), "table:\n  - name: a\n");
  writeFileSync(join(dir, "data", "glossary.yaml"), "terms: []\n");
  assert.throws(() => loadDesign(dir), /tables\.yaml.*tables/);
});
