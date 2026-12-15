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
      { name: "drafts", label: "下書き", status: "planned", description: "仮の名前。列は第2段の要件定義の後で決める" },
    ],
    glossary: [
      { term: "作業", meaning: "ひとまとまり", ui: ["作業"], code: ["sessions", "session"], table: "sessions" },
      { term: "投稿", meaning: "要確認: 意味", confusable: [{ term: "作業", difference: "まとまりか1回か" }] },
      { term: "AI の返答", meaning: "AI が返した投稿", table: "messages" },
    ],
  };
}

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

test("renderPages makes the three files", () => {
  assert.deepEqual(Object.keys(pages()).sort(), ["data.html", "glossary.html", "index.html"]);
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
  for (const name of ["API一覧", "画面一覧", "IF一覧", "方式設計"]) {
    assert.match(item(name), /未作成（2回目以降で作る）/, name);
  }
});

test("every page links back to index", () => {
  for (const name of ["glossary.html", "data.html"]) {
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
  assert.match(nav[1], /href="#drafts"[^>]*>下書き（drafts）\s*<span class="planned">予定<\/span>/);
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
