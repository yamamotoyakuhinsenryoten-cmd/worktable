// 設計書の YAML から、1枚の HTML を作る。ER図は Mermaid（CDN）がブラウザで描く。
// Mermaid が読み込めなくても、表は <script> なしで読める。
import { columnKeys, parseForeignKey, toMermaidEr } from "./er.mjs";

const NOT_YET = "未作成（2回目以降で作る）";
const MERMAID_URL = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";

export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 文章を escape し、「要確認:」で始まるものには目印を付ける */
function prose(text) {
  if (text === null || text === undefined || text === "") return "";
  const value = String(text);
  if (value.trim().startsWith("要確認")) return `<span class="needs-check">${escapeHtml(value.trim())}</span>`;
  return escapeHtml(value);
}

const code = (text) => (text === null || text === undefined ? "" : `<code>${escapeHtml(text)}</code>`);
const list = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const anchor = (name) => `table-${String(name).replace(/[^A-Za-z0-9_-]/g, "_")}`;
const tableLink = (name, known) =>
  known.has(name) ? `<a href="#${anchor(name)}">${escapeHtml(name)}</a>` : escapeHtml(name);
const plannedMark = '<span class="planned">予定</span>';

function renderGlossary(terms, known) {
  if (terms.length === 0) return "<p>まだ用語がありません。</p>";
  const rows = terms
    .map((t) => {
      const confusable = list(t.confusable)
        .map((c) => `<li><strong>${escapeHtml(c.term)}</strong>: ${prose(c.difference)}</li>`)
        .join("");
      return `<tr id="term-${escapeHtml(t.term)}">
<th scope="row">${escapeHtml(t.term)}</th>
<td>${prose(t.meaning)}</td>
<td>${list(t.ui).map(escapeHtml).join("、")}</td>
<td>${list(t.docs).map(escapeHtml).join("、")}</td>
<td>${list(t.code).map(code).join(" ")}</td>
<td>${t.table ? tableLink(t.table, known) : ""}</td>
<td>${confusable ? `<ul>${confusable}</ul>` : ""}</td>
</tr>`;
    })
    .join("\n");
  return `<table class="glossary">
<thead><tr><th>言葉</th><th>意味</th><th>画面での呼び方</th><th>会話・文書での呼び方</th><th>コード・DB での名前</th><th>テーブル</th><th>紛らわしい言葉との違い</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
}

function renderTableSummary(tables) {
  const rows = tables
    .map(
      (t) => `<tr><th scope="row"><a href="#${anchor(t.name)}">${escapeHtml(t.name)}</a></th><td>${escapeHtml(t.label)}</td><td>${
        t.status === "planned" ? plannedMark : "現状"
      }</td><td>${prose(t.description)}</td></tr>`,
    )
    .join("\n");
  return `<table class="summary">
<thead><tr><th>テーブル</th><th>日本語名</th><th>状態</th><th>目的</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
}

function renderNamed(items, caption) {
  if (!items || items.length === 0) return "";
  const rows = items
    .map((i) => `<tr><th scope="row">${code(i.name)}</th><td>${code(i.definition)}</td><td>${prose(i.description)}</td></tr>`)
    .join("\n");
  return `<table class="named">
<caption>${caption}</caption>
<thead><tr><th>名前</th><th>定義</th><th>意味</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
}

function renderTable(table, known) {
  const head = `<h3>${escapeHtml(table.label)}（<code>${escapeHtml(table.name)}</code>）${
    table.status === "planned" ? ` ${plannedMark}` : ""
  }</h3>`;
  const facts = [`<dt>目的</dt><dd>${prose(table.description)}</dd>`];
  if (table.created_by) facts.push(`<dt>作ったところ</dt><dd>${prose(table.created_by)}</dd>`);
  const dl = `<dl>${facts.join("")}</dl>`;
  if (table.status === "planned") {
    return `<section id="${anchor(table.name)}" class="table-def planned-table">\n${head}\n${dl}\n</section>`;
  }

  const keys = columnKeys(table);
  const refs = new Map();
  for (const c of table.constraints ?? []) {
    const fk = parseForeignKey(c.definition);
    if (!fk) continue;
    fk.columns.forEach((col, i) => {
      const target = `${tableLink(fk.refTable, known)}.${escapeHtml(fk.refColumns[i] ?? "")}`;
      refs.set(col, fk.rest ? `${target}<br><small>${escapeHtml(fk.rest)}</small>` : target);
    });
  }
  const rows = (table.columns ?? [])
    .map(
      (c) => `<tr>
<th scope="row"><code>${escapeHtml(c.name)}</code></th>
<td><code>${escapeHtml(c.type)}</code></td>
<td>${c.nullable ? "許す" : "許さない"}</td>
<td>${c.default === null || c.default === undefined ? "" : code(c.default)}</td>
<td>${(keys.get(c.name) ?? []).join(" ")}</td>
<td>${refs.get(c.name) ?? ""}</td>
<td>${list(c.values).map(code).join(" ")}</td>
<td>${prose(c.description)}</td>
</tr>`,
    )
    .join("\n");
  const columns = `<table class="columns">
<caption>列</caption>
<thead><tr><th>列名</th><th>型</th><th>空</th><th>初期値</th><th>キー</th><th>参照先</th><th>取れる値</th><th>意味</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
  const notes = list(table.notes);
  const notesHtml = notes.length
    ? `<h4>気づいたこと</h4>\n<ul class="notes">${notes.map((n) => `<li>${prose(n)}</li>`).join("")}</ul>`
    : "";
  return `<section id="${anchor(table.name)}" class="table-def">
${head}
${dl}
${columns}
${renderNamed(table.constraints, "制約（NOT NULL は列の「空」に表す）")}
${renderNamed(table.indexes, "インデックス")}
${notesHtml}
</section>`;
}

const STYLE = `
:root { --line: #d0d4da; --muted: #5b6470; --bg-head: #f3f5f8; --warn-bg: #fff3cd; --warn-line: #d39e00; --plan: #6f42c1; }
* { box-sizing: border-box; }
body { font-family: system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif; line-height: 1.6; color: #1d2430; margin: 0 auto; padding: 24px 32px 80px; max-width: 1400px; }
h1 { font-size: 1.6rem; margin: 0 0 4px; }
h2 { font-size: 1.3rem; border-bottom: 2px solid #1d2430; padding-bottom: 4px; margin-top: 48px; }
h3 { font-size: 1.1rem; margin-top: 32px; }
h4 { font-size: 1rem; margin: 16px 0 4px; }
.generated { color: var(--muted); margin: 0; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 16px; font-size: 0.9rem; }
caption { text-align: left; font-weight: bold; padding: 4px 0; }
th, td { border: 1px solid var(--line); padding: 4px 8px; text-align: left; vertical-align: top; }
thead th { background: var(--bg-head); white-space: nowrap; }
tbody th { white-space: nowrap; }
code { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 0.85em; background: #f6f8fa; padding: 0 3px; border-radius: 3px; overflow-wrap: anywhere; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 2px 16px; margin: 8px 0; }
dt { font-weight: bold; color: var(--muted); }
dd { margin: 0; }
ul { margin: 4px 0; padding-left: 1.4em; }
.needs-check { background: var(--warn-bg); border-left: 4px solid var(--warn-line); padding: 0 6px; display: inline-block; }
.planned { display: inline-block; color: #fff; background: var(--plan); border-radius: 4px; padding: 0 8px; font-size: 0.8rem; font-weight: bold; vertical-align: middle; }
.planned-table h3 { color: var(--plan); }
.not-yet { color: var(--muted); font-style: italic; }
pre.mermaid { background: #fafbfc; border: 1px solid var(--line); padding: 16px; overflow-x: auto; font-size: 0.8rem; }
nav > ol > li { margin: 2px 0; }
nav ol ol { display: flex; flex-wrap: wrap; gap: 2px 20px; padding-left: 0; list-style: none; margin: 4px 0 8px; }
.legend { color: var(--muted); font-size: 0.9rem; }
.table-def, #glossary { overflow-x: auto; }
.columns td:nth-child(2), .columns td:nth-child(3), .columns td:nth-child(5) { white-space: nowrap; }
.columns td:nth-child(2) code { overflow-wrap: normal; }
td:last-child { min-width: 16em; }
`;

/** @returns {string} */
export function renderHtml(design, { generatedAt }) {
  const known = new Set(design.tables.map((t) => t.name));
  const tocTables = design.tables
    .map((t) => `<li><a href="#${anchor(t.name)}">${escapeHtml(t.label)}（${escapeHtml(t.name)}）</a>${t.status === "planned" ? ` ${plannedMark}` : ""}</li>`)
    .join("");
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Worktable 設計書</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>Worktable 設計書</h1>
<p class="generated">生成日時: ${escapeHtml(generatedAt)}（docs/design/data の YAML から自動で作成。この HTML は直さない）</p>
<p class="legend">${plannedMark} は第2段の予定（列は未定）。<span class="needs-check">要確認: …</span> はコードや文書から読み取れず、確かめていないこと。</p>
</header>
<main>
<section id="toc">
<h2>目次</h2>
<nav>
<ol>
<li><a href="#overview">全体図</a></li>
<li><a href="#glossary">用語一覧</a></li>
<li><a href="#tables">テーブル定義</a><ol>${tocTables}</ol></li>
<li><a href="#api">API一覧</a></li>
<li><a href="#screens">画面一覧</a></li>
<li><a href="#interfaces">IF一覧</a></li>
<li><a href="#architecture">方式設計</a></li>
</ol>
</nav>
</section>
<section id="overview">
<h2>全体図</h2>
<h3>構成図</h3>
<p class="not-yet">${NOT_YET}</p>
<h3>ER図</h3>
<p class="legend">現状のテーブルだけを描く（予定のテーブルは描かない）。線の「||」は必ずつながる、「|o」はつながらないこともある（参照する列が空を許す）。Mermaid が読み込めないときは、元の文字のまま出る。</p>
<pre class="mermaid">${escapeHtml(toMermaidEr(design.tables))}</pre>
</section>
<section id="glossary">
<h2>用語一覧</h2>
${renderGlossary(design.glossary, known)}
</section>
<section id="tables">
<h2>テーブル定義</h2>
${renderTableSummary(design.tables)}
${design.tables.map((t) => renderTable(t, known)).join("\n")}
</section>
<section id="api">
<h2>API一覧</h2>
<p class="not-yet">${NOT_YET}</p>
</section>
<section id="screens">
<h2>画面一覧</h2>
<p class="not-yet">${NOT_YET}</p>
</section>
<section id="interfaces">
<h2>IF一覧</h2>
<p class="not-yet">${NOT_YET}</p>
</section>
<section id="architecture">
<h2>方式設計</h2>
<p class="not-yet">${NOT_YET}</p>
</section>
</main>
<script type="module">
import mermaid from "${MERMAID_URL}";
mermaid.initialize({ startOnLoad: false, securityLevel: "strict", er: { useMaxWidth: false } });
await mermaid.run({ querySelector: "pre.mermaid" });
</script>
</body>
</html>
`;
}
