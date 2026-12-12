import { test } from "node:test";
import assert from "node:assert/strict";
import { toMermaidEr } from "../scripts/design/lib/er.mjs";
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
          { name: "id", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "created_at", type: "timestamp with time zone", nullable: false, default: "now()", description: "作った日時" },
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
          { name: "id", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "session_id", type: "bigint", nullable: false, default: null, description: "作業" },
          { name: "client_request_id", type: "text", nullable: true, default: null, description: "二重送信を防ぐ番号" },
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
          { name: "id", type: "bigint", nullable: false, default: null, description: "番号" },
          { name: "message_id", type: "bigint", nullable: true, default: null, description: "投稿" },
          { name: "status", type: "text", nullable: false, default: "'pending'::text", values: ["pending", "ready"], description: "status <> 'ready' & \"x\"" },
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

test("er draws a relationship per foreign key", () => {
  const er = toMermaidEr(design().tables);
  assert.match(er, /^erDiagram/);
  assert.ok(er.includes('sessions ||--o{ messages : "session_id"'), er);
  assert.ok(er.includes('messages |o--o{ message_media : "message_id"'), er);
});

test("mermaid types have no spaces", () => {
  const er = toMermaidEr(design().tables);
  assert.ok(er.includes("timestamp_with_time_zone created_at"), er);
  assert.ok(!er.includes("timestamp with time zone"), er);
  assert.match(er, /bigint id PK/);
  assert.match(er, /bigint session_id FK/);
  assert.match(er, /text client_request_id UK/);
  // 主キーの一意インデックスからは UK を付けない
  assert.doesNotMatch(er, /bigint id PK, ?UK/);
});

test("planned tables are listed but not drawn", () => {
  const d = design();
  assert.ok(!toMermaidEr(d.tables).includes("drafts"));
  const html = renderHtml(d, { generatedAt: "2026-12-13 10:00" });
  assert.match(html, /drafts/);
  assert.match(html, /class="planned"[^>]*>予定</);
});

test("escapes html in descriptions", () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  assert.ok(html.includes("status &lt;&gt; &#39;ready&#39; &amp; &quot;x&quot;"), "description が escape されていない");
  assert.ok(!html.includes("status <> 'ready'"));
});

test("marks needs-confirmation text", () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  assert.match(html, /class="needs-check"[^>]*>要確認: 何かが分からない</);
  assert.match(html, /class="needs-check"[^>]*>要確認: 意味</);
});

test("tables render without script", () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/g, "");
  assert.match(withoutScripts, /<table[^>]*>[\s\S]*created_at[\s\S]*<\/table>/);
  assert.match(withoutScripts, /<table[^>]*>[\s\S]*まとまりか1回か[\s\S]*<\/table>/);
  const pre = /<pre class="mermaid">([\s\S]*?)<\/pre>/.exec(withoutScripts);
  assert.ok(pre, "ER図の pre がない");
  assert.match(pre[1], /^erDiagram/);
  assert.ok(pre[1].includes("sessions ||--o{ messages : &quot;session_id&quot;"), pre[1]);
});

test("sections are in the agreed order", () => {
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

test("links and generated time", () => {
  const html = renderHtml(design(), { generatedAt: "2026-12-13 10:00" });
  assert.match(html, /2026-12-13 10:00/);
  assert.match(html, /id="table-sessions"/);
  assert.match(html, /href="#table-sessions"/);
  assert.match(html, /href="#tables"/);
  // 用語一覧の対応テーブルからも飛べる
  assert.match(html, /<a href="#table-sessions">sessions<\/a>/);
});
