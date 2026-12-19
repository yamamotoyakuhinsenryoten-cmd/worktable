import type { LogType } from "./log-schema";

/** サイトの記事1つ分（登録先ブランチの data/logs にあるファイル）の、系統の計算に使う部分 */
export type SiteLogEntry = {
  logType: LogType;
  slug: string;
  category: string;
};

export type SeriesCandidate = {
  series: string;
  nextSlug: string;
  category: string;
};

export type SeriesResolution = {
  series: string;
  slug: string;
  kind: "existing" | "new";
};

const TEST_CATEGORY = "テスト";
const LOG_TYPES: LogType[] = ["work", "experience", "development"];

/**
 * slug を系統と番号に分ける。
 *
 * 1. 末尾が「-3桁以上の数字」なら、その前を系統、数字を番号とする
 * 2. 形に合わなければ null を返す
 *
 * @example
 * parseSlug("defect-beans-ai-002"); // => { series: "defect-beans-ai", number: 2 }
 */
export function parseSlug(slug: string): { series: string; number: number } | null {
  // 「系統名-001」の形。系統名にもハイフンが入ってよい
  const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d{3,})$/.exec(slug);
  return match ? { series: match[1], number: Number(match[2]) } : null;
}

/**
 * 系統名として使える文字列かを確かめる。
 *
 * 1. 英小文字で始まり、半角の英小文字・数字とハイフンだけで、ハイフンが端や連続にないこと（記事の export 名が数字で始まらないため）
 * 2. 末尾が「-3桁の数字」でないこと（番号はプログラムが付けるため）
 *
 * @example
 * isValidSeriesName("aroha"); // => true
 */
export function isValidSeriesName(name: string): boolean {
  return /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) && !/-\d{3,}$/.test(name);
}

/** 番号を3桁の文字列にして、系統名とつなぐ */
export function formatSlug(series: string, number: number): string {
  return `${series}-${String(number).padStart(3, "0")}`;
}

/**
 * 系統の次の slug を決める。
 *
 * 1. 全種別の記事から、同じ系統の番号の最大を探す
 * 2. あれば最大＋1、なければ001にする（欠番は埋めない）
 *
 * @example
 * nextSlugFor("aroha", [{ logType: "work", slug: "aroha-002", category: "縫物" }]); // => "aroha-003"
 */
export function nextSlugFor(series: string, entries: SiteLogEntry[]): string {
  const max = entries.reduce((current, entry) => {
    const parsed = parseSlug(entry.slug);
    return parsed && parsed.series === series ? Math.max(current, parsed.number) : current;
  }, 0);
  return formatSlug(series, max + 1);
}

/**
 * 下書き画面に出す、系統の候補の一覧を作る。
 *
 * 1. 同じログ種別の記事を系統ごとにまとめる（番号の最も大きい記事のカテゴリを系統のカテゴリにする）
 * 2. カテゴリが「テスト」の記事がある系統は外す
 * 3. 同じカテゴリの系統を先に、その中は系統名の順に並べ、次の番号の slug を付ける
 *
 * @example
 * listSeriesCandidates(entries, "work", "縫物"); // => [{ series: "aroha", nextSlug: "aroha-003", category: "縫物" }, …]
 */
export function listSeriesCandidates(entries: SiteLogEntry[], logType: LogType, category: string): SeriesCandidate[] {
  const latest = new Map<string, { number: number; category: string }>();
  const excluded = new Set<string>();
  for (const entry of entries) {
    if (entry.logType !== logType) continue;
    const parsed = parseSlug(entry.slug);
    if (!parsed) continue;
    if (entry.category === TEST_CATEGORY) excluded.add(parsed.series);
    const current = latest.get(parsed.series);
    if (!current || parsed.number > current.number) latest.set(parsed.series, { number: parsed.number, category: entry.category });
  }
  return [...latest.entries()]
    .filter(([series]) => !excluded.has(series))
    .map(([series, { category: seriesCategory }]) => ({ series, nextSlug: nextSlugFor(series, entries), category: seriesCategory }))
    .sort((a, b) => Number(b.category === category) - Number(a.category === category) || a.series.localeCompare(b.series));
}

/**
 * 系統名から、使う slug と「既存の系統」か「新しい系統」かを決める。
 *
 * 1. どれかのログ種別に同じ系統の記事があれば、既存の系統として次の番号にする
 * 2. なければ、新しい系統として001にする
 *
 * @example
 * resolveSeries("tamanegisome", entries); // => { series: "tamanegisome", slug: "tamanegisome-002", kind: "existing" }
 */
export function resolveSeries(series: string, entries: SiteLogEntry[]): SeriesResolution {
  const exists = entries.some(entry => parseSlug(entry.slug)?.series === series);
  return { series, slug: nextSlugFor(series, entries), kind: exists ? "existing" : "new" };
}

/**
 * 記事ファイルの中身から、カテゴリを取り出す。
 *
 * 1. `category: "…"` か `"category": "…"` の最初の値を探す
 * 2. 見つからなければ空文字を返す
 *
 * @example
 * readCategory('export const x = { "category": "縫物" }'); // => "縫物"
 */
export function readCategory(content: string): string {
  // キーは引用符つき・なしの両方、値は " か ' で囲まれたもの
  const match = /["']?category["']?\s*:\s*(["'])(.*?)\1/.exec(content);
  return match ? match[2] : "";
}

/**
 * 登録先ブランチの data/logs のファイル一覧から、記事の一覧を作る。
 *
 * 1. data/logs/<ログ種別>/<slug>.ts の形のファイルだけを拾う
 * 2. ファイルの中身からカテゴリを読む
 *
 * @example
 * toSiteLogEntries([{ path: "data/logs/work/aroha-001.ts", content: '…category: "縫物"…' }]); // => [{ logType: "work", slug: "aroha-001", category: "縫物" }]
 */
export function toSiteLogEntries(files: { path: string; content: string }[]): SiteLogEntry[] {
  return files.flatMap(({ path, content }) => {
    // data/logs/<種別>/<slug>.ts だけを拾う（index.ts や types.ts は外れる）
    const match = /^data\/logs\/([a-z]+)\/([a-z0-9-]+)\.ts$/.exec(path);
    if (!match || !LOG_TYPES.includes(match[1] as LogType)) return [];
    return [{ logType: match[1] as LogType, slug: match[2], category: readCategory(content) }];
  });
}
