// ST-08（AC-24）: slug の番号の決め方を、STケースに書かれた形の記事一覧で確かめる単体テスト。
// 記事一覧は架空のもの（登録先ブランチの data/logs を模したファイルの一覧）。
import assert from "node:assert/strict";
import test from "node:test";
import { listSeriesCandidates, nextSlugFor, resolveSeries, toSiteLogEntries } from "../../lib/log-series.ts";

const file = (path, category) => ({ path, content: `export const x = {\n  "category": "${category}",\n} satisfies Log;\n` });

// 登録先ブランチにある記事ファイル
const branchFiles = [
  file("data/logs/work/aroha-001.ts", "縫物"),
  file("data/logs/work/aroha-004.ts", "縫物"), // 欠番（002、003）がある
  file("data/logs/work/bench-001.ts", "縫物"),
  file("data/logs/experience/bench-002.ts", "コーヒー店"), // 別のログ種別にも同じ系統がある
  file("data/logs/development/morningpage-001.ts", "AI"),
  file("data/logs/development/morningpage-ocr-001.ts", "AI"), // ハイフンを含む系統名
  file("data/logs/development/morningpage-ocr-003.ts", "AI"),
  file("data/logs/index.ts", ""),
];
// PC のサイトのリポジトリにだけある（push していない）記事ファイル。登録先ブランチの一覧には入らない
const pcOnlyFiles = [file("data/logs/work/aroha-009.ts", "縫物"), file("data/logs/development/morningpage-ocr-007.ts", "AI")];

const entries = toSiteLogEntries(branchFiles);

test("ST-08: 既存の系統は、欠番があっても最大の番号＋1", () => {
  assert.equal(nextSlugFor("aroha", entries), "aroha-005");
});

test("ST-08: 別のログ種別にも同じ系統があるときは、全種別を通した最大＋1", () => {
  assert.equal(nextSlugFor("bench", entries), "bench-003");
  assert.deepEqual(listSeriesCandidates(entries, "work", "縫物").find(c => c.series === "bench"), { series: "bench", nextSlug: "bench-003", category: "縫物" });
});

test("ST-08: ハイフンを含む系統名は、末尾の -3桁 だけを除いて扱う", () => {
  assert.equal(nextSlugFor("morningpage-ocr", entries), "morningpage-ocr-004");
  assert.equal(nextSlugFor("morningpage", entries), "morningpage-002");
  assert.deepEqual(resolveSeries("morningpage-ocr", entries), { series: "morningpage-ocr", slug: "morningpage-ocr-004", kind: "existing" });
});

test("ST-08: 新しい系統は 001", () => {
  assert.deepEqual(resolveSeries("newshop", entries), { series: "newshop", slug: "newshop-001", kind: "new" });
});

test("ST-08: PC にだけある記事ファイルは数えない（登録先ブランチの一覧だけで決まる）", () => {
  // PC のファイルを足すと番号が変わることを確かめたうえで、ブランチの一覧だけでは変わらないこと
  const withPc = toSiteLogEntries([...branchFiles, ...pcOnlyFiles]);
  assert.equal(nextSlugFor("aroha", withPc), "aroha-010");
  assert.equal(nextSlugFor("aroha", entries), "aroha-005");
  assert.equal(nextSlugFor("morningpage-ocr", entries), "morningpage-ocr-004");
});
