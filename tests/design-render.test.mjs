import { test } from "node:test";
import assert from "node:assert/strict";
import { toDot } from "../scripts/design/lib/er.mjs";
import { escapeHtml, renderHtml } from "../scripts/design/lib/render.mjs";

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

test("escapes html in descriptions", { todo: "Task 3" }, () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  assert.ok(html.includes("status &lt;&gt; &#39;ready&#39; &amp; &quot;x&quot;"), "description が escape されていない");
  assert.ok(!html.includes("status <> 'ready'"));
});

test("marks needs-confirmation text", { todo: "Task 3" }, () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  assert.match(html, /class="needs-check"[^>]*>要確認: 何かが分からない</);
  assert.match(html, /class="needs-check"[^>]*>要確認: 意味</);
});

test("tables render without script", { todo: "Task 3" }, () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
  assert.match(withoutScripts, /<table[^>]*>[\s\S]*created_at[\s\S]*<\/table>/);
  assert.match(withoutScripts, /<table[^>]*>[\s\S]*まとまりか1回か[\s\S]*<\/table>/);
  const pre = /<pre class="mermaid">([\s\S]*?)<\/pre>/.exec(withoutScripts);
  assert.ok(pre, "ER図の pre がない");
  assert.match(pre[1], /^erDiagram/);
  assert.ok(pre[1].includes("sessions ||--o{ messages : &quot;session_id&quot;"), pre[1]);
});

test("sections are in the agreed order", { todo: "Task 3" }, () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  const headings = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(headings, ["目次", "全体図", "用語一覧", "テーブル定義", "API一覧", "画面一覧", "IF一覧", "方式設計"]);
  const section = (title) => {
    const start = html.indexOf(`>${title}</h2>`);
    const end = html.indexOf("</section>", start);
    return html.slice(start, end);
  };
  for (const title of ["API一覧", "画面一覧", "IF一覧", "方式設計"]) {
    assert.match(section(title), /未作成（2回目以降で作る）/, title);
  }
  assert.match(section("全体図"), /構成図[\s\S]*未作成（2回目以降で作る）/);
});

test("links and generated time", { todo: "Task 3" }, () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  assert.match(html, /2026-12-13 10:00/);
  assert.match(html, /id="table-sessions"/);
  assert.match(html, /href="#table-sessions"/);
  assert.match(html, /href="#tables"/);
  // 用語一覧の対応テーブルからも飛べる
  assert.match(html, /<a href="#table-sessions">sessions<\/a>/);
});
