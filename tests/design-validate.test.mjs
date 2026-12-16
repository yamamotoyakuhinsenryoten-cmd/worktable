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
  mkdirSync(join(dir, "pages"), { recursive: true });
  writeFileSync(join(dir, "pages", "architecture.html"), "");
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
      { name: "drafts", label: "下書き", status: "planned", description: "仮の名前", planned_for: "worktable-media-publish" },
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

test("accepts columns on planned tables", () => {
  const d = design();
  d.tables[2].columns = [{ name: "id", label: "番号", type: "bigint", nullable: false, default: null, description: "番号" }];
  assert.deepEqual(validateDesign(d), []);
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
    { id: "log-draft", label: "下書き", description: "x", mobile: "使えない", desktop: "直す", opens_from: ["main"] },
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
  mkdirSync(join(dir, "pages"));
  writeFileSync(join(dir, "pages", "architecture.html"), "");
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

// ---- 3回目: 方式設計の断片 ----

const SECTIONS = ["system", "environments", "data-stores", "upload", "registration", "auth", "failures", "open-issues"];

function fragment(over = {}, order = SECTIONS) {
  const body = {
    system: '<pre class="graphviz">digraph { a -> b }</pre>',
    upload: '<pre class="mermaid">sequenceDiagram\n  A->>B: x</pre>',
    registration: '<pre class="mermaid">sequenceDiagram\n  A->>B: x</pre>',
    environments:
      '<p><a href="data.html#sessions">s</a> <a href="data.html#er">er</a> <a href="interfaces.html#openai">o</a> ' +
      '<a href="interfaces.html#vercel-cron">c</a> <a href="screens.html#main">m</a> <a href="apis.html#GET--api-sessions">a</a> ' +
      '<a href="glossary.html#作業">g</a> <a href="#open-01">o1</a> <a href="index.html">入口</a></p>',
    "open-issues": '<ol>\n<li id="open-01">a</li>\n<li id="open-02">b</li>\n</ol>',
    ...over,
  };
  return order.map((id) => `<section id="${id}">\n<h2>${id}</h2>\n${body[id] ?? "<p>x</p>"}\n</section>`).join("\n");
}

function archErrors(frag) {
  const d = full();
  d.architecture = frag;
  return validateDesign(d).filter((e) => e.startsWith("architecture.html:"));
}

test("accepts a minimal valid architecture fragment", () => {
  const d = full();
  d.architecture = fragment();
  assert.deepEqual(validateDesign(d), []);
});

test("requires sections in order", () => {
  const missing = archErrors(fragment({}, SECTIONS.filter((s) => s !== "auth")));
  assert.ok(missing.some((e) => e.includes("auth")), missing.join("\n"));
  const swapped = archErrors(fragment({}, ["environments", "system", ...SECTIONS.slice(2)]));
  assert.ok(swapped.some((e) => e.includes("system") || e.includes("environments")), swapped.join("\n"));
  const noH2 = archErrors(fragment().replace("<h2>failures</h2>", "<p>失敗</p>"));
  assert.ok(noH2.some((e) => e.includes("failures") && e.includes("h2")), noH2.join("\n"));
  const stray = archErrors(`<p>外</p>\n${fragment()}`);
  assert.ok(stray.length > 0, "section の外の中身はエラー");
});

test("requires diagrams where agreed", () => {
  const noMermaid = archErrors(fragment({ upload: "<p>x</p>" }));
  assert.ok(noMermaid.some((e) => e.includes("upload") && e.includes("mermaid")), noMermaid.join("\n"));
  const twoMermaid = archErrors(fragment({ registration: '<pre class="mermaid">a</pre><pre class="mermaid">b</pre>' }));
  assert.ok(twoMermaid.some((e) => e.includes("registration")), twoMermaid.join("\n"));
  const noGraphviz = archErrors(fragment({ system: "<p>x</p>" }));
  assert.ok(noGraphviz.some((e) => e.includes("system") && e.includes("graphviz")), noGraphviz.join("\n"));
  const extra = archErrors(fragment({ auth: '<pre class="mermaid">sequenceDiagram</pre>' }));
  assert.ok(extra.some((e) => e.includes("auth")), extra.join("\n"));
});

test("rejects scripts and event attributes", () => {
  for (const bad of [
    "<script>alert(1)</script>",
    '<p onclick="x()">x</p>',
    '<a href="javascript:void(0)">x</a>',
    "<style>p{}</style>",
    '<iframe src="index.html"></iframe>',
    '<link rel="stylesheet" href="a.css">',
  ]) {
    const errors = archErrors(fragment({ auth: bad }));
    assert.ok(errors.length > 0, `${bad} はエラー`);
  }
});

test("rejects links to unknown targets", () => {
  for (const href of [
    "data.html#nosuch",
    "interfaces.html#nosuch",
    "screens.html#nosuch",
    "apis.html#nosuch",
    "glossary.html#nosuch",
    "#nosuch",
    "https://example.com/",
    "other.html",
  ]) {
    const errors = archErrors(fragment({ auth: `<p><a href="${href}">x</a></p>` }));
    assert.ok(errors.some((e) => e.includes(href)), `${href}\n${errors.join("\n")}`);
  }
});

test("open issues have unique ids", () => {
  const dup = archErrors(fragment({ "open-issues": '<ol><li id="open-01">a</li><li id="open-01">b</li></ol>' }));
  assert.ok(dup.some((e) => e.includes("open-01")), dup.join("\n"));
  const bad = archErrors(fragment({ "open-issues": '<ol><li id="open-1">a</li></ol>' }));
  assert.ok(bad.some((e) => e.includes("open-1")), bad.join("\n"));
  const noId = archErrors(fragment({ "open-issues": "<ol><li>a</li></ol>" }));
  assert.ok(noId.some((e) => e.includes("open-issues")), noId.join("\n"));
  const noList = archErrors(fragment({ "open-issues": "<p>なし</p>" }));
  assert.ok(noList.some((e) => e.includes("ol")), noList.join("\n"));
});

test("loadDesign reads the architecture fragment", () => {
  const dir = mkdtempSync(join(tmpdir(), "design-arch-"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data", "tables.yaml"), "tables: []\n");
  writeFileSync(join(dir, "data", "glossary.yaml"), "terms: []\n");
  writeNewEmpty(dir);
  writeFileSync(join(dir, "pages", "architecture.html"), "<section id=\"system\"></section>\n");
  assert.equal(loadDesign(dir).architecture, '<section id="system"></section>\n');
});

// ---- 手直し（2026-12-17）: どこから開くかを複数に ----

test("opens_from accepts a list of screens", () => {
  const d = full();
  d.screens.push({ id: "viewer", label: "拡大表示", description: "x", mobile: "x", desktop: "x", opens_from: ["main", "log-draft"] });
  assert.deepEqual(validateDesign(d), []);
});

test("rejects an unknown screen in opens_from", () => {
  const d = full();
  d.screens[1].opens_from = ["main", "nowhere"];
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.startsWith("screens.yaml: screens[1]") && e.includes("nowhere")), errors.join("\n"));
  for (const bad of ["main", [], ["main", "main"], [""]]) {
    const b = full();
    b.screens[1].opens_from = bad;
    assert.ok(validateDesign(b).some((e) => e.startsWith("screens.yaml: screens[1]") && e.includes("opens_from")), JSON.stringify(bad));
  }
});

// ---- 予定と変更予定（2026-12-17） ----

function withPlanned() {
  const d = full();
  const slug = "worktable-x";
  d.tables[0].columns.push({ name: "memo", label: "メモ", type: "text", nullable: true, default: null, description: "x", status: "planned", planned_for: slug });
  d.tables[0].columns[0].planned_change = "番号の型を変える";
  d.tables[0].columns[0].planned_for = slug;
  d.tables[0].constraints.push({ name: "sessions_memo_check", definition: "CHECK (memo <> '')", status: "planned", planned_for: slug });
  d.tables[0].indexes = [{ name: "sessions_memo_idx", definition: "CREATE INDEX sessions_memo_idx ON public.sessions USING btree (memo)", status: "planned", planned_for: slug }];
  d.tables[1].planned_change = "列を足す";
  d.tables[1].planned_for = slug;
  d.apis.push({ path: "/api/drafts", method: "POST", label: "下書きを保存", description: "x", callers: ["log-draft"], environment: "local", status: "planned", planned_for: slug });
  d.apis[0].planned_change = "並びを変える";
  d.apis[0].planned_for = slug;
  d.screens.push({ id: "history", label: "登録履歴", description: "x", mobile: "x", desktop: "x", opens_from: ["main"], status: "planned", planned_for: slug });
  d.interfaces.push({ id: "github-api", label: "GitHub", direction: "outbound", method: "HTTPS", exchanges: "x", auth: "x", down_impact: "x", status: "planned", planned_for: slug, planned_env: ["GITHUB_APP_KEY"] });
  d.interfaces[0].planned_env = ["OPENAI_ORG"];
  d.interfaces[0].planned_for = slug;
  d.otherEnv.push({ name: "NEW_FLAG", purpose: "x", status: "planned", planned_for: slug });
  return d;
}

test("accepts planned items with planned_for", () => {
  assert.deepEqual(validateDesign(withPlanned()), []);
});

test("planned_for is required", () => {
  const cases = [
    (d) => delete d.apis[3].planned_for,
    (d) => delete d.tables[0].columns[1].planned_for,
    (d) => delete d.tables[0].columns[0].planned_for,
    (d) => delete d.tables[2].planned_for,
    (d) => delete d.screens[2].planned_for,
    (d) => delete d.interfaces[0].planned_for,
    (d) => delete d.otherEnv[2].planned_for,
    (d) => delete d.tables[0].constraints[1].planned_for,
  ];
  cases.forEach((change, i) => {
    const d = withPlanned();
    change(d);
    const errors = validateDesign(d);
    assert.ok(errors.some((e) => e.includes("planned_for")), `case ${i}\n${errors.join("\n")}`);
  });
  const extra = full();
  extra.apis[0].planned_for = "worktable-x";
  assert.ok(validateDesign(extra).some((e) => e.includes("planned_for")), "予定でないものに planned_for は書けない");
  const bad = withPlanned();
  bad.apis[3].planned_for = "Worktable X";
  assert.ok(validateDesign(bad).some((e) => e.includes("planned_for")), "slug の形");
});

test("rejects wrong planned values", () => {
  const d = withPlanned();
  d.tables[0].columns[1].status = "soon";
  d.interfaces[1].planned_env = "X";
  d.apis[3].planned_change = "予定のものは変わらない";
  const errors = validateDesign(d);
  assert.ok(errors.some((e) => e.includes("columns[1]") && e.includes("status")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("interfaces[1]") && e.includes("planned_env")), errors.join("\n"));
  assert.ok(errors.some((e) => e.includes("apis[3]") && e.includes("planned_change")), errors.join("\n"));
});

test("architecture accepts planned marks and rejects other uses", () => {
  const ok = archErrors(fragment({ auth: '<p>今は X。<ins class="planned" data-planned-for="worktable-x">予定: Y にする。</ins></p>\n<div class="planned" data-planned-for="worktable-x"><p>まとまり</p></div>' }));
  assert.deepEqual(ok, []);
  for (const bad of [
    "<p><ins>x</ins></p>",
    '<p><ins class="planned">x</ins></p>',
    '<p><span class="planned" data-planned-for="worktable-x">x</span></p>',
    '<div class="planned other" data-planned-for="worktable-x">x</div>',
    '<p data-planned-for="worktable-x">x</p>',
    '<p><ins class="planned" data-planned-for="Bad Slug">x</ins></p>',
  ]) {
    assert.ok(archErrors(fragment({ auth: bad })).length > 0, bad);
  }
});
