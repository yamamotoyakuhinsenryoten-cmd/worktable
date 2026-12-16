import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateDesign } from "../scripts/design/lib/validate.mjs";
import { loadDesign } from "../scripts/design/lib/load.mjs";

function writeNewEmpty(dir) {
  writeFileSync(join(dir, "data", "apis.yaml"), "apis: []\n");
  writeFileSync(join(dir, "data", "screens.yaml"), "screens: []\n");
  writeFileSync(join(dir, "data", "interfaces.yaml"), "interfaces: []\nother_env: []\n");
}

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
  writeNewEmpty(dir);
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
  writeNewEmpty(dir);
  assert.throws(() => loadDesign(dir), /tables\.yaml.*tables/);
});

// ---- 2回目: API一覧・画面一覧・IF一覧 ----

function full() {
  const d = design();
  d.screens = [
    { id: "main", label: "メイン画面", description: "セッションを選んで書く", mobile: "書く", desktop: "書く、ログを生成" },
    { id: "log-draft", label: "下書き", description: "x", mobile: "使えない", desktop: "直す", opens_from: "main" },
  ];
  d.interfaces = [
    { id: "openai", label: "OpenAI", direction: "outbound", method: "HTTPS の API", exchanges: "x", auth: "API キー", env: ["OPENAI_API_KEY"], down_impact: "話せない" },
    { id: "r2", label: "R2", direction: "outbound", method: "S3 互換の API", exchanges: "x", auth: "鍵", env: ["R2_KEY", "CRON_SECRET"], down_impact: "x" },
    { id: "vercel-cron", label: "Vercel の Cron", direction: "inbound", method: "HTTPS", exchanges: "x", auth: "鍵", env: ["CRON_SECRET"], down_impact: "x" },
  ];
  d.otherEnv = [{ name: "DATABASE_URL", purpose: "DB の接続先" }, { name: "CRON_SECRET", purpose: "重ねて書いてもよい" }];
  d.apis = [
    { path: "/api/sessions", method: "GET", label: "一覧", description: "x", callers: ["main"], environment: "both", reads: ["sessions"], status: "current" },
    { path: "/api/chat", method: "POST", label: "話す", description: "x", callers: ["main", "log-draft"], environment: "both", reads: ["messages"], writes: ["messages", "r2"], interfaces: ["openai"], status: "current", notes: ["x"] },
    { path: "/api/cron/x", method: "GET", label: "片づけ", description: "x", callers: ["vercel-cron"], environment: "both", status: "deprecated", deprecated_reason: "なくす" },
  ];
  return d;
}

test("accepts valid apis, screens and interfaces", () => {
  assert.deepEqual(validateDesign(full()), []);
});

test("rejects unknown references", () => {
  const d = full();
  d.apis[0].callers = ["nowhere"];
  d.apis[0].reads = ["no_table"];
  d.apis[1].interfaces = ["vercel-cron"];
  d.apis[1].writes = ["no_store"];
  const errors = validateDesign(d);
  for (const name of ["nowhere", "no_table", "vercel-cron", "no_store"]) {
    assert.ok(errors.some((e) => e.startsWith("apis.yaml:") && e.includes(name)), `${name}\n${errors.join("\n")}`);
  }
});

test("requires deprecated_reason for deprecated items", () => {
  const d = full();
  delete d.apis[2].deprecated_reason;
  d.screens[0].status = "deprecated";
  d.interfaces[0].status = "deprecated";
  const errors = validateDesign(d);
  for (const file of ["apis.yaml", "screens.yaml", "interfaces.yaml"]) {
    assert.ok(errors.some((e) => e.startsWith(file) && e.includes("deprecated_reason")), `${file}\n${errors.join("\n")}`);
  }
});

test("rejects duplicate api path and method", () => {
  const d = full();
  d.apis.push({ ...d.apis[0] });
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.startsWith("apis.yaml: apis[3]") && e.includes("GET /api/sessions")), errors.join("\n"));
  // 同じパスでもメソッドが違えばよい
  const ok = full();
  ok.apis.push({ ...ok.apis[0], method: "POST" });
  assert.deepEqual(validateDesign(ok), []);
});

test("rejects unknown keys in the new files", () => {
  const d = full();
  d.apis[0].caller = ["main"];
  d.screens[1].mobil = "x";
  d.interfaces[2].envs = [];
  d.otherEnv[0].note = "x";
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("apis.yaml: apis[0]: 知らないキー caller")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("screens.yaml: screens[1]: 知らないキー mobil")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("interfaces.yaml: interfaces[2]: 知らないキー envs")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("interfaces.yaml: other_env[0]: 知らないキー note")), errors.join("\n"));
});

test("rejects wrong values in the new files", () => {
  const d = full();
  d.apis[0].method = "FETCH";
  d.apis[0].environment = "prod";
  delete d.screens[0].mobile;
  d.screens[1].id = "Log Draft";
  d.interfaces[0].direction = "both";
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.startsWith("apis.yaml: apis[0]") && e.includes("method")), errors.join("\n"));
  assert.ok(errors.some((e) => e.startsWith("apis.yaml: apis[0]") && e.includes("environment")), errors.join("\n"));
  assert.ok(errors.some((e) => e.startsWith("screens.yaml: screens[0]") && e.includes("mobile")), errors.join("\n"));
  assert.ok(errors.some((e) => e.startsWith("screens.yaml: screens[1]") && e.includes("id")), errors.join("\n"));
  assert.ok(errors.some((e) => e.startsWith("interfaces.yaml: interfaces[0]") && e.includes("direction")), errors.join("\n"));
});

function writeDesignDir(files) {
  const dir = mkdtempSync(join(tmpdir(), "design-"));
  mkdirSync(join(dir, "data"));
  const all = {
    "tables.yaml": "tables: []\n",
    "glossary.yaml": "terms: []\n",
    "apis.yaml": "apis: []\n",
    "screens.yaml": "screens: []\n",
    "interfaces.yaml": "interfaces: []\nother_env: []\n",
    ...files,
  };
  for (const [name, text] of Object.entries(all)) writeFileSync(join(dir, "data", name), text);
  return dir;
}

test("loadDesign reads the new files", () => {
  const dir = writeDesignDir({
    "apis.yaml": "apis:\n  - path: /api/x\n",
    "interfaces.yaml": "interfaces:\n  - id: a\nother_env:\n  - name: B\n",
  });
  const loaded = loadDesign(dir);
  assert.equal(loaded.apis[0].path, "/api/x");
  assert.deepEqual(loaded.screens, []);
  assert.equal(loaded.interfaces[0].id, "a");
  assert.equal(loaded.otherEnv[0].name, "B");
});

test("interfaces file allows only interfaces and other_env at the top", () => {
  assert.throws(() => loadDesign(writeDesignDir({ "interfaces.yaml": "interfaces: []\nother_env: []\nextra: []\n" })), /interfaces\.yaml.*extra/);
  assert.throws(() => loadDesign(writeDesignDir({ "interfaces.yaml": "interfaces: []\n" })), /interfaces\.yaml.*other_env/);
  assert.throws(() => loadDesign(writeDesignDir({ "screens.yaml": "screen: []\n" })), /screens\.yaml/);
});
