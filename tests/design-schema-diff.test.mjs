import { test } from "node:test";
import assert from "node:assert/strict";
import { diffSchema } from "../scripts/design/lib/schema-diff.mjs";

function db() {
  return {
    columns: [
      { table_name: "todos", column_name: "id", data_type: "integer", is_nullable: "NO", column_default: null },
      { table_name: "todos", column_name: "title", data_type: "text", is_nullable: "NO", column_default: null },
      { table_name: "todos", column_name: "note", data_type: "text", is_nullable: "YES", column_default: "''::text" },
    ],
    constraints: [
      { table_name: "todos", conname: "todos_id_not_null", definition: "NOT NULL id" },
      { table_name: "todos", conname: "todos_pkey", definition: "PRIMARY KEY (id)" },
    ],
    indexes: [
      { tablename: "todos", indexdef: "CREATE UNIQUE INDEX todos_pkey ON public.todos USING btree (id)" },
    ],
  };
}

function tables() {
  return [
    {
      name: "todos",
      status: "current",
      columns: [
        { name: "id", type: "integer", nullable: false, default: null },
        { name: "title", type: "text", nullable: false, default: null },
        { name: "note", type: "text", nullable: true, default: "''::text" },
      ],
      constraints: [{ name: "todos_pkey", definition: "PRIMARY KEY (id)" }],
      indexes: [{ name: "todos_pkey", definition: "CREATE UNIQUE INDEX todos_pkey ON public.todos USING btree (id)" }],
    },
  ];
}

test("matches when yaml and db agree", () => {
  assert.deepEqual(diffSchema(tables(), db()), []);
});

test("reports a db table missing from yaml", () => {
  const lines = diffSchema([], db());
  assert.equal(lines.length, 1);
  assert.match(lines[0], /todos/);
});

test("reports a yaml current table missing from db", () => {
  const t = tables();
  t.push({ name: "drafts", status: "current", columns: [], constraints: [], indexes: [] });
  const lines = diffSchema(t, db());
  assert.equal(lines.length, 1);
  assert.match(lines[0], /drafts/);

  const p = tables();
  p.push({ name: "drafts", status: "planned" });
  assert.deepEqual(diffSchema(p, db()), []);
});

test("reports column type, nullable and default differences", () => {
  const t = tables();
  t[0].columns[0].type = "bigint";
  t[0].columns[1].nullable = true;
  t[0].columns[2].default = null;
  const lines = diffSchema(t, db());
  assert.equal(lines.length, 3);
  const type = lines.find((l) => l.includes("型"));
  assert.ok(type && /todos/.test(type) && /\bid\b/.test(type) && /bigint/.test(type) && /integer/.test(type), type);
  const nul = lines.find((l) => l.includes("空を許す"));
  assert.ok(nul && /todos/.test(nul) && /title/.test(nul) && /true/.test(nul) && /false/.test(nul), nul);
  const def = lines.find((l) => l.includes("初期値"));
  assert.ok(def && /todos/.test(def) && /note/.test(def) && /null/.test(def) && /''::text/.test(def), def);
});

test("reports a column missing on either side", () => {
  const t = tables();
  t[0].columns.pop();
  t[0].columns.push({ name: "extra", type: "text", nullable: true, default: null });
  const lines = diffSchema(t, db());
  assert.equal(lines.length, 2);
  assert.ok(lines.some((l) => /note/.test(l)));
  assert.ok(lines.some((l) => /extra/.test(l)));
});

test("ignores NOT NULL constraints", () => {
  const d = db();
  d.constraints.push({ table_name: "todos", conname: "todos_title_not_null", definition: "NOT NULL title" });
  assert.deepEqual(diffSchema(tables(), d), []);
});

test("reports constraint and index differences", () => {
  const t = tables();
  // 空白の違いだけなら一致とみなす
  t[0].constraints[0].definition = "  PRIMARY   KEY (id) ";
  assert.deepEqual(diffSchema(t, db()), []);

  t[0].constraints[0].definition = "PRIMARY KEY (title)";
  t[0].constraints.push({ name: "todos_extra_check", definition: "CHECK (true)" });
  t[0].indexes = [];
  const d = db();
  d.indexes.push({ tablename: "todos", indexdef: "CREATE INDEX todos_created_idx ON public.todos USING btree (id DESC)" });
  const lines = diffSchema(t, d);
  assert.equal(lines.length, 4, lines.join("\n"));
  assert.ok(lines.some((l) => /todos_pkey/.test(l) && /制約/.test(l)));
  assert.ok(lines.some((l) => /todos_extra_check/.test(l)));
  assert.ok(lines.some((l) => /todos_pkey/.test(l) && /インデックス/.test(l)));
  assert.ok(lines.some((l) => /todos_created_idx/.test(l)));
});
