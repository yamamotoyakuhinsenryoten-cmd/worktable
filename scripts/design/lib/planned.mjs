// 設計書の「予定」（status: planned、planned_env、方式設計の印）と「変更予定」（planned_change）を集める。
// 入口のページの件数と、npm run design:check -- --done <slug> で使う。

const list = (v) => (Array.isArray(v) ? v : []);
const isPlanned = (item) => item?.status === "planned";
const hasChange = (item) => typeof item?.planned_change === "string";

/** 方式設計の断片から、予定の印（<ins>・<div> の data-planned-for）を、どの節にあるかと一緒に返す */
function architectureMarks(html) {
  const marks = [];
  const text = String(html ?? "").replace(/<!--[\s\S]*?-->/g, "");
  let section = "";
  for (const m of text.matchAll(/<(section|ins|div)\b[^>]*>/gi)) {
    const tag = m[0];
    if (/^<section/i.test(tag)) {
      section = /\sid="([^"]*)"/.exec(tag)?.[1] ?? "";
      continue;
    }
    const slug = /\sdata-planned-for="([^"]*)"/.exec(tag)?.[1];
    if (slug) marks.push({ slug, section, tag: m[1].toLowerCase() });
  }
  return marks;
}

/**
 * 予定と変更予定を、1つずつ返す。予定のテーブルや IF の中身（列、planned_env）は、まとめて1つに数える。
 * @returns {{slug: string, kind: "planned" | "change", where: string}[]}
 */
export function plannedItems(design) {
  const items = [];
  const add = (item, where) => {
    if (isPlanned(item)) items.push({ slug: item.planned_for, kind: "planned", where });
    if (hasChange(item)) items.push({ slug: item.planned_for, kind: "change", where: `${where}: ${item.planned_change}` });
  };
  for (const t of list(design.tables)) {
    add(t, `tables.yaml: テーブル ${t.name}`);
    if (isPlanned(t)) continue;
    for (const c of list(t.columns)) add(c, `tables.yaml: 列 ${t.name}.${c.name}`);
    for (const c of list(t.constraints)) add(c, `tables.yaml: ${t.name} の制約 ${c.name}`);
    for (const i of list(t.indexes)) add(i, `tables.yaml: ${t.name} のインデックス ${i.name}`);
  }
  for (const a of list(design.apis)) add(a, `apis.yaml: ${a.method} ${a.path}`);
  for (const s of list(design.screens)) add(s, `screens.yaml: 画面 ${s.id}`);
  for (const i of list(design.interfaces)) {
    add(i, `interfaces.yaml: つながり ${i.id}`);
    if (isPlanned(i)) continue;
    for (const name of list(i.planned_env)) {
      items.push({ slug: i.planned_for, kind: "planned", where: `interfaces.yaml: つながり ${i.id} の環境変数 ${name}（planned_env）` });
    }
  }
  for (const e of list(design.otherEnv)) add(e, `interfaces.yaml: other_env ${e.name}`);
  for (const m of architectureMarks(design.architecture)) {
    items.push({ slug: m.slug, kind: "planned", where: `architecture.html: section#${m.section} の <${m.tag} class="planned">` });
  }
  return items;
}

/** slug ごとの件数を、slug の順に返す */
export function plannedCounts(design) {
  const counts = new Map();
  for (const item of plannedItems(design)) {
    const c = counts.get(item.slug) ?? { slug: item.slug, planned: 0, change: 0 };
    c[item.kind === "planned" ? "planned" : "change"] += 1;
    counts.set(item.slug, c);
  }
  return [...counts.values()].sort((a, b) => String(a.slug).localeCompare(String(b.slug)));
}

/**
 * npm run design:check -- --done <slug> で使う。その slug の予定と変更予定が残っていれば、残っている場所を1行ずつ返す。
 * @returns {string[]}
 */
export function doneProblems(design, slug) {
  return plannedItems(design)
    .filter((item) => item.slug === slug)
    .map((item) => `${item.kind === "planned" ? "予定" : "変更予定"}（${slug}）が残っている: ${item.where}`);
}
