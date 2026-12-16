// 方式設計の断片（docs/design/pages/architecture.html）を検証する。
// 自分たちで書く決まった形なので、依存を足さずに正規表現で読む。
import { apiId, termId } from "./ids.mjs";

const FILE = "architecture.html";

/** 決まった節。この順に、トップに並べる */
export const ARCHITECTURE_SECTIONS = [
  { id: "system", label: "構成図" },
  { id: "environments", label: "本番とローカルの違い" },
  { id: "data-stores", label: "データの置き場所" },
  { id: "upload", label: "画像・動画のアップロード" },
  { id: "registration", label: "サイトへの登録" },
  { id: "auth", label: "認証" },
  { id: "failures", label: "失敗と後片付け" },
  { id: "open-issues", label: "未決事項" },
];

/** 節ごとの図の数。graphviz は「1つ以上」、mermaid は「ちょうど」。書いていない節には図を置かない */
const DIAGRAMS = {
  system: { graphviz: "1+", mermaid: 0 },
  upload: { graphviz: 0, mermaid: 1 },
  registration: { graphviz: 0, mermaid: 1 },
};

/** 断片から飛んでよい、ほかの設計書のページ */
const PAGES = ["index.html", "glossary.html", "data.html", "apis.html", "screens.html", "interfaces.html", "architecture.html"];

const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[2] ?? m[3]) : null;
};
const classes = (tag) => (attr(tag, "class") ?? "").split(/\s+/).filter(Boolean);
const stripComments = (html) => html.replace(/<!--[\s\S]*?-->/g, "");
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** トップの <section> を、出てきた順に返す。section の外に中身があればエラー */
function topSections(html, errors) {
  const sections = [];
  const re = /<section\b([^>]*)>([\s\S]*?)<\/section>/gi;
  let last = 0;
  let m;
  while ((m = re.exec(html))) {
    if (html.slice(last, m.index).trim() !== "") errors.push(`${FILE}: 全体: <section> の外に中身があります（${html.slice(last, m.index).trim().slice(0, 30)}）`);
    sections.push({ id: attr(`<section${m[1]}>`, "id"), body: m[2] });
    last = re.lastIndex;
  }
  if (html.slice(last).trim() !== "") errors.push(`${FILE}: 全体: <section> の外に中身があります（${html.slice(last).trim().slice(0, 30)}）`);
  return sections;
}

function checkSections(sections, errors) {
  const expected = ARCHITECTURE_SECTIONS.map((s) => s.id);
  const actual = sections.map((s) => s.id);
  for (const id of expected) {
    if (!actual.includes(id)) errors.push(`${FILE}: section#${id}: 節がありません`);
  }
  for (const id of actual) {
    if (!expected.includes(id)) errors.push(`${FILE}: section#${id}: 知らない節です（使える節: ${expected.join(", ")}）`);
  }
  const known = actual.filter((id) => expected.includes(id));
  const order = expected.filter((id) => known.includes(id));
  if (new Set(known).size !== known.length) errors.push(`${FILE}: 全体: 同じ節が2つあります（${known.join(", ")}）`);
  else if (known.join() !== order.join()) errors.push(`${FILE}: 全体: 節の並びが違います（今: ${known.join(", ")}／決まり: ${order.join(", ")}）`);
  for (const s of sections) {
    if (!/^\s*<h2\b/i.test(s.body)) errors.push(`${FILE}: section#${s.id}: 節は <h2> で始めてください`);
    if (/<section\b/i.test(s.body)) errors.push(`${FILE}: section#${s.id}: 節の中に <section> は置けません`);
  }
}

function checkDiagrams(sections, errors) {
  for (const s of sections) {
    const pres = [...s.body.matchAll(/<pre\b[^>]*>/gi)].map((m) => classes(m[0]));
    const count = (kind) => pres.filter((c) => c.includes(kind)).length;
    const rule = DIAGRAMS[s.id] ?? { graphviz: 0, mermaid: 0 };
    for (const kind of ["graphviz", "mermaid"]) {
      const n = count(kind);
      const want = rule[kind];
      if (want === "1+" && n < 1) errors.push(`${FILE}: section#${s.id}: <pre class="${kind}"> の図を1つ以上置いてください`);
      else if (typeof want === "number" && n !== want) {
        errors.push(
          want === 0
            ? `${FILE}: section#${s.id}: この節には <pre class="${kind}"> の図を置けません`
            : `${FILE}: section#${s.id}: <pre class="${kind}"> の図はちょうど${want}つにしてください（今: ${n}）`,
        );
      }
    }
  }
}

function checkForbidden(html, errors) {
  for (const name of ["script", "style", "link", "iframe"]) {
    if (new RegExp(`<\\s*${name}\\b`, "i").test(html)) errors.push(`${FILE}: 全体: <${name}> は使えません`);
  }
  for (const m of html.matchAll(/<[a-z][^>]*>/gi)) {
    const ev = /\s(on[a-z]+)\s*=/i.exec(m[0]);
    if (ev) errors.push(`${FILE}: 全体: イベント属性 ${ev[1]} は使えません（${m[0].slice(0, 40)}）`);
    if (/=\s*["']?\s*javascript:/i.test(m[0])) errors.push(`${FILE}: 全体: javascript: の URL は使えません（${m[0].slice(0, 40)}）`);
  }
}

function checkLinks(html, design, errors) {
  const ids = new Set([...html.matchAll(/<[a-z][^>]*>/gi)].map((m) => attr(m[0], "id")).filter(Boolean));
  const targets = {
    "data.html": new Set(["er", ...(design.tables ?? []).map((t) => t.name)]),
    "interfaces.html": new Set((design.interfaces ?? []).map((i) => i.id)),
    "screens.html": new Set((design.screens ?? []).map((s) => s.id)),
    "apis.html": new Set((design.apis ?? []).map(apiId)),
    "glossary.html": new Set((design.glossary ?? []).map((t) => termId(t.term))),
    "architecture.html": ids,
  };
  for (const m of html.matchAll(/<[a-z][^>]*>/gi)) {
    const href = attr(m[0], "href");
    if (href === null) continue;
    const [page, hash] = href.includes("#") ? [href.slice(0, href.indexOf("#")), decode(href.slice(href.indexOf("#") + 1))] : [href, null];
    if (page === "") {
      if (!ids.has(hash)) errors.push(`${FILE}: リンク ${href}: このページに id「${hash}」がありません`);
      continue;
    }
    if (!PAGES.includes(page)) {
      errors.push(`${FILE}: リンク ${href}: 設計書のページ（${PAGES.join(", ")}）へのリンクだけを置けます`);
      continue;
    }
    if (hash === null) continue;
    const known = targets[page];
    if (!known) errors.push(`${FILE}: リンク ${href}: ${page} には # の行き先を付けられません`);
    else if (!known.has(hash)) errors.push(`${FILE}: リンク ${href}: ${page} に「${hash}」がありません`);
  }
}

function checkOpenIssues(sections, errors) {
  const s = sections.find((x) => x.id === "open-issues");
  if (!s) return;
  const lists = s.body.match(/<ol\b/gi) ?? [];
  if (lists.length !== 1) {
    errors.push(`${FILE}: section#open-issues: <ol> をちょうど1つ置いてください（今: ${lists.length}）`);
    return;
  }
  const seen = new Set();
  const items = [...s.body.matchAll(/<li\b[^>]*>/gi)];
  if (items.length === 0) errors.push(`${FILE}: section#open-issues: 未決事項の <li> がありません`);
  items.forEach((m, i) => {
    const id = attr(m[0], "id");
    if (id === null) {
      errors.push(`${FILE}: section#open-issues: ${i + 1}番目の <li> に id="open-NN" がありません`);
      return;
    }
    if (!/^open-\d{2}$/.test(id)) errors.push(`${FILE}: section#open-issues: id ${id} は open- と2桁の数字にしてください（例 open-03）`);
    if (seen.has(id)) errors.push(`${FILE}: section#open-issues: id ${id} が重複しています`);
    seen.add(id);
  });
}

/**
 * 予定の印: <ins class="planned" data-planned-for="slug">（行や段落の中）か <div class="planned" data-planned-for="slug">（まとまり）。
 * ほかのタグに planned の class や data-planned-for を付けたり、<ins> を別の使い方にしたりしたらエラー。
 */
function checkPlannedMarks(html, errors) {
  for (const m of html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*>/gi)) {
    const tag = m[0];
    const name = m[1].toLowerCase();
    const cls = classes(tag);
    const slug = attr(tag, "data-planned-for");
    const marked = cls.includes("planned") || slug !== null || name === "ins";
    if (!marked) continue;
    const short = tag.slice(0, 60);
    if (name !== "ins" && name !== "div") {
      errors.push(`${FILE}: 予定の印: 予定は <ins class="planned"> か <div class="planned"> で囲んでください（${short}）`);
      continue;
    }
    if (name === "div" && !cls.includes("planned") && slug === null) continue;
    if (cls.length !== 1 || cls[0] !== "planned") errors.push(`${FILE}: 予定の印: class は planned だけにしてください（${short}）`);
    if (slug === null) errors.push(`${FILE}: 予定の印: data-planned-for（要件定義書の slug）がありません（${short}）`);
    else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push(`${FILE}: 予定の印: data-planned-for は要件定義書の slug にしてください（今: ${slug}）`);
  }
}

/** @returns {void} エラーは errors に足す */
export function validateArchitecture(fragment, design, errors) {
  const html = stripComments(String(fragment));
  const sections = topSections(html, errors);
  checkSections(sections, errors);
  checkDiagrams(sections, errors);
  checkForbidden(html, errors);
  checkLinks(html, design, errors);
  checkOpenIssues(sections, errors);
  checkPlannedMarks(html, errors);
}
