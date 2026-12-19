import assert from "node:assert/strict";
import test from "node:test";
import {
  isValidSeriesName,
  listSeriesCandidates,
  nextSlugFor,
  parseSlug,
  readCategory,
  resolveSeries,
  toSiteLogEntries,
} from "../lib/log-series.ts";

const entries = [
  { logType: "work", slug: "aroha-001", category: "縫物" },
  { logType: "work", slug: "aroha-002", category: "縫物" },
  { logType: "work", slug: "baisen-001", category: "焙煎" },
  { logType: "work", slug: "baisen-005", category: "焙煎" }, // 欠番（002〜004）がある
  { logType: "work", slug: "coffeezome-001", category: "染物" },
  { logType: "work", slug: "test-001", category: "テスト" },
  { logType: "experience", slug: "bench-001", category: "コーヒー店" },
  { logType: "development", slug: "defect-beans-ai-002", category: "AI" },
];

test("parseSlug splits the series and the number (hyphens allowed in the series)", () => {
  assert.deepEqual(parseSlug("defect-beans-ai-002"), { series: "defect-beans-ai", number: 2 });
  assert.deepEqual(parseSlug("baisen-011"), { series: "baisen", number: 11 });
  assert.equal(parseSlug("baisen"), null);
  assert.equal(parseSlug("baisen-01"), null);
});

test("AC-24: next number is max+1 across all log types, even with gaps", () => {
  assert.equal(nextSlugFor("baisen", entries), "baisen-006");
  assert.equal(nextSlugFor("aroha", entries), "aroha-003");
  assert.equal(nextSlugFor("bench", entries), "bench-002");
});

test("AC-24: a new series starts at 001", () => {
  assert.equal(nextSlugFor("newshop", entries), "newshop-001");
});

test("AC-24: only the files given (the branch) are counted", () => {
  // PC にだけある baisen-006 はブランチの一覧に入らないので数えない
  assert.equal(nextSlugFor("baisen", entries.filter(entry => entry.slug !== "baisen-006")), "baisen-006");
});

test("AC-25: candidates are the same log type, same category first, without the test series", () => {
  const candidates = listSeriesCandidates(entries, "work", "染物");
  assert.deepEqual(candidates.map(candidate => candidate.nextSlug), ["coffeezome-002", "aroha-003", "baisen-006"]);
  assert.ok(!candidates.some(candidate => candidate.series === "test"));
  assert.ok(!candidates.some(candidate => candidate.series === "bench"));
});

test("AC-25: a typed series name that already exists is treated as existing with the next number", () => {
  assert.deepEqual(resolveSeries("aroha", entries), { series: "aroha", slug: "aroha-003", kind: "existing" });
  assert.deepEqual(resolveSeries("newshop", entries), { series: "newshop", slug: "newshop-001", kind: "new" });
  // 別のログ種別にある系統も、slug がサイトで1つなので既存として次の番号にする
  assert.deepEqual(resolveSeries("bench", entries), { series: "bench", slug: "bench-002", kind: "existing" });
});

test("series names must be lowercase letters, digits and single hyphens without a number suffix", () => {
  assert.ok(isValidSeriesName("defect-beans-ai"));
  assert.ok(!isValidSeriesName("Aroha"));
  assert.ok(!isValidSeriesName("aroha-003"));
  assert.ok(!isValidSeriesName("-aroha"));
  assert.ok(!isValidSeriesName(""));
  // 記事の export 名が数字で始まらないように、先頭は英字
  assert.ok(!isValidSeriesName("2024trip"));
  assert.ok(isValidSeriesName("trip2024"));
});

test("toSiteLogEntries reads log files only and their category", () => {
  const result = toSiteLogEntries([
    { path: "data/logs/work/aroha-001.ts", content: 'export const aroha001 = {\n  slug: "aroha-001",\n  category: "縫物",\n}' },
    { path: "data/logs/experience/bench-001.ts", content: '{ "category": "コーヒー店" }' },
    { path: "data/logs/index.ts", content: "" },
    { path: "data/logs/types.ts", content: "" },
  ]);
  assert.deepEqual(result, [
    { logType: "work", slug: "aroha-001", category: "縫物" },
    { logType: "experience", slug: "bench-001", category: "コーヒー店" },
  ]);
  assert.equal(readCategory("no category"), "");
});

test("review #7: a draft slug that starts with a digit is refused", async () => {
  const { checkDraft, emptyLogDraft } = await import("../lib/log-schema.ts");
  const base = { ...emptyLogDraft("work", "縫物"), title: "t" };
  assert.equal(checkDraft({ ...base, slug: "2024trip-001" }, { requireSlug: true }), "slugは英小文字で始めてください");
  assert.equal(checkDraft({ ...base, slug: "trip-001" }, { requireSlug: true }), null);
});
