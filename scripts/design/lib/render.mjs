// 設計書の YAML と方式設計の断片から、設計書ごとの HTML（入口、用語一覧、データ設計、3つの一覧、方式設計）を作る。
// ER図と構成図は Viz.js（Graphviz、CDN）、シーケンス図は Mermaid（CDN）がブラウザで描く。
// スクリプトが動かなくても、表と文章、図の元の文字はすべて読める。
import { ARCHITECTURE_SECTIONS } from "./architecture.mjs";
import { plannedCounts } from "./planned.mjs";
import { columnKeys, parseForeignKey, toDot } from "./er.mjs";
import { apiId, termId } from "./ids.mjs";

const SITE = "Worktable 設計書";
const VIZ_URL = "https://cdn.jsdelivr.net/npm/@viz-js/viz@3.14.0/+esm";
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
/** テーブルのタブへのリンク。prefix は別ページから飛ぶときの "data.html" */
const tableLink = (name, known, prefix = "") =>
  known.has(name) ? `<a href="${prefix}#${escapeHtml(name)}">${escapeHtml(name)}</a>` : escapeHtml(name);
/** 予定の印。slug は要件定義書（docs/requirements/<slug>.md）の名前 */
const plannedMark = (slug) => `<span class="planned">予定（${escapeHtml(slug)}）</span>`;
/** 変更予定の印と、何がどう変わるか */
const changeMark = (item) =>
  item && typeof item.planned_change === "string"
    ? `<span class="planned-change">変更予定（${escapeHtml(item.planned_for)}）</span> ${prose(item.planned_change)}`
    : "";
const isPlanned = (item) => item?.status === "planned";
/** 名前の後ろに付ける予定の印（予定でなければ空） */
const plannedAfter = (item) => (isPlanned(item) ? ` ${plannedMark(item.planned_for)}` : "");
/** 説明の後ろに付ける変更予定（なければ空） */
const changeAfter = (item) => (typeof item?.planned_change === "string" ? `<p class="change-note">${changeMark(item)}</p>` : "");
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
        t.status === "planned" ? plannedMark(t.planned_for) : "現状"
      }</td><td>${prose(t.description)}${changeAfter(t)}</td></tr>`,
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
    .map((i) => `<tr${isPlanned(i) ? ' class="is-planned"' : ""}><th scope="row">${code(i.name)}${plannedAfter(i)}</th><td>${code(i.definition)}</td><td>${prose(i.description)}${changeAfter(i)}</td></tr>`)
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
    table.status === "planned" ? ` ${plannedMark(table.planned_for)}` : ""
  }</h2>`;
  const facts = [`<dt>目的</dt><dd>${prose(table.description)}</dd>`];
  if (typeof table.planned_change === "string") facts.push(`<dt>変更予定</dt><dd>${changeMark(table)}</dd>`);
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
  if (table.status === "planned" && !Array.isArray(table.columns)) return `${open}\n${head}\n${dl}\n</section><!-- /panel -->`;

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
      (c) => `<tr${isPlanned(c) ? ' class="is-planned"' : ""}>
<th scope="row">${escapeHtml(c.label)}（<code>${escapeHtml(c.name)}</code>）${plannedAfter(c)}</th>
<td><code>${escapeHtml(c.type)}</code></td>
<td>${keyCell(c.name)}</td>
<td>${c.nullable ? "許す" : "許さない"}</td>
<td>${c.default === null || c.default === undefined ? "" : code(c.default)}</td>
<td>${list(c.values).map(code).join(" ")}</td>
<td>${prose(c.description)}${changeAfter(c)}</td>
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
span.planned, span.planned-change { display: inline-block; color: #fff; background: var(--plan); border-radius: 4px; padding: 0 8px; font-size: 0.8rem; font-weight: bold; vertical-align: middle; }
span.planned-change { background: #fff; color: var(--plan); border: 1px solid var(--plan); }
.planned-table h2 { color: var(--plan); }
tr.is-planned > * { background: #f3f0fb; }
.change-note { margin: 4px 0 0; }
ins.planned { text-decoration: none; background: #f3f0fb; border-bottom: 2px solid var(--plan); }
div.planned { border-left: 4px solid var(--plan); background: #f3f0fb; padding: 4px 12px; margin: 8px 0; }
ins.planned::before, div.planned::before { content: "予定（" attr(data-planned-for) "）"; color: #fff; background: var(--plan); border-radius: 4px; padding: 0 6px; margin-right: 4px; font-size: 0.8rem; font-weight: bold; }
div.planned::before { display: inline-block; margin: 4px 0; }
.legend { color: var(--muted); font-size: 0.9rem; }
.pages > li { margin: 6px 0; }
.table-def, .glossary-wrap { overflow-x: auto; }
.columns td:nth-child(2), .columns td:nth-child(4), .columns td:nth-child(5) { white-space: nowrap; }
.columns td:nth-child(2) code { overflow-wrap: normal; }
td:last-child { min-width: 16em; }
pre.dot, pre.graphviz, pre.mermaid { background: #fafbfc; border: 1px solid var(--line); padding: 16px; overflow-x: auto; font-size: 0.8rem; }
.er-figure, .graphviz-figure { overflow: auto; border: 1px solid var(--line); padding: 16px; background: #fff; }
.er-figure svg, .graphviz-figure svg { max-width: none; height: auto; }
pre.mermaid[data-processed] { background: #fff; font-family: inherit; white-space: normal; text-align: left; overflow-x: auto; }
nav.toc ol { margin: 4px 0; padding-left: 1.6em; columns: 2; }
.architecture section { margin-bottom: 24px; }
.architecture h3 { font-size: 1.05rem; margin-top: 20px; }
nav.tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 16px 0 0; padding: 0; }
nav.tabs a { padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px 6px 0 0; text-decoration: none; color: #1d2430; background: var(--bg-head); white-space: nowrap; }
nav.tabs a[aria-selected="true"] { background: #fff; border-color: var(--accent); border-bottom-color: #fff; color: var(--accent); font-weight: bold; }
.panels { border-top: 1px solid var(--accent); }
.panel { padding-top: 4px; }
.tabs-on .panel:not(.active) { display: none; }
.tabs-on .panel > h2:first-child { margin-top: 16px; }
.deprecated { display: inline-block; color: #fff; background: #8a5a00; border-radius: 4px; padding: 0 8px; font-size: 0.8rem; font-weight: bold; vertical-align: middle; }
tr.is-deprecated > * { background: #f7f3ea; color: #5b5040; }
.wide { overflow-x: auto; }
.apis td:last-child, .screens td:last-child, .interfaces td:last-child { min-width: 8em; }
.apis td:nth-child(2), .apis td:nth-child(5), .interfaces td:nth-child(2) { white-space: nowrap; }
.apis td:nth-child(3) { min-width: 22em; }
.apis td:nth-child(4), .apis td:nth-child(6), .apis td:nth-child(7), .apis td:nth-child(8) { min-width: 8em; }
.screens td:nth-child(2), .screens td:nth-child(3), .screens td:nth-child(4) { min-width: 14em; }
.interfaces td:nth-child(3), .interfaces td:nth-child(4), .interfaces td:nth-child(5), .interfaces td:nth-child(7) { min-width: 12em; }
.interfaces td:nth-child(6) code { overflow-wrap: normal; white-space: nowrap; }
td a[href^="apis.html#"] { white-space: nowrap; }
.apis th code { white-space: nowrap; overflow-wrap: normal; }
`;

const PLANNED_LEGEND = `<span class="planned">予定（slug）</span> はまだ作っていないもの、<span class="planned-change">変更予定（slug）</span> は今あるものが変わる予定。slug は、その改修の要件定義書（docs/requirements/slug.md）。`;
const LEGEND = `<p class="legend">${PLANNED_LEGEND}<span class="needs-check">要確認: …</span> はコードや文書から読み取れず、確かめていないこと。</p>`;

function page({ title, generatedAt, crumbs, body, scripts = "", source = "docs/design/data の YAML" }) {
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
<p class="generated">生成日時: ${escapeHtml(generatedAt)}（${escapeHtml(source)} から自動で作成。この HTML は直さない）</p>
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

function renderPlannedSummary(design) {
  const counts = plannedCounts(design);
  const body = counts.length
    ? `<table class="planned-summary">
<thead><tr><th>要件定義書（slug）</th><th>予定</th><th>変更予定</th></tr></thead>
<tbody>
${counts.map((c) => `<tr><th scope="row"><code>${escapeHtml(c.slug)}</code></th><td>${c.planned}</td><td>${c.change}</td></tr>`).join("\n")}
</tbody>
</table>`
    : "<p>予定と変更予定は残っていない。</p>";
  return `<section id="planned">
<h2>残っている予定</h2>
<p class="legend">設計書に書いた「予定」と「変更予定」の数を、要件定義書ごとに出す。実装が済んだら印を外し、<code>npm run design:check -- --done slug</code> で残りがないことを確かめる。</p>
${body}
</section>`;
}

function renderIndex(design, generatedAt) {
  return page({
    title: SITE,
    generatedAt,
    body: `${LEGEND}
<section id="pages">
<h2>設計書</h2>
<ul class="pages">
<li><a href="glossary.html">用語一覧</a>: Worktable で使う言葉と、画面・会話・コードでの呼び方、紛らわしい言葉との違い。</li>
<li><a href="data.html">データ設計</a>: ER図と、テーブルごとの定義（列、制約、インデックス、気づいたこと）。</li>
<li><a href="apis.html">API一覧</a>: app/api/ の API ごとに、何をするか、呼ぶ画面、使える環境、読み書きするデータ、外部。</li>
<li><a href="screens.html">画面一覧</a>: 画面ごとに、何をする画面か、スマホ幅と PC 幅でできること、使う API。</li>
<li><a href="interfaces.html">IF一覧</a>: 外とのつながりごとに、向き、方式、認証と環境変数の名前、止まったら何ができなくなるか。</li>
<li><a href="architecture.html">方式設計</a>: 構成図、本番とローカルの違い、データの置き場所、画像・動画のアップロードとサイトへの登録の流れ、認証、失敗と後片付け、未決事項。</li>
</ul>
</section>
${renderPlannedSummary(design)}`,
  });
}

function renderGlossaryPage(design, known, generatedAt) {
  return page({
    title: "用語一覧",
    generatedAt,
    crumbs: crumbs("glossary.html"),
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
  var nav = document.querySelector("nav.tabs");
  // タブだけでなく、パネルの中の # のリンク（ER図のタブのテーブルの一覧など）も受け止める。
  // ブラウザに任せると、隠れたパネルに飛ぼうとして、前のパネルのスクロール位置のまま切り替わるため
  Array.prototype.slice.call(document.querySelectorAll("a[href^='#']")).forEach(function (a) {
    var fromTab = tabs.indexOf(a) >= 0;
    a.addEventListener("click", function (event) {
      var id = idOf(a.getAttribute("href"));
      if (!id) return;
      event.preventDefault();
      if (location.hash !== "#" + id) history.pushState(null, "", "#" + id);
      show(id);
      // タブ以外から切り替えたときは、タブの並びが見える位置に戻す
      if (!fromTab && nav) nav.scrollIntoView();
    });
  });
  window.addEventListener("popstate", function () { show(idOf(location.hash) || panels[0].id); });
  window.addEventListener("hashchange", function () { var id = idOf(location.hash); if (id) { show(id); if (nav) nav.scrollIntoView(); } });
})();
</script>`;

// Graphviz の図（ER図、構成図）: Viz.js が読めたら、pre.graphviz の元の文字（DOT）を SVG に差し替える。
// 図ごとに失敗を受け止め、描けなかった図は pre のまま残す。全部描けたら「図が出ないときは」の説明を消す。
const VIZ_SCRIPT = `<script type="module">
import("${VIZ_URL}")
  .then(({ instance }) => instance())
  .then((viz) => {
    let failed = 0;
    for (const pre of document.querySelectorAll("pre.graphviz")) {
      try {
        const figure = document.createElement("div");
        figure.className = pre.id === "er-source" ? "er-figure" : "graphviz-figure";
        figure.appendChild(viz.renderSVGElement(pre.textContent));
        pre.replaceWith(figure);
      } catch (error) {
        failed += 1;
        console.warn("Graphviz の図を描けませんでした。DOT の文字のまま出します。", error);
      }
    }
    if (failed === 0) document.querySelectorAll(".graphviz-fallback-note").forEach((n) => n.remove());
  })
  .catch((error) => console.warn("Viz.js を読めませんでした。図は DOT の文字のまま出します。", error));
</script>`;

// シーケンス図: Mermaid が読めたら、pre.mermaid を描く。Graphviz とは別のスクリプトなので、片方が読めなくてももう片方は描ける。
const MERMAID_SCRIPT = `<script type="module">
import("${MERMAID_URL}")
  .then(({ default: mermaid }) => {
    // シーケンス図は横に長いので、縮めずに出し、はみ出す分は横にスクロールする
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", sequence: { useMaxWidth: false } });
    return mermaid.run({ querySelector: "pre.mermaid" });
  })
  .then(() => document.querySelectorAll(".mermaid-fallback-note").forEach((n) => n.remove()))
  .catch((error) => console.warn("Mermaid で図を描けませんでした。図は元の文字のまま出します。", error));
</script>`;

function renderDataPage(design, known, generatedAt) {
  const tabs = [
    `<a href="#er">ER図</a>`,
    ...design.tables.map(
      (t) => `<a href="#${escapeHtml(t.name)}">${named(t.label, t.name)}${plannedAfter(t)}</a>`,
    ),
  ].join("\n");
  const er = `<section id="er" class="panel">
<h2>ER図</h2>
<p class="legend">現状のテーブルだけを描く（予定のテーブルは描かない）。箱の中は「論理名（物理名）｜型｜キー」。線は参照される側から参照する側へ引き、参照される側の端は「|（ちょうど1つ）」か、参照する列が空を許すときは「○|（0か1）」、参照する側の端は「○と三つ又（0以上）」。線の文字は外部キーの列名。</p>
<p class="legend graphviz-fallback-note">図が出ないときは、Graphviz（Viz.js）を CDN から読めていない。下は図の元の文字（DOT）。</p>
<pre id="er-source" class="dot graphviz">${escapeHtml(toDot(design.tables))}</pre>
${renderTableSummary(design.tables)}
</section><!-- /panel -->`;
  return page({
    title: "データ設計",
    generatedAt,
    crumbs: crumbs("data.html"),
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

// ---- 2回目: API一覧・画面一覧・IF一覧 ----

const METHOD_ORDER = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const sortApis = (apis) =>
  [...apis].sort((a, b) =>
    a.path === b.path ? METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method) : a.path < b.path ? -1 : 1,
  );
const deprecatedMark = '<span class="deprecated">廃止予定</span>';
const isDeprecated = (item) => item.status === "deprecated";
const rowClass = (item) => (isDeprecated(item) ? ' class="is-deprecated"' : isPlanned(item) ? ' class="is-planned"' : "");
const statusCell = (item) =>
  `${isDeprecated(item) ? `${deprecatedMark}<br>${prose(item.deprecated_reason)}` : isPlanned(item) ? plannedMark(item.planned_for) : "現状"}${changeAfter(item)}`;
const notesHtml = (item) => {
  const notes = list(item.notes);
  return notes.length ? `<ul class="notes">${notes.map((n) => `<li>${prose(n)}</li>`).join("")}</ul>` : "";
};
const joinLinks = (items) => items.join("<br>");
const apiLink = (api, prefix = "apis.html") =>
  `<a href="${prefix}#${escapeHtml(apiId(api))}">${escapeHtml(api.method)} ${escapeHtml(api.path)}</a>${
    isDeprecated(api) ? ` ${deprecatedMark}` : ""
  }${plannedAfter(api)}`;

/** 名前から、行き先へのリンクを作る道具をまとめる */
function linker(design) {
  const tables = new Map(design.tables.map((t) => [t.name, t]));
  const screens = new Map((design.screens ?? []).map((s) => [s.id, s]));
  const ifs = new Map((design.interfaces ?? []).map((i) => [i.id, i]));
  const screenLink = (id, prefix = "screens.html") =>
    screens.has(id) ? `<a href="${prefix}#${escapeHtml(id)}">${escapeHtml(screens.get(id).label)}</a>` : null;
  const ifLink = (id, prefix = "interfaces.html") =>
    ifs.has(id) ? `<a href="${prefix}#${escapeHtml(id)}">${escapeHtml(ifs.get(id).label)}</a>` : null;
  const tableRef = (name) =>
    tables.has(name) ? `<a href="data.html#${escapeHtml(name)}">${named(tables.get(name).label, name)}</a>` : null;
  return {
    caller: (id) => screenLink(id) ?? ifLink(id) ?? escapeHtml(id),
    data: (name) => tableRef(name) ?? ifLink(name) ?? escapeHtml(name),
    iface: (id) => ifLink(id) ?? escapeHtml(id),
    screenLink,
  };
}

function crumbs(self) {
  const pages = [
    ["glossary.html", "用語一覧"],
    ["data.html", "データ設計"],
    ["apis.html", "API一覧"],
    ["screens.html", "画面一覧"],
    ["interfaces.html", "IF一覧"],
    ["architecture.html", "方式設計"],
  ];
  return [BACK, ...pages.filter(([file]) => file !== self).map(([file, name]) => `<a href="${file}">${name}</a>`)].join(" ／ ");
}

const DEPRECATED_LEGEND = `<p class="legend">${deprecatedMark} はなくす予定のもの（理由つき）。${PLANNED_LEGEND}<span class="needs-check">要確認: …</span> はコードや文書から読み取れず、確かめていないこと。</p>`;

function renderApisPage(design, generatedAt) {
  const link = linker(design);
  const rows = sortApis(design.apis ?? [])
    .map(
      (api) => `<tr id="${escapeHtml(apiId(api))}"${rowClass(api)}>
<th scope="row"><code>${escapeHtml(api.path)}</code></th>
<td><code>${escapeHtml(api.method)}</code></td>
<td><strong>${escapeHtml(api.label)}</strong><br>${prose(api.description)}${notesHtml(api)}</td>
<td>${joinLinks(list(api.callers).map(link.caller))}</td>
<td>${api.environment === "local" ? "ローカルだけ" : "本番とローカル"}</td>
<td>${joinLinks(list(api.reads).map(link.data))}</td>
<td>${joinLinks(list(api.writes).map(link.data))}</td>
<td>${joinLinks(list(api.interfaces).map(link.iface))}</td>
<td>${statusCell(api)}</td>
</tr>`,
    )
    .join("\n");
  return page({
    title: "API一覧",
    generatedAt,
    crumbs: crumbs("apis.html"),
    body: `${DEPRECATED_LEGEND}
<p class="legend">app/api/ の API をすべて載せる（パス、メソッドの順）。「呼ぶ画面」には、画面ではない呼び出し元（Vercel の Cron など）も IF一覧へのリンクで出す。「読むデータ」「書くデータ」はテーブルか、DB の外の置き場所（IF一覧）。</p>
<div class="wide">
<table class="apis">
<thead><tr><th>パス</th><th>メソッド</th><th>何をするか</th><th>呼ぶ画面</th><th>使える環境</th><th>読むデータ</th><th>書くデータ</th><th>外部</th><th>状態</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
</div>`,
  });
}

function renderScreensPage(design, generatedAt) {
  const link = linker(design);
  const apis = sortApis(design.apis ?? []);
  const rows = (design.screens ?? [])
    .map((screen) => {
      const used = apis.filter((api) => list(api.callers).includes(screen.id));
      const openers = list(screen.opens_from).map((id) => link.screenLink(id, "") ?? escapeHtml(id));
      const from = openers.length > 0 ? `<br><small>${openers.join("、")} から開く</small>` : "";
      return `<tr id="${escapeHtml(screen.id)}"${rowClass(screen)}>
<th scope="row">${escapeHtml(screen.label)}${from}</th>
<td>${prose(screen.description)}${notesHtml(screen)}</td>
<td>${prose(screen.mobile)}</td>
<td>${prose(screen.desktop)}</td>
<td>${joinLinks(used.map((api) => apiLink(api)))}</td>
<td>${statusCell(screen)}</td>
</tr>`;
    })
    .join("\n");
  return page({
    title: "画面一覧",
    generatedAt,
    crumbs: crumbs("screens.html"),
    body: `${DEPRECATED_LEGEND}
<p class="legend">1画面は、見て「画面」と感じる単位（メイン画面の上に重ねて開くものも1画面）。スマホ幅は 768px 未満、PC 幅は 768px 以上。「使う API」は、API一覧で「呼ぶ画面」にこの画面があるもの。</p>
<div class="wide">
<table class="screens">
<thead><tr><th>画面</th><th>何をする画面か</th><th>スマホ幅でできること</th><th>PC 幅でできること</th><th>使う API</th><th>状態</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
</div>`,
  });
}

function renderInterfacesPage(design, generatedAt) {
  const apis = sortApis(design.apis ?? []);
  const rows = (design.interfaces ?? [])
    .map((item) => {
      const used = apis.filter((api) =>
        [api.interfaces, api.reads, api.writes, api.callers].some((names) => list(names).includes(item.id)),
      );
      return `<tr id="${escapeHtml(item.id)}"${rowClass(item)}>
<th scope="row">${escapeHtml(item.label)}</th>
<td>${item.direction === "inbound" ? "受け側<br><small>向こうから呼ばれる</small>" : "外へ<br><small>こちらから呼ぶ</small>"}</td>
<td>${prose(item.method)}</td>
<td>${prose(item.exchanges)}${notesHtml(item)}</td>
<td>${prose(item.auth)}</td>
<td>${[...list(item.env).map(code), ...list(item.planned_env).map((n) => `${code(n)} ${plannedMark(item.planned_for)}`)].join("<br>")}</td>
<td>${prose(item.down_impact)}</td>
<td>${joinLinks(used.map((api) => apiLink(api)))}</td>
<td>${statusCell(item)}</td>
</tr>`;
    })
    .join("\n");
  const other = (design.otherEnv ?? [])
    .map((e) => `<tr${isPlanned(e) ? ' class="is-planned"' : ""}><th scope="row">${code(e.name)}${plannedAfter(e)}</th><td>${prose(e.purpose)}${changeAfter(e)}</td></tr>`)
    .join("\n");
  return page({
    title: "IF一覧",
    generatedAt,
    crumbs: crumbs("interfaces.html"),
    body: `${DEPRECATED_LEGEND}
<p class="legend">Worktable と外とのつながり。環境変数は名前だけを書き、値は書かない。「使う API」は、外部・読むデータ・書くデータ・呼ぶ画面のどれかにこのつながりがある API。</p>
<div class="wide">
<table class="interfaces">
<thead><tr><th>つながり</th><th>向き</th><th>方式</th><th>やりとりする中身</th><th>認証</th><th>環境変数</th><th>止まったら</th><th>使う API</th><th>状態</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
</div>
<h2>外部サービスの鍵ではない環境変数</h2>
<table class="other-env">
<thead><tr><th>名前</th><th>用途</th></tr></thead>
<tbody>
${other}
</tbody>
</table>`,
  });
}

function renderArchitecturePage(design, generatedAt) {
  const toc = ARCHITECTURE_SECTIONS.map((s) => `<li><a href="#${s.id}">${escapeHtml(s.label)}</a></li>`).join("\n");
  return page({
    title: "方式設計",
    generatedAt,
    source: "docs/design/pages/architecture.html",
    crumbs: crumbs("architecture.html"),
    body: `<p class="legend">「予定」と書いたものは第2段で変わること。「要確認: 」で始まる文は、コードや文書から読み取れず、確かめていないこと。</p>
<p class="legend graphviz-fallback-note">図が出ないときは、Graphviz（Viz.js）を CDN から読めていない。構成図は元の文字（DOT）のまま出る。</p>
<p class="legend mermaid-fallback-note">図が出ないときは、Mermaid を CDN から読めていない。シーケンス図は元の文字のまま出る。</p>
<nav class="toc" aria-label="目次">
<h2>目次</h2>
<ol>
${toc}
</ol>
</nav>
<div class="architecture">
${design.architecture ?? ""}
</div>`,
    scripts: `${VIZ_SCRIPT}\n${MERMAID_SCRIPT}`,
  });
}

/** @returns {Record<"index.html" | "glossary.html" | "data.html" | "apis.html" | "screens.html" | "interfaces.html" | "architecture.html", string>} */
export function renderPages(design, { generatedAt }) {
  const known = new Set(design.tables.map((t) => t.name));
  return {
    "index.html": renderIndex(design, generatedAt),
    "glossary.html": renderGlossaryPage(design, known, generatedAt),
    "data.html": renderDataPage(design, known, generatedAt),
    "apis.html": renderApisPage(design, generatedAt),
    "screens.html": renderScreensPage(design, generatedAt),
    "interfaces.html": renderInterfacesPage(design, generatedAt),
    "architecture.html": renderArchitecturePage(design, generatedAt),
  };
}
