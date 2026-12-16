import { test } from "node:test";
import assert from "node:assert/strict";
import { toDot } from "../scripts/design/lib/er.mjs";
import { escapeHtml, renderPages } from "../scripts/design/lib/render.mjs";

function design() {
  return {
    tables: [
      {
        name: "sessions",
        label: "作業",
        status: "current",
        description: "作業のまとまり",
        created_by: "不明",
        columns: [
          { name: "id", label: "番号", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "created_at", label: "作った日時", type: "timestamp with time zone", nullable: false, default: "now()", description: "作った日時" },
        ],
        constraints: [{ name: "sessions_pkey", definition: "PRIMARY KEY (id)" }],
        indexes: [{ name: "sessions_pkey", definition: "CREATE UNIQUE INDEX sessions_pkey ON public.sessions USING btree (id)" }],
      },
      {
        name: "messages",
        label: "投稿",
        status: "current",
        description: "1回の送信",
        created_by: "不明",
        columns: [
          { name: "id", label: "番号", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "session_id", label: "作業の番号", type: "bigint", nullable: false, default: null, description: "作業" },
          { name: "client_request_id", label: "送信の番号", type: "text", nullable: true, default: null, description: "二重送信を防ぐ番号" },
        ],
        constraints: [
          { name: "messages_pkey", definition: "PRIMARY KEY (id)" },
          { name: "messages_session_id_fkey", definition: "FOREIGN KEY (session_id) REFERENCES sessions(id)" },
        ],
        indexes: [
          { name: "messages_pkey", definition: "CREATE UNIQUE INDEX messages_pkey ON public.messages USING btree (id)" },
          {
            name: "messages_client_request_id_key",
            definition: "CREATE UNIQUE INDEX messages_client_request_id_key ON public.messages USING btree (client_request_id)",
          },
        ],
      },
      {
        name: "message_media",
        label: "写真・動画",
        status: "current",
        description: "要確認: 何かが分からない",
        created_by: "migrations/007_add_message_media.sql",
        columns: [
          { name: "id", label: "番号", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "message_id", label: "投稿の番号", type: "bigint", nullable: true, default: null, description: "投稿" },
          { name: "status", label: "状態", type: "text", nullable: false, default: "'pending'::text", values: ["pending", "ready"], description: "status <> 'ready' & \"x\"" },
        ],
        constraints: [
          { name: "message_media_pkey", definition: "PRIMARY KEY (id)" },
          { name: "message_media_message_id_fkey", definition: "FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE" },
        ],
        indexes: [],
        notes: ["気づいたこと"],
      },
      { name: "drafts", label: "下書き", status: "planned", description: "仮の名前。列は第2段の要件定義の後で決める", planned_for: "worktable-media-publish" },
    ],
    glossary: [
      { term: "作業", meaning: "ひとまとまり", ui: ["作業"], code: ["sessions", "session"], table: "sessions" },
      { term: "投稿", meaning: "要確認: 意味", confusable: [{ term: "作業", difference: "まとまりか1回か" }] },
      { term: "AI の返答", meaning: "AI が返した投稿", table: "messages" },
    ],
    screens: [
      { id: "main", label: "メイン画面", description: "セッションを選んで書く", mobile: "書く、話す", desktop: "書く、話す、ログを生成" },
      { id: "log-draft", label: "下書き", description: "ログを直す", mobile: "使えない", desktop: "直して登録する", opens_from: ["main"] },
      { id: "todos", label: "TODO", description: "x", mobile: "一覧", desktop: "一覧", status: "deprecated", deprecated_reason: "TODO 機能は削除する予定" },
    ],
    interfaces: [
      { id: "openai", label: "OpenAI", direction: "outbound", method: "HTTPS の API", exchanges: "テキスト", auth: "API キー", env: ["OPENAI_API_KEY"], down_impact: "話せない <b>&</b>" },
      { id: "r2", label: "R2", direction: "outbound", method: "S3 互換", exchanges: "画像", auth: "鍵", env: ["R2_KEY"], down_impact: "x" },
      { id: "vercel-cron", label: "Vercel の Cron", direction: "inbound", method: "HTTPS", exchanges: "x", auth: "CRON_SECRET", env: ["CRON_SECRET"], down_impact: "x" },
      { id: "google-drive", label: "Google Drive", direction: "outbound", method: "API", exchanges: "x", auth: "x", down_impact: "x", status: "deprecated", deprecated_reason: "R-31 で使わなくなる" },
    ],
    otherEnv: [{ name: "DATABASE_URL", purpose: "DB の接続先 <x>" }],
    apis: [
      { path: "/api/sessions/[id]", method: "PATCH", label: "セッションを直す", description: "名前 <a> & slug", callers: ["main"], environment: "both", writes: ["sessions"], status: "current" },
      { path: "/api/chat", method: "POST", label: "話す", description: "x", callers: ["main"], environment: "both", reads: ["messages"], writes: ["messages", "r2"], interfaces: ["openai"], status: "current" },
      { path: "/api/sessions", method: "POST", label: "作る", description: "x", callers: ["main", "log-draft"], environment: "local", status: "current" },
      { path: "/api/sessions", method: "GET", label: "一覧", description: "x", callers: ["main"], environment: "both", reads: ["sessions"], status: "current" },
      { path: "/api/cron/cleanup", method: "GET", label: "片づけ", description: "x", callers: ["vercel-cron"], environment: "both", status: "current" },
      { path: "/api/add-log-media", method: "POST", label: "Drive から足す", description: "x", callers: ["log-draft"], environment: "both", interfaces: ["google-drive"], status: "deprecated", deprecated_reason: "R-31 で使わなくなる" },
    ],
    architecture: ARCH,
  };
}

const ARCH_IDS = ["system", "environments", "data-stores", "upload", "registration", "auth", "failures", "open-issues"];
const ARCH = ARCH_IDS.map((id) => {
  const body = {
    system: '<pre class="graphviz">digraph { "画面" -> "API" }</pre>',
    upload: '<pre class="mermaid">sequenceDiagram\n  画面->>API: 送る</pre>',
    registration: '<pre class="mermaid">sequenceDiagram\n  画面->>API: 登録</pre>',
    "open-issues": '<ol>\n<li id="open-01">テスト用の DB</li>\n</ol>',
  }[id] ?? '<p><a href="data.html#sessions">セッション</a></p>';
  return `<section id="${id}">\n<h2>節 ${id}</h2>\n${body}\n</section>`;
}).join("\n\n");

const edgeLine = (dot, from, to) => dot.split("\n").find((l) => l.includes(`"${from}" -> "${to}"`));

test("nodes are titled logical name with physical name", () => {
  const dot = toDot(design().tables);
  assert.match(dot, /^digraph /);
  assert.match(dot, /rankdir=LR/);
  assert.ok(dot.includes("作業（sessions）"), dot);
  assert.ok(dot.includes("写真・動画（message_media）"), dot);
});

test("rows are logical name, type, keys in that order", () => {
  const dot = toDot(design().tables);
  assert.match(dot, /<tr><td[^>]*>作業の番号（session_id）<\/td><td[^>]*>bigint<\/td><td[^>]*>FK<\/td><\/tr>/);
  assert.match(dot, /<tr><td[^>]*>作った日時（created_at）<\/td><td[^>]*>timestamp with time zone<\/td><td[^>]*><\/td><\/tr>/);
  assert.match(dot, /<tr><td[^>]*>送信の番号（client_request_id）<\/td><td[^>]*>text<\/td><td[^>]*>UK<\/td><\/tr>/);
  // 主キーの一意インデックスからは UK を付けない
  assert.match(dot, /<tr><td[^>]*>番号（id）<\/td><td[^>]*>bigint<\/td><td[^>]*>PK<\/td><\/tr>/);
  const both = [
    {
      name: "media_extra",
      label: "追加",
      status: "current",
      columns: [{ name: "media_id", label: "写真・動画の番号", type: "bigint", nullable: false, default: null, description: "x" }],
      constraints: [
        { name: "media_extra_pkey", definition: "PRIMARY KEY (media_id)" },
        { name: "media_extra_media_id_fkey", definition: "FOREIGN KEY (media_id) REFERENCES message_media(id)" },
      ],
    },
  ];
  assert.match(toDot([...design().tables, ...both]), /写真・動画の番号（media_id）<\/td><td[^>]*>bigint<\/td><td[^>]*>PK, FK<\/td>/);
});

test("dot escapes label text", () => {
  const d = design();
  d.tables[0].label = "作業 & <x>";
  d.tables[0].columns[0].label = `<a & "b">`;
  d.tables[0].columns[1].type = "a>b";
  const dot = toDot(d.tables);
  assert.ok(dot.includes("&lt;a &amp; &quot;b&quot;&gt;（id）"), dot);
  assert.ok(dot.includes("作業 &amp; &lt;x&gt;（sessions）"), dot);
  assert.ok(dot.includes(">a&gt;b<"), dot);
  assert.ok(!dot.includes(`<a & "b">`), dot);
});

test("edge ends follow nullability", () => {
  const dot = toDot(design().tables);
  const required = edgeLine(dot, "sessions", "messages");
  assert.ok(required, dot);
  assert.match(required, /dir=both/);
  assert.match(required, /arrowtail=teetee/);
  assert.match(required, /arrowhead=crowodot/);
  assert.match(required, /label="session_id"/);
  const optional = edgeLine(dot, "messages", "message_media");
  assert.ok(optional, dot);
  assert.match(optional, /dir=both/);
  assert.match(optional, /arrowtail=teeodot/);
  assert.match(optional, /arrowhead=crowodot/);
});

test("planned tables are not drawn", () => {
  assert.ok(!toDot(design().tables).includes("drafts"));
});

const pages = () => renderPages(design(), { generatedAt: "2026-12-14 10:00" });
const noScript = (html) => html.replace(/<script[\s\S]*?<\/script>/g, "");
/** id を持つ要素の開始位置から、同じ深さの閉じタグまで（section だけを数える） */
function panel(html, id) {
  const start = html.indexOf(`<section id="${id}"`);
  if (start < 0) return null;
  const end = html.indexOf("<!-- /panel -->", start);
  return html.slice(start, end);
}

test("renderPages makes the seven files", () => {
  assert.deepEqual(Object.keys(pages()).sort(), ["apis.html", "architecture.html", "data.html", "glossary.html", "index.html", "interfaces.html", "screens.html"]);
  for (const html of Object.values(pages())) {
    assert.match(html, /^<!DOCTYPE html>/);
    assert.match(html, /2026-12-14 10:00/);
  }
});

test("index links to every page", () => {
  const index = pages()["index.html"];
  assert.match(index, /<a href="glossary.html">用語一覧<\/a>/);
  assert.match(index, /<a href="data.html">データ設計<\/a>/);
  const items = [...index.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
  const item = (name) => items.find((i) => i.includes(name)) ?? "";
  assert.match(item("用語一覧"), /<\/a>.*\S/, "用語一覧のひと言の説明がない");
  assert.match(item("データ設計"), /<\/a>.*\S/, "データ設計のひと言の説明がない");
  for (const [name, file] of [["API一覧", "apis.html"], ["画面一覧", "screens.html"], ["IF一覧", "interfaces.html"], ["方式設計", "architecture.html"]]) {
    assert.match(item(name), new RegExp(`<a href="${file}">${name}</a>.*\\S`), name);
    assert.doesNotMatch(item(name), /未作成/, name);
  }
});

test("every page links back to index", () => {
  for (const name of ["glossary.html", "data.html", "apis.html", "screens.html", "interfaces.html", "architecture.html"]) {
    assert.match(pages()[name], /<a href="index.html">/, name);
  }
});

test("data page has an er tab and one tab per table", () => {
  const data = pages()["data.html"];
  const nav = /<nav class="tabs"[^>]*>([\s\S]*?)<\/nav>/.exec(data);
  assert.ok(nav, "タブの並びがない");
  const tabs = [...nav[1].matchAll(/<a href="#([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => [m[1], m[2].replace(/<[^>]+>/g, "|").trim()]);
  assert.deepEqual(
    tabs.map((t) => t[0]),
    ["er", "sessions", "messages", "message_media", "drafts"],
  );
  assert.equal(tabs[0][1], "ER図");
  assert.equal(tabs[1][1], "作業（sessions）");
  assert.match(nav[1], /href="#drafts"[^>]*>下書き（drafts）\s*<span class="planned">予定（worktable-media-publish）<\/span>/);
});

test("table tabs have ids matching table names", () => {
  const data = pages()["data.html"];
  assert.ok(panel(data, "er"), "ER図の中身がない");
  for (const name of ["sessions", "messages", "message_media", "drafts"]) {
    assert.ok(panel(data, name), name);
  }
  assert.match(panel(data, "messages"), /client_request_id/);
  assert.ok(!panel(data, "messages").includes("message_media_pkey"), "パネルの境目がずれている");
});

test("table definition columns are in the agreed order", () => {
  const sessions = panel(pages()["data.html"], "sessions");
  const head = /<table class="columns">[\s\S]*?<thead>([\s\S]*?)<\/thead>/.exec(sessions);
  assert.ok(head, sessions);
  const titles = [...head[1].matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(titles, ["論理名（物理名）", "型", "キー", "空を許すか", "初期値", "取れる値", "意味"]);
  assert.match(sessions, /作った日時（<code>created_at<\/code>）/);
  // 参照先はキーの欄に出す
  assert.match(panel(pages()["data.html"], "messages"), /FK → <a href="#sessions">sessions<\/a>\.id/);
});

test("all panels are in the html", () => {
  const data = noScript(pages()["data.html"]);
  for (const id of ["er", "sessions", "messages", "message_media", "drafts"]) {
    const html = panel(data, id);
    assert.ok(html, id);
    assert.doesNotMatch(html.slice(0, html.indexOf(">")), /hidden|display/, `${id} が最初から隠れている`);
  }
  assert.match(panel(data, "message_media"), /<table class="columns">[\s\S]*thumb_key|<table class="columns">[\s\S]*status/);
  // 隠すのはスクリプトが付けるクラスの下だけ
  const style = /<style>([\s\S]*?)<\/style>/.exec(data)[1];
  for (const rule of style.split("}").filter((r) => /display:\s*none/.test(r))) {
    assert.match(rule, /\.tabs-on/, rule);
  }
});

test("er falls back to dot source", () => {
  const data = noScript(pages()["data.html"]);
  const pre = /<pre id="er-source"[^>]*>([\s\S]*?)<\/pre>/.exec(panel(data, "er"));
  assert.ok(pre, "ER図の pre がない");
  assert.match(pre[1], /^digraph /);
  assert.ok(pre[1].includes("作業（sessions）"), pre[1]);
  assert.ok(pre[1].includes("&lt;table"), "DOT のラベルが escape されていない");
  assert.match(pages()["data.html"], /https:\/\/cdn\.jsdelivr\.net\/npm\/@viz-js\/viz@3\.14\.0\/\+esm/);
});

test("glossary links to table tabs and back", () => {
  const { "glossary.html": glossary, "data.html": data } = pages();
  assert.match(glossary, /id="作業"/);
  assert.match(glossary, /<a href="data.html#sessions">/);
  assert.match(data, /<a href="glossary.html#作業">作業<\/a>/);
  // 空白は id に使えないので _ にする
  assert.match(glossary, /id="AI_の返答"/);
  assert.match(panel(data, "messages"), /<a href="glossary.html#AI_の返答">AI の返答<\/a>/);
  assert.ok(!panel(data, "messages").includes("glossary.html#作業"));
});

test("escapes html in descriptions", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  const data = pages()["data.html"];
  assert.ok(data.includes("status &lt;&gt; &#39;ready&#39; &amp; &quot;x&quot;"), "description が escape されていない");
  assert.ok(!data.includes("status <> 'ready'"));
});

test("marks needs-confirmation text", () => {
  const { "glossary.html": glossary, "data.html": data } = pages();
  assert.match(data, /class="needs-check"[^>]*>要確認: 何かが分からない</);
  assert.match(glossary, /class="needs-check"[^>]*>要確認: 意味</);
});

test("dot cells are wide enough for japanese text", () => {
  // Viz.js は日本語の文字幅を狭く見積もるので、セルに幅の下限を付ける（全角は1文字 = 文字の大きさで数える）
  const dot = toDot(design().tables);
  const cell = /<td[^>]*width="(\d+)"[^>]*>作業の番号（session_id）<\/td>/.exec(dot);
  assert.ok(cell, "論理名のセルに width がない");
  assert.ok(Number(cell[1]) >= 8 * 11 + 10 * 6, cell[0]);
  const title = /<td[^>]*width="(\d+)"[^>]*><b>写真・動画（message_media）<\/b>/.exec(dot);
  assert.ok(title, "見出しのセルに width がない");
});

test("page titles do not repeat the site name", () => {
  const p = pages();
  assert.match(p["index.html"], /<title>Worktable 設計書<\/title>/);
  assert.match(p["data.html"], /<title>データ設計 - Worktable 設計書<\/title>/);
});

// ---- 2回目: API一覧・画面一覧・IF一覧 ----

/** id の要素（tr）を1つ取り出す */
function row(html, id) {
  const start = html.indexOf(`<tr id="${id}"`);
  if (start < 0) return null;
  return html.slice(start, html.indexOf("</tr>", start));
}

test("index links to the three list pages", () => {
  const index = pages()["index.html"];
  for (const file of ["apis.html", "screens.html", "interfaces.html"]) assert.match(index, new RegExp(`href="${file}"`));
  assert.equal((index.match(/未作成/g) ?? []).length, 0);
});

test("api page has the agreed columns", () => {
  const apis = pages()["apis.html"];
  const head = /<table class="apis">[\s\S]*?<thead>([\s\S]*?)<\/thead>/.exec(apis);
  assert.ok(head, "API の表がない");
  const titles = [...head[1].matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(titles, ["パス", "メソッド", "何をするか", "呼ぶ画面", "使える環境", "読むデータ", "書くデータ", "外部", "状態"]);
  const ids = [...apis.matchAll(/<tr id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, [
    "POST--api-add-log-media",
    "POST--api-chat",
    "GET--api-cron-cleanup",
    "GET--api-sessions",
    "POST--api-sessions",
    "PATCH--api-sessions--id-",
  ]);
  assert.match(row(apis, "POST--api-sessions"), /ローカルだけ/);
  assert.match(row(apis, "GET--api-sessions"), /本番とローカル/);
});

test("api page links screens, tables and interfaces", () => {
  const chat = row(pages()["apis.html"], "POST--api-chat");
  assert.match(chat, /<a href="screens.html#main">メイン画面<\/a>/);
  assert.match(chat, /<a href="data.html#messages">投稿（messages）<\/a>/);
  assert.match(chat, /<a href="interfaces.html#r2">R2<\/a>/);
  assert.match(chat, /<a href="interfaces.html#openai">OpenAI<\/a>/);
  assert.match(row(pages()["apis.html"], "GET--api-cron-cleanup"), /<a href="interfaces.html#vercel-cron">Vercel の Cron<\/a>/);
});

test("screen page lists the apis it uses", () => {
  const screens = pages()["screens.html"];
  const main = row(screens, "main");
  assert.ok(main, "画面の行がない");
  for (const id of ["POST--api-chat", "GET--api-sessions", "POST--api-sessions", "PATCH--api-sessions--id-"]) {
    assert.match(main, new RegExp(`<a href="apis.html#${id.replace(/[[\]]/g, "\\$&")}">`), id);
  }
  assert.doesNotMatch(main, /add-log-media/);
  const draft = row(screens, "log-draft");
  assert.match(draft, /POST \/api\/add-log-media/);
  assert.match(draft, /<a href="#main">メイン画面<\/a>/, "どこから開くかがない");
  assert.match(draft, /使えない/);
});

test("interface page lists the apis that use it and other env", () => {
  const html = pages()["interfaces.html"];
  assert.match(row(html, "openai"), /<a href="apis.html#POST--api-chat">/);
  assert.match(row(html, "r2"), /<a href="apis.html#POST--api-chat">/);
  assert.match(row(html, "vercel-cron"), /<a href="apis.html#GET--api-cron-cleanup">/);
  assert.match(row(html, "openai"), /OPENAI_API_KEY/);
  const other = /<table class="other-env">([\s\S]*?)<\/table>/.exec(html);
  assert.ok(other, "other_env の表がない");
  assert.ok(html.indexOf('class="other-env"') > html.lastIndexOf('<tr id="'), "other_env の表がページの最後にない");
  assert.match(other[1], /DATABASE_URL/);
});

test("deprecated items are marked with reason", () => {
  const { "apis.html": apis, "screens.html": screens, "interfaces.html": ifs } = pages();
  for (const [html, id, reason] of [
    [apis, "POST--api-add-log-media", "R-31 で使わなくなる"],
    [screens, "todos", "TODO 機能は削除する予定"],
    [ifs, "google-drive", "R-31 で使わなくなる"],
  ]) {
    const r = row(html, id);
    assert.match(r, /class="deprecated"[^>]*>廃止予定</, id);
    assert.ok(r.includes(reason), id);
    assert.match(r.slice(0, r.indexOf(">")), /class="[^"]*is-deprecated/, id);
  }
  assert.doesNotMatch(row(apis, "POST--api-chat"), /廃止予定/);
});

test("escapes html on list pages", () => {
  const { "apis.html": apis, "interfaces.html": ifs } = pages();
  assert.ok(apis.includes("名前 &lt;a&gt; &amp; slug"), "API の説明が escape されていない");
  assert.ok(!apis.includes("名前 <a> & slug"));
  assert.ok(ifs.includes("話せない &lt;b&gt;&amp;&lt;/b&gt;"));
  assert.ok(ifs.includes("DB の接続先 &lt;x&gt;"));
});

// ---- 3回目: 方式設計 ----

const scriptsOf = (html) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map((m) => ({ attrs: m[1], body: m[2] }));
const MERMAID = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
const VIZ = "https://cdn.jsdelivr.net/npm/@viz-js/viz@3.14.0/+esm";

test("index links to the architecture page", () => {
  const index = pages()["index.html"];
  const item = [...index.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]).find((i) => i.includes("方式設計")) ?? "";
  assert.match(item, /<a href="architecture.html">方式設計<\/a>.*\S/);
  for (const [name, html] of Object.entries(pages())) assert.doesNotMatch(html, /未作成/, name);
});

test("every page links to the architecture page", () => {
  for (const name of ["glossary.html", "data.html", "apis.html", "screens.html", "interfaces.html"]) {
    const crumbs = /<p class="crumbs">([\s\S]*?)<\/p>/.exec(pages()[name]);
    assert.ok(crumbs, name);
    assert.match(crumbs[1], /<a href="architecture.html">方式設計<\/a>/, name);
  }
  const own = /<p class="crumbs">([\s\S]*?)<\/p>/.exec(pages()["architecture.html"])[1];
  for (const file of ["glossary.html", "data.html", "apis.html", "screens.html", "interfaces.html"]) assert.match(own, new RegExp(`href="${file}"`));
  assert.doesNotMatch(own, /href="architecture.html"/);
});

test("architecture page embeds the fragment with a table of contents", () => {
  const html = pages()["architecture.html"];
  assert.ok(html.includes(ARCH), "断片がそのまま入っていない");
  const toc = /<nav class="toc"[^>]*>([\s\S]*?)<\/nav>/.exec(html);
  assert.ok(toc, "目次がない");
  assert.ok(html.indexOf(toc[0]) < html.indexOf(ARCH), "目次は断片より上");
  assert.deepEqual([...toc[1].matchAll(/<a href="#([^"]+)">/g)].map((m) => m[1]), ARCH_IDS);
  assert.match(html, /<title>方式設計 - Worktable 設計書<\/title>/);
  assert.match(html, /docs\/design\/pages\/architecture\.html/);
});

test("diagram scripts fail independently", () => {
  const html = pages()["architecture.html"];
  const scripts = scriptsOf(html);
  const viz = scripts.filter((s) => s.body.includes(VIZ));
  const mermaid = scripts.filter((s) => s.body.includes(MERMAID));
  assert.equal(viz.length, 1, "Graphviz のスクリプトは1つ");
  assert.equal(mermaid.length, 1, "Mermaid のスクリプトは1つ");
  for (const [s, own, other] of [[viz[0], "pre.graphviz", MERMAID], [mermaid[0], "pre.mermaid", VIZ]]) {
    assert.match(s.attrs, /type="module"/);
    assert.ok(s.body.includes(own), own);
    assert.ok(!s.body.includes(other), "もう片方の図の部品を読まない");
    assert.match(s.body, /\.catch\(/, "失敗を受け止める");
  }
  assert.match(mermaid[0].body, /startOnLoad:\s*false/);
  assert.match(mermaid[0].body, /mermaid\.run\(/);
  const visible = noScript(html);
  assert.match(visible, /class="[^"]*graphviz-fallback-note[^"]*"[^>]*>図が出ないときは/);
  assert.match(visible, /class="[^"]*mermaid-fallback-note[^"]*"[^>]*>図が出ないときは/);
  assert.match(visible, /<pre class="graphviz">digraph/);
  assert.match(visible, /<pre class="mermaid">sequenceDiagram/);
});

test("er page keeps working", () => {
  const data = pages()["data.html"];
  const viz = scriptsOf(data).filter((s) => s.body.includes(VIZ));
  assert.equal(viz.length, 1);
  assert.match(viz[0].attrs, /type="module"/);
  assert.match(viz[0].body, /\.catch\(/);
  assert.match(noScript(data), /<pre id="er-source" class="[^"]*\bgraphviz\b[^"]*">digraph /);
  assert.match(noScript(data), /graphviz-fallback-note[^>]*>図が出ないときは/);
  assert.ok(!scriptsOf(data).some((s) => s.body.includes(MERMAID)), "データ設計は Mermaid を読まない");
});

test("screen page links every opener", () => {
  const d = design();
  d.screens.push({ id: "viewer", label: "拡大表示", description: "x", mobile: "x", desktop: "x", opens_from: ["main", "log-draft"] });
  const html = renderPages(d, { generatedAt: "2026-12-17 10:00" })["screens.html"];
  const start = html.indexOf('<tr id="viewer"');
  assert.ok(start >= 0, "拡大表示の行がない");
  const row = html.slice(start, html.indexOf("</tr>", start));
  assert.match(row, /<a href="#main">[^<]*<\/a>、<a href="#log-draft">[^<]*<\/a> から開く/, row);
});

test("links inside panels switch tabs and scroll to the tabs", () => {
  const data = pages()["data.html"];
  const script = scriptsOf(data).find((s) => s.body.includes("tabs-on"));
  assert.ok(script, "タブのスクリプトがない");
  assert.match(script.body, /querySelectorAll\("a\[href\^='#'\]"\)/, "タブ以外の # のリンクも受け止める");
  assert.match(script.body, /scrollIntoView\(/, "切り替えたらタブの並びまで戻す");
});

// ---- 予定と変更予定（2026-12-17） ----

function plannedDesign() {
  const d = design();
  const slug = "worktable-x";
  const sessions = d.tables.find((t) => t.name === "sessions");
  sessions.columns.push({ name: "memo", label: "メモ", type: "text", nullable: true, default: null, description: "x", status: "planned", planned_for: slug });
  sessions.columns[0].planned_change = "番号の型を変える";
  sessions.columns[0].planned_for = slug;
  d.apis.push({ path: "/api/drafts", method: "POST", label: "下書きを保存", description: "x", callers: ["log-draft"], environment: "local", status: "planned", planned_for: slug });
  d.screens[0].planned_change = "登録履歴を出す";
  d.screens[0].planned_for = slug;
  d.interfaces[0].planned_env = ["OPENAI_ORG"];
  d.interfaces[0].planned_for = slug;
  d.otherEnv.push({ name: "NEW_FLAG", purpose: "x", status: "planned", planned_for: slug });
  return d;
}
const plannedPages = () => renderPages(plannedDesign(), { generatedAt: "2026-12-17 10:00" });

test("planned items are marked with their slug", () => {
  const p = plannedPages();
  const sessions = panel(p["data.html"], "sessions");
  const memo = sessions.slice(sessions.indexOf("（<code>memo</code>）") - 200, sessions.indexOf("</tr>", sessions.indexOf("（<code>memo</code>）")));
  assert.match(memo, /予定（worktable-x）/);
  assert.match(sessions, /変更予定（worktable-x）[\s\S]*番号の型を変える/);
  assert.match(row(p["apis.html"], "POST--api-drafts"), /予定（worktable-x）/);
  assert.match(row(p["apis.html"], "POST--api-drafts"), /class="is-planned"/);
  assert.match(row(p["screens.html"], "main"), /変更予定（worktable-x）[\s\S]*登録履歴を出す/);
  assert.match(row(p["interfaces.html"], "openai"), /OPENAI_ORG[\s\S]*予定（worktable-x）/);
  const other = p["interfaces.html"].slice(p["interfaces.html"].indexOf('class="other-env"'));
  assert.match(other, /NEW_FLAG[\s\S]*予定（worktable-x）/);
  assert.match(panel(p["data.html"], "drafts"), /予定（worktable-media-publish）/);
});

test("index counts planned items per slug", () => {
  const index = plannedPages()["index.html"];
  const section = /<section id="planned">([\s\S]*?)<\/section>/.exec(index);
  assert.ok(section, "予定の節がない");
  const rowOf = (slug) => [...section[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1]).find((r) => r.includes(slug)) ?? "";
  assert.match(rowOf("worktable-x"), /<td>4<\/td>\s*<td>2<\/td>/, rowOf("worktable-x"));
  assert.match(rowOf("worktable-media-publish"), /<td>1<\/td>\s*<td>0<\/td>/, rowOf("worktable-media-publish"));
  const none = pages()["index.html"];
  assert.match(/<section id="planned">([\s\S]*?)<\/section>/.exec(none)[1], /worktable-media-publish/);
});

test("architecture page shows planned marks", () => {
  const d = design();
  d.architecture = ARCH.replace("<p><a href=\"data.html#sessions\">セッション</a></p>", '<p>今は X。<ins class="planned" data-planned-for="worktable-x">Y にする。</ins></p>');
  const html = renderPages(d, { generatedAt: "2026-12-17 10:00" })["architecture.html"];
  assert.match(html, /ins\.planned::before[^}]*attr\(data-planned-for\)/);
  assert.match(html, /<ins class="planned" data-planned-for="worktable-x">/);
});

test("planned columns are not drawn in er", () => {
  const dot = toDot(plannedDesign().tables);
  assert.ok(!dot.includes("（memo）"), "予定の列は ER図に描かない");
  assert.ok(dot.includes("（id）"));
});
