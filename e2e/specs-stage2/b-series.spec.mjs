// slug の候補（系統の候補の一覧、AI の提案、番号）（ST-06、ST-07、ST-09、ST-10、ST-11）
// AI（OpenAI）を実際に呼ぶケースがある。メモはテスト用の作り物（店名も架空）。
import { test, expect, markPartial, note } from "../support/fixtures.mjs";
import {
  branchArticles, cancelDraft, candidateList, chooseNewSeries, draftDialog, freshOpen, generate, headerSlug, headsBefore, newSession, nextSlugOf,
  forwardTo, NO_COMMIT_REASON, postText, register, registrationOf, requireCommit, selectedSlug, seriesKindLabel, waitCandidates,
} from "../support/stage2.mjs";
import { commitsSince, readFile, testHead } from "../support/site-branch.mjs";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { BAD_GITHUB_PORT, BAD_GITHUB_URL, STATE_DIR } from "../support/env.mjs";

const serverLog = port => path.join(STATE_DIR, `server-${port}.log`);
const logSize = port => { try { return statSync(serverLog(port)).size; } catch { return 0; } };
const logSince = (port, offset) => readFileSync(serverLog(port)).subarray(offset).toString("utf8");

const ALOHA_MEMO = "[E2E-PW] テスト用のメモ。アロハシャツを縫った。前に作ったアロハシャツの続きで、今回は開襟にした。生地は綿、ミシンで2日。";
// 架空の店（サイトにない店）
const SHOP_MEMO = "[E2E-PW] テスト用のメモ。架空の喫茶店「ほしぞら珈琲舎」に初めて行った。浅煎りのエチオピアをハンドドリップで飲んだ。小さな店でテイクアウトもできる。";
const ROAST_MEMO = "[E2E-PW] テスト用のメモ。コーヒー豆を焙煎した。ブラジル 150g を手鍋で焙煎、1ハゼ 8:30、終了 12:10、中深煎り。焙煎後 128g。";

test("ST-06 slug が空のセッションで生成すると、アロハのメモは既存の aroha 系統、サイトにない店のメモは新しい系統（001）、焙煎は baisen が初めから選ばれる", async ({ page, request }, testInfo) => {
  const articles = await branchArticles();
  const existing = new Set(articles.map(a => a.series));

  // 1. アロハシャツのメモ（work）
  const s1 = await newSession(request, "ST-06-1");
  await postText(request, s1, ALOHA_MEMO);
  await freshOpen(page, s1);
  const g1 = await generate(page);
  let dialog = draftDialog(page);
  await waitCandidates(dialog);
  note(testInfo, `1: AI の提案 ${g1.data?.suggestion?.series ?? "なし"}、カテゴリ ${g1.data?.draft?.category}`);
  await expect(selectedSlug(dialog)).toHaveText(nextSlugOf("aroha", articles));
  await expect(seriesKindLabel(dialog)).toHaveText("既存の系統");
  await cancelDraft(page);

  // 2. サイトにない店のメモ（experience）
  const s2 = await newSession(request, "ST-06-2", { logType: "experience" });
  await postText(request, s2, SHOP_MEMO);
  await freshOpen(page, s2);
  const g2 = await generate(page);
  dialog = draftDialog(page);
  await waitCandidates(dialog);
  const suggested = g2.data?.suggestion?.series ?? null;
  note(testInfo, `2: AI の提案 ${suggested ?? "なし"}、カテゴリ ${g2.data?.draft?.category}`);
  expect(suggested).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  expect(existing.has(suggested)).toBe(false);
  await expect(selectedSlug(dialog)).toHaveText(`${suggested}-001`);
  await expect(seriesKindLabel(dialog)).toHaveText("新しい系統");
  await cancelDraft(page);

  // 3. 焙煎のメモ（work）
  const s3 = await newSession(request, "ST-06-3");
  await postText(request, s3, ROAST_MEMO);
  await freshOpen(page, s3);
  const g3 = await generate(page);
  dialog = draftDialog(page);
  await waitCandidates(dialog);
  note(testInfo, `3: AI の提案 ${g3.data?.suggestion?.series ?? "なし"}、カテゴリ ${g3.data?.draft?.category}`);
  expect(g3.data?.draft?.category).toBe("焙煎");
  await expect(selectedSlug(dialog)).toHaveText(nextSlugOf("baisen", articles));
  await expect(seriesKindLabel(dialog)).toHaveText("既存の系統");
});

test("ST-07 画面上部の slug 欄に test-manual-001 を手入力して生成すると、下書きの slug は test-manual-001 のまま", async ({ page, request }) => {
  const session = await newSession(request, "ST-07");
  await postText(request, session, ALOHA_MEMO);
  await freshOpen(page, session);
  await headerSlug(page).fill("test-manual-001");
  const g = await generate(page);
  expect(g.data.draft.slug).toBe("test-manual-001");
  expect(g.data.suggestion).toBeNull();
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await expect(selectedSlug(dialog)).toHaveText("test-manual-001");
});

test("ST-09 縫物のセッションの候補の一覧: work の系統が次の番号つきで出て縫物が先に並び、テストの系統は出ず、AI の提案が選ばれて「既存の系統／新しい系統」が出る", async ({ page, request }, testInfo) => {
  const articles = await branchArticles({ withCategoryOf: "work" });
  const session = await newSession(request, "ST-09");
  await postText(request, session, ALOHA_MEMO);
  await freshOpen(page, session);
  const g = await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  expect(g.data.draft.category).toBe("縫物");

  const items = candidateList(dialog).getByRole("listitem");
  const shown = [];
  for (const text of await items.allInnerTexts()) {
    const [slug, category] = text.trim().split(/\s+/);
    shown.push({ slug, category });
  }
  // 期待: 登録先ブランチの work の系統（テストの記事がある系統を除く）。番号は全種別の最大＋1
  const work = articles.filter(a => a.logType === "work");
  const testSeries = new Set(work.filter(a => a.category === "テスト").map(a => a.series));
  const expectedSeries = [...new Set(work.map(a => a.series))].filter(s => !testSeries.has(s));
  expect(shown.map(c => c.slug).sort()).toEqual(expectedSeries.map(s => nextSlugOf(s, articles)).sort());
  expect(shown.some(c => c.slug === nextSlugOf("aroha", articles))).toBe(true);
  for (const s of testSeries) expect(shown.some(c => c.slug === nextSlugOf(s, articles))).toBe(false);
  // 縫物の系統が先に並ぶ
  const firstOther = shown.findIndex(c => c.category !== "縫物");
  const lastSewing = shown.map(c => c.category).lastIndexOf("縫物");
  expect(lastSewing).toBeGreaterThanOrEqual(0);
  expect(firstOther === -1 || lastSewing < firstOther).toBe(true);
  note(testInfo, `候補 ${shown.length} 件（縫物 ${shown.filter(c => c.category === "縫物").length} 件が先頭）。テストの系統（${[...testSeries].join("、")}）は出ない。`);

  // AI の提案が初めから選ばれ、区別が出る
  const suggested = g.data.suggestion?.series;
  expect(suggested).toBeTruthy();
  const exists = articles.some(a => a.series === suggested);
  await expect(selectedSlug(dialog)).toHaveText(nextSlugOf(suggested, articles));
  await expect(seriesKindLabel(dialog)).toHaveText(exists ? "既存の系統" : "新しい系統");
  if (exists) await expect(candidateList(dialog).getByRole("radio", { checked: true })).toHaveCount(1);
  note(testInfo, `AI の提案: ${suggested}（${exists ? "既存" : "新しい"}系統）`);
});

test("ST-10 別の既存の系統を選ぶとその次の番号、新しい系統 stage2-test は 001 の記事ファイルができ、既にある系統名 aroha を入れると「既存の系統」で次の番号になる", async ({ page, request }, testInfo) => {
  const canCommit = !!headsBefore()?.canCommit?.ok;
  const articles = await branchArticles();

  if (canCommit) {
    // 1. AI の提案とは別の既存の系統を選んで登録
    const s1 = await newSession(request, "ST-10-1");
    await postText(request, s1, ALOHA_MEMO);
    await freshOpen(page, s1);
    await generate(page);
    let dialog = draftDialog(page);
    await waitCandidates(dialog);
    const selectedBefore = await selectedSlug(dialog).innerText();
    const radios = candidateList(dialog).getByRole("listitem");
    const texts = (await radios.allInnerTexts()).map(t => t.trim().split(/\s+/)[0]);
    const pick = texts.reverse().find(slug => slug !== selectedBefore);
    await candidateList(dialog).getByText(pick, { exact: true }).click();
    await expect(selectedSlug(dialog)).toHaveText(pick);
    await expect(seriesKindLabel(dialog)).toHaveText("既存の系統");
    let head = await testHead();
    let r = await register(page);
    expect(r.closed, r.message).toBe(true);
    expect(await commitsSince(head)).toHaveLength(1);
    expect(await readFile(`data/logs/work/${pick}.ts`)).not.toBeNull();
    note(testInfo, `1: AI の提案 ${selectedBefore}、選び直した ${pick} の記事ファイルができた`);

    // 2. 新しい系統 stage2-test
    const name = articles.some(a => a.series === "stage2-test") ? `stage2-test-${(await import("../support/stage2.mjs")).RUN}` : "stage2-test";
    if (name !== "stage2-test") note(testInfo, `登録先ブランチに前の実行の stage2-test があるため、新しい系統の名前は ${name} にした`);
    const s2 = await newSession(request, "ST-10-2");
    await freshOpen(page, s2);
    await generate(page);
    dialog = draftDialog(page);
    await waitCandidates(dialog);
    await chooseNewSeries(dialog, name);
    await expect(selectedSlug(dialog)).toHaveText(`${name}-001`);
    await expect(seriesKindLabel(dialog)).toHaveText("新しい系統");
    head = await testHead();
    r = await register(page);
    expect(r.closed, r.message).toBe(true);
    expect(await commitsSince(head)).toHaveLength(1);
    expect(await readFile(`data/logs/work/${name}-001.ts`)).not.toBeNull();
    expect((await registrationOf(s2.id)).slug).toBe(`${name}-001`);
  } else {
    markPartial(testInfo, `手順3だけを確かめた。手順1・2は、${NO_COMMIT_REASON}。`);
  }

  // 3. 新しい系統の名前として aroha を入れる
  const s3 = await newSession(request, "ST-10-3");
  await freshOpen(page, s3);
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, "aroha");
  await expect(selectedSlug(dialog)).toHaveText(nextSlugOf("aroha", await branchArticles()));
  await expect(seriesKindLabel(dialog)).toHaveText("既存の系統");
});

test("ST-11 系統の提案に失敗しても下書きは開き、候補の一覧は何も選ばれておらず、選んで登録できる", async ({ page, request }, testInfo) => {
  requireCommit(test);
  const session = await newSession(request, "ST-11");
  await postText(request, session, ALOHA_MEMO);
  await freshOpen(page, session);
  // 提案の失敗の起こし方: 「ログを生成」（/api/log）だけを、GitHub のトークンが無効なサーバー（3104）に送る。
  // そのサーバーは既存の系統の一覧を読めないので、系統の提案に失敗する（テキストの生成は本物の OpenAI で行う）。
  const offset = logSize(BAD_GITHUB_PORT);
  const unroute = await forwardTo(page, /^\/api\/log$/, BAD_GITHUB_URL);
  const g = await generate(page);
  await unroute();
  expect(g.status).toBe(200);
  expect(g.data.suggestion).toBeNull();
  const log = logSince(BAD_GITHUB_PORT, offset);
  expect(log).toContain("Log series for suggestion failed");
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await expect(selectedSlug(dialog)).toHaveText("未選択");
  await expect(candidateList(dialog).getByRole("radio", { checked: true })).toHaveCount(0);
  const first = (await candidateList(dialog).getByRole("listitem").first().innerText()).trim().split(/\s+/)[0];
  await candidateList(dialog).getByText(first, { exact: true }).click();
  await expect(selectedSlug(dialog)).toHaveText(first);
  const head = await testHead();
  const r = await register(page);
  expect(r.closed, r.message).toBe(true);
  expect((await registrationOf(session.id)).slug).toBe(first);
  expect(await commitsSince(head)).toHaveLength(1);
  const line = (/Log series for suggestion failed:[^}]*\}/.exec(log)?.[0] ?? "").replace(/\s+/g, " ");
  note(testInfo, `提案の失敗は、/api/log だけを GitHub のトークンが無効なサーバー（3104）に送って起こした（サーバーのログ: ${line.trim().slice(0, 160)}）。選んだ ${first} で登録した。`);
});
