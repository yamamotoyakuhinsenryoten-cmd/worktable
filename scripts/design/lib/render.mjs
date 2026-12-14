// 設計書の YAML から、設計書ごとの HTML（入口、用語一覧、データ設計）を作る。
// ER図は Viz.js（Graphviz、CDN）がブラウザで描く。スクリプトが動かなくても、表はすべて読める。
import { columnKeys, parseForeignKey, toDot } from "./er.mjs";

const NOT_YET = "未作成（2回目以降で作る）";
const SITE = "Worktable 設計書";
const VIZ_URL = "https://cdn.jsdelivr.net/npm/@viz-js/viz@3.14.0/+esm";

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
/** 用語の id。用語の文字をそのまま使う。ただし空白は id に使えないので _ にする */
const termId = (term) => String(term).replace(/\s+/g, "_");
/** テーブルのタブへのリンク。prefix は別ページから飛ぶときの "data.html" */
const tableLink = (name, known, prefix = "") =>
  known.has(name) ? `<a href="${prefix}#${escapeHtml(name)}">${escapeHtml(name)}</a>` : escapeHtml(name);
const plannedMark = '<span class="planned">予定</span>';
const named = (label, name) => `${escapeHtml(label)}（${escapeHtml(name)}）`;

// ---- 用語一覧 ----

function renderGlossary(terms, known) {
  if (terms.length === 0) return "<p>まだ用語がありません。</p>";
  const rows = terms
    .map((t) => {
      const confusable = list(t.confusable)
        .map((c) => `<li><strong>${escapeHtml(c.term)}</strong>: ${prose(c.difference)}</li>`)
        .join("");
      return `<tr id="${escapeHtml(termId(t.term))}">
<th scope="row">${escapeHtml(t.term)}</th>
<td>${prose(t.meaning)}</td>
<td>${list(t.ui).map(escapeHtml).join("、")}</td>
<td>${list(t.docs).map(escapeHtml).join("、")}</td>
<td>${list(t.code).map(code).join(" ")}</td>
<td>${t.table ? tableLink(t.table, known, "data.html") : ""}</td>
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

// ---- データ設計 ----

function renderTableSummary(tables) {
  const rows = tables
    .map(
      (t) => `<tr><th scope="row"><a href="#${escapeHtml(t.name)}">${named(t.label, t.name)}</a></th><td>${
        t.status === "planned" ? plannedMark : "現状"
      }</td><td>${prose(t.description)}</td></tr>`,
    )
    .join("\n");
  return `<table class="summary">
<caption>テーブルの一覧</caption>
<thead><tr><th>テーブル</th><th>状態</th><th>目的</th></tr></thead>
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

function renderTable(table, known, terms) {
  const head = `<h2>${escapeHtml(table.label)}（<code>${escapeHtml(table.name)}</code>）${
    table.status === "planned" ? ` ${plannedMark}` : ""
  }</h2>`;
  const facts = [`<dt>目的</dt><dd>${prose(table.description)}</dd>`];
  if (table.created_by) facts.push(`<dt>作ったところ</dt><dd>${prose(table.created_by)}</dd>`);
  const related = terms.filter((t) => t.table === table.name);
  if (related.length > 0) {
    facts.push(
      `<dt>用語</dt><dd>${related
        .map((t) => `<a href="glossary.html#${escapeHtml(termId(t.term))}">${escapeHtml(t.term)}</a>`)
        .join("、")}</dd>`,
    );
  }
  const dl = `<dl>${facts.join("")}</dl>`;
  const open = `<section id="${escapeHtml(table.name)}" class="panel table-def${table.status === "planned" ? " planned-table" : ""}">`;
  if (table.status === "planned") return `${open}\n${head}\n${dl}\n</section><!-- /panel -->`;

  const keys = columnKeys(table);
  const refs = new Map();
  for (const c of table.constraints ?? []) {
    const fk = parseForeignKey(c.definition);
    if (!fk) continue;
    fk.columns.forEach((col, i) => {
      const target = `FK → ${tableLink(fk.refTable, known)}.${escapeHtml(fk.refColumns[i] ?? "")}`;
      refs.set(col, fk.rest ? `${target}<br><small>${escapeHtml(fk.rest)}</small>` : target);
    });
  }
  const keyCell = (name) => {
    const parts = (keys.get(name) ?? []).filter((k) => k !== "FK" || !refs.has(name));
    if (refs.has(name)) parts.push(refs.get(name));
    return parts.join("<br>");
  };
  const rows = (table.columns ?? [])
    .map(
      (c) => `<tr>
<th scope="row">${escapeHtml(c.label)}（<code>${escapeHtml(c.name)}</code>）</th>
<td><code>${escapeHtml(c.type)}</code></td>
<td>${keyCell(c.name)}</td>
<td>${c.nullable ? "許す" : "許さない"}</td>
<td>${c.default === null || c.default === undefined ? "" : code(c.default)}</td>
<td>${list(c.values).map(code).join(" ")}</td>
<td>${prose(c.description)}</td>
</tr>`,
    )
    .join("\n");
  const columns = `<table class="columns">
<caption>列</caption>
<thead><tr><th>論理名（物理名）</th><th>型</th><th>キー</th><th>空を許すか</th><th>初期値</th><th>取れる値</th><th>意味</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>`;
  const notes = list(table.notes);
  const notesHtml = notes.length
    ? `<h3>気づいたこと</h3>\n<ul class="notes">${notes.map((n) => `<li>${prose(n)}</li>`).join("")}</ul>`
    : "";
  return `${open}
${head}
${dl}
${columns}
${renderNamed(table.constraints, "制約（NOT NULL は列の「空を許すか」に表す）")}
${renderNamed(table.indexes, "インデックス")}
${notesHtml}
</section><!-- /panel -->`;
}

// ---- 共通 ----

const STYLE = `
:root { --line: #d0d4da; --muted: #5b6470; --bg-head: #f3f5f8; --warn-bg: #fff3cd; --warn-line: #d39e00; --plan: #6f42c1; --accent: #1f5fbf; }
* { box-sizing: border-box; }
body { font-family: system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Yu Gothic UI", sans-serif; line-height: 1.6; color: #1d2430; margin: 0 auto; padding: 24px 32px 80px; max-width: 1400px; }
h1 { font-size: 1.6rem; margin: 0 0 4px; }
h2 { font-size: 1.3rem; border-bottom: 2px solid #1d2430; padding-bottom: 4px; margin-top: 32px; }
h3 { font-size: 1rem; margin: 16px 0 4px; }
.crumbs { margin: 0 0 8px; font-size: 0.9rem; }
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
.planned-table h2 { color: var(--plan); }
.not-yet { color: var(--muted); font-style: italic; }
.legend { color: var(--muted); font-size: 0.9rem; }
.pages > li { margin: 6px 0; }
.table-def, .glossary-wrap { overflow-x: auto; }
.columns td:nth-child(2), .columns td:nth-child(4), .columns td:nth-child(5) { white-space: nowrap; }
.columns td:nth-child(2) code { overflow-wrap: normal; }
td:last-child { min-width: 16em; }
pre.dot { background: #fafbfc; border: 1px solid var(--line); padding: 16px; overflow-x: auto; font-size: 0.8rem; }
.er-figure { overflow: auto; border: 1px solid var(--line); padding: 16px; background: #fff; }
.er-figure svg { max-width: none; height: auto; }
nav.tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 16px 0 0; padding: 0; }
nav.tabs a { padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px 6px 0 0; text-decoration: none; color: #1d2430; background: var(--bg-head); white-space: nowrap; }
nav.tabs a[aria-selected="true"] { background: #fff; border-color: var(--accent); border-bottom-color: #fff; color: var(--accent); font-weight: bold; }
.panels { border-top: 1px solid var(--accent); }
.panel { padding-top: 4px; }
.tabs-on .panel:not(.active) { display: none; }
.tabs-on .panel > h2:first-child { margin-top: 16px; }
`;

const LEGEND = `<p class="legend">${plannedMark} は第2段の予定（列は未定）。<span class="needs-check">要確認: …</span> はコードや文書から読み取れず、確かめていないこと。</p>`;

function page({ title, generatedAt, crumbs, body, scripts = "" }) {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title === SITE ? SITE : `${title} - ${SITE}`)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
${crumbs ? `<p class="crumbs">${crumbs}</p>` : ""}
<h1>${escapeHtml(title)}</h1>
<p class="generated">生成日時: ${escapeHtml(generatedAt)}（docs/design/data の YAML から自動で作成。この HTML は直さない）</p>
</header>
<main>
${body}
</main>
${scripts}
</body>
</html>
`;
}

const BACK = '<a href="index.html">Worktable 設計書（入口）</a>';

function renderIndex(generatedAt) {
  const later = ["API一覧", "画面一覧", "IF一覧", "方式設計"]
    .map((name) => `<li>${name}: <span class="not-yet">${NOT_YET}</span></li>`)
    .join("\n");
  return page({
    title: SITE,
    generatedAt,
    body: `${LEGEND}
<section id="pages">
<h2>設計書</h2>
<ul class="pages">
<li><a href="glossary.html">用語一覧</a>: Worktable で使う言葉と、画面・会話・コードでの呼び方、紛らわしい言葉との違い。</li>
<li><a href="data.html">データ設計</a>: ER図と、テーブルごとの定義（列、制約、インデックス、気づいたこと）。</li>
${later}
</ul>
</section>`,
  });
}

function renderGlossaryPage(design, known, generatedAt) {
  return page({
    title: "用語一覧",
    generatedAt,
    crumbs: `${BACK} ／ <a href="data.html">データ設計</a>`,
    body: `${LEGEND}
<p class="legend">「テーブル」の欄から、データ設計のそのテーブルのタブに飛べる。</p>
<div class="glossary-wrap">
${renderGlossary(design.glossary, known)}
</div>`,
  });
}

// タブ: スクリプトが動くときだけ、body に tabs-on を付けてタブにする。動かなければ全部を縦に並べたまま。
const TAB_SCRIPT = `<script>
(function () {
  var panels = Array.prototype.slice.call(document.querySelectorAll(".panel"));
  var tabs = Array.prototype.slice.call(document.querySelectorAll("nav.tabs a"));
  if (panels.length === 0) return;
  function idOf(hash) {
    var id = decodeURIComponent(String(hash || "").replace(/^#/, ""));
    return panels.some(function (p) { return p.id === id; }) ? id : null;
  }
  function show(id) {
    panels.forEach(function (p) { p.classList.toggle("active", p.id === id); });
    tabs.forEach(function (a) { a.setAttribute("aria-selected", a.getAttribute("href") === "#" + id ? "true" : "false"); });
  }
  document.body.classList.add("tabs-on");
  show(idOf(location.hash) || panels[0].id);
  tabs.forEach(function (a) {
    a.addEventListener("click", function (event) {
      var id = idOf(a.getAttribute("href"));
      if (!id) return;
      event.preventDefault();
      if (location.hash !== "#" + id) history.pushState(null, "", "#" + id);
      show(id);
    });
  });
  window.addEventListener("popstate", function () { show(idOf(location.hash) || panels[0].id); });
  window.addEventListener("hashchange", function () { var id = idOf(location.hash); if (id) show(id); });
})();
</script>`;

// ER図: Viz.js が読めたら、DOT の元の文字（pre）を SVG に差し替える。失敗したら pre を残す。
const VIZ_SCRIPT = `<script type="module">
import { instance } from "${VIZ_URL}";
const pre = document.getElementById("er-source");
instance()
  .then((viz) => {
    const figure = document.createElement("div");
    figure.className = "er-figure";
    figure.appendChild(viz.renderSVGElement(pre.textContent));
    pre.replaceWith(figure);
    document.getElementById("er-fallback-note")?.remove();
  })
  .catch((error) => console.warn("ER図を描けませんでした。DOT の文字のまま出します。", error));
</script>`;

function renderDataPage(design, known, generatedAt) {
  const tabs = [
    `<a href="#er">ER図</a>`,
    ...design.tables.map(
      (t) => `<a href="#${escapeHtml(t.name)}">${named(t.label, t.name)}${t.status === "planned" ? ` ${plannedMark}` : ""}</a>`,
    ),
  ].join("\n");
  const er = `<section id="er" class="panel">
<h2>ER図</h2>
<p class="legend">現状のテーブルだけを描く（予定のテーブルは描かない）。箱の中は「論理名（物理名）｜型｜キー」。線は参照される側から参照する側へ引き、参照される側の端は「|（ちょうど1つ）」か、参照する列が空を許すときは「○|（0か1）」、参照する側の端は「○と三つ又（0以上）」。線の文字は外部キーの列名。</p>
<p class="legend" id="er-fallback-note">図が出ないときは、Graphviz（Viz.js）を CDN から読めていない。下は図の元の文字（DOT）。</p>
<pre id="er-source" class="dot">${escapeHtml(toDot(design.tables))}</pre>
${renderTableSummary(design.tables)}
</section><!-- /panel -->`;
  return page({
    title: "データ設計",
    generatedAt,
    crumbs: `${BACK} ／ <a href="glossary.html">用語一覧</a>`,
    body: `${LEGEND}
<nav class="tabs" aria-label="データ設計のタブ">
${tabs}
</nav>
<div class="panels">
${er}
${design.tables.map((t) => renderTable(t, known, design.glossary)).join("\n")}
</div>`,
    scripts: `${TAB_SCRIPT}\n${VIZ_SCRIPT}`,
  });
}

/** @returns {Record<"index.html" | "glossary.html" | "data.html", string>} */
export function renderPages(design, { generatedAt }) {
  const known = new Set(design.tables.map((t) => t.name));
  return {
    "index.html": renderIndex(generatedAt),
    "glossary.html": renderGlossaryPage(design, known, generatedAt),
    "data.html": renderDataPage(design, known, generatedAt),
  };
}
