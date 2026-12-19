// 失敗の再現（ST-05、ST-26、ST-30、ST-31、ST-44、ST-46）
// 失敗の起こし方: 画面は通常のサーバー（3100）で動かし、対象のリクエストだけを、失敗を起こすサーバーに送る。
//   3103: OpenAI の鍵が無効、3104: サイトのリポジトリに書く GitHub のトークンが無効、3105: DB のパスワードが違う（接続できない）
// どのサーバーも同じ DB・同じビルドを使う（値は本物でないものに差し替えるだけで、アプリのコードは変えない）。
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test, expect, markPartial, note } from "../support/fixtures.mjs";
import { BAD_DB_URL, BAD_GITHUB_PORT, BAD_GITHUB_URL, BAD_OPENAI_URL, env, STATE_DIR, WRONG_GITHUB_TOKEN } from "../support/env.mjs";
import {
  chooseNewSeries, draftDialog, draftOf, forwardTo, freshOpen, generate, headerSlug, headsBefore, newSession, openDraft, pickerOrders,
  postText, register, registrationOf, requireCommit, RUN, selectedSlug, sendMedia, seriesName, tapMedia, titleInput, waitCandidates,
} from "../support/stage2.mjs";
import { commitsSince, commitToTestBranch, legacyArticle, testHead } from "../support/site-branch.mjs";

const REGISTER = /^\/api\/register-log$/;
const DRAFT = /^\/api\/sessions\/\d+\/draft$/;
const LOG = /^\/api\/log$/;
const SERIES = /^\/api\/log-series$/;
const MEMO = "[E2E-PW] テスト用のメモ。巾着袋を縫った。生地は綿、ミシンで1日。紐通しの幅を広めにした。";

const serverLog = port => path.join(STATE_DIR, `server-${port}.log`);
const logSize = port => { try { return statSync(serverLog(port)).size; } catch { return 0; } };
const logSince = (port, offset) => readFileSync(serverLog(port)).subarray(offset).toString("utf8");

/** 出してはいけない値（値そのものは出力しない） */
function secrets() {
  const e = env();
  const dbPassword = (() => { try { return decodeURIComponent(new URL(e.DATABASE_URL).password); } catch { return ""; } })();
  return [e.SITE_GITHUB_TOKEN, WRONG_GITHUB_TOKEN, e.OPENAI_API_KEY, e.R2_SECRET_ACCESS_KEY, e.GITHUB_MCP_TOKEN, dbPassword, "X-Amz-Signature", "X-Amz-Credential"].filter(Boolean);
}
const leaked = text => secrets().filter(s => text.includes(s)).length;

test("ST-05 登録を中止した・失敗した未登録の下書きで「AIで作り直す」: 鍵が無効なら失敗が出て変わらず、成功するとテキストは作り直されて slug は前の値のまま", async ({ page, request }, testInfo) => {
  requireCommit(test);
  const legacy = `e2elegacy05${RUN}-001`;
  await commitToTestBranch([{ path: `data/logs/work/${legacy}.ts`, content: legacyArticle(legacy, { media: false }) }], "第2段より前に登録した記事の代わりの記事ファイル（ST-05）");

  // 1. 登録を確認でキャンセルした未登録の下書き
  const s1 = await newSession(request, "ST-05-1");
  await postText(request, s1, MEMO);
  await freshOpen(page, s1);
  await headerSlug(page).fill(legacy);
  await generate(page);
  let dialog = draftDialog(page);
  let r = await register(page, { answers: [false] });
  expect(r.closed).toBe(false);
  expect(await registrationOf(s1.id)).toBeNull();
  const marker = "[E2E-PW] ST-05 作り直す前のタイトル";
  await titleInput(dialog).fill(marker);

  // 2. OpenAI の鍵が無効なサーバーで作り直す
  const back = await forwardTo(page, LOG, BAD_OPENAI_URL);
  page.once("dialog", d => void d.accept());
  await dialog.getByRole("button", { name: "AIで作り直す" }).click();
  await expect(dialog.getByRole("status")).toContainText("作り直せませんでした（下書きは変わっていません）");
  await expect(titleInput(dialog)).toHaveValue(marker);
  await expect(selectedSlug(dialog)).toHaveText(legacy);
  await back();

  // 3. 鍵を戻して作り直す
  const regen = async () => {
    page.once("dialog", d => void d.accept());
    const done = page.waitForResponse(res => new URL(res.url()).pathname === "/api/log", { timeout: 170_000 });
    await dialog.getByRole("button", { name: "AIで作り直す" }).click();
    expect((await done).status()).toBe(200);
    await expect(dialog.getByRole("button", { name: "AIで作り直す" })).toBeEnabled({ timeout: 30_000 });
  };
  await regen();
  await expect(titleInput(dialog)).not.toHaveValue(marker);
  await expect(selectedSlug(dialog)).toHaveText(legacy);

  // 4. GitHub のトークンが無効で登録に失敗した未登録の下書きで、同じことを行う
  const s4 = await newSession(request, "ST-05-4");
  await postText(request, s4, MEMO);
  await freshOpen(page, s4);
  await generate(page);
  dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, seriesName("ST-05"));
  const slug4 = await selectedSlug(dialog).innerText();
  const back4 = await forwardTo(page, REGISTER, BAD_GITHUB_URL);
  r = await register(page);
  expect(r.closed).toBe(false);
  expect(r.message).toContain("サイトに登録できませんでした");
  await back4();
  expect(await registrationOf(s4.id)).toBeNull();
  await titleInput(dialog).fill(marker);
  await regen();
  await expect(titleInput(dialog)).not.toHaveValue(marker);
  await expect(selectedSlug(dialog)).toHaveText(slug4);
  note(testInfo, "OpenAI の鍵が無効なサーバー（3103）と GitHub のトークンが無効なサーバー（3104）に、その操作のリクエストだけを送って失敗させた。");
});

test("ST-26 GitHub のトークンが無効で登録に失敗しても、直しと選択が保存されて残り、再読み込み後も開ける", async ({ page, request }, testInfo) => {
  const session = await newSession(request, "ST-26");
  await sendMedia(page, session, ["photo-01.jpg", "photo-02.jpg"]);
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, seriesName("ST-26"));
  await titleInput(dialog).fill("[E2E-PW] ST-26 直したタイトル");
  await tapMedia(dialog, [1, 0]);
  await forwardTo(page, REGISTER, BAD_GITHUB_URL);
  const r = await register(page);
  expect(r.closed).toBe(false);
  expect(r.message).toContain("サイトに登録できませんでした：GitHub のトークンが無効です");
  expect(await registrationOf(session.id)).toBeNull();
  await page.reload();
  await freshOpen(page, session);
  await openDraft(page);
  const reopened = draftDialog(page);
  await expect(titleInput(reopened)).toHaveValue("[E2E-PW] ST-26 直したタイトル");
  expect(await pickerOrders(reopened)).toEqual([2, 1]);
  note(testInfo, "登録のリクエストだけを、GitHub のトークンが無効なサーバー（3104）に送って失敗させた。");
});

test("ST-30 下書きの保存を失敗させると失敗が表示され、コミットはなく画面の内容は残り、復旧後にもう一度「登録」で登録できる", async ({ page, request }, testInfo) => {
  requireCommit(test);
  const session = await newSession(request, "ST-30");
  await freshOpen(page, session);
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, seriesName("ST-30"));
  await titleInput(dialog).fill("[E2E-PW] ST-30 直したタイトル");
  const back = await forwardTo(page, DRAFT, BAD_DB_URL, { method: "PUT" });
  const head = await testHead();
  let r = await register(page);
  expect(r.closed).toBe(false);
  expect(r.message).toContain("下書きを保存できませんでした（サイトには登録していません）");
  expect(r.responses.some(x => x.status === 200 && !x.draft)).toBe(false);
  await expect(titleInput(dialog)).toHaveValue("[E2E-PW] ST-30 直したタイトル");
  expect(await testHead()).toBe(head);
  expect(await draftOf(session.id)).toBeNull();
  await back();
  r = await register(page);
  expect(r.closed, r.message).toBe(true);
  expect(await commitsSince(head)).toHaveLength(1);
  note(testInfo, "下書きの保存（PUT /api/sessions/[id]/draft）だけを、DB に接続できないサーバー（3105）に送って失敗させた。");
});

test("ST-31 コミットの前で失敗させると失敗が表示され、登録先ブランチも登録履歴も登録前のままで、復旧後に登録できる", async ({ page, request }, testInfo) => {
  requireCommit(test);
  const session = await newSession(request, "ST-31");
  await freshOpen(page, session);
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, seriesName("ST-31"));
  const back = await forwardTo(page, REGISTER, BAD_GITHUB_URL);
  const head = await testHead();
  const offset = logSize(BAD_GITHUB_PORT);
  let r = await register(page);
  expect(r.closed).toBe(false);
  expect(r.message).toContain("サイトに登録できませんでした");
  // 失敗した段階をサーバーのログから読む（コミットの前の段階であること）
  const failed = (/Log registration failed:[^}]*\}/.exec(logSince(BAD_GITHUB_PORT, offset))?.[0] ?? "").replace(/\s+/g, " ");
  const stage = /stage: '([a-z_]+)'/.exec(failed)?.[1] ?? "";
  expect(["read_ref", "read_commit", "read_tree", "read_file", "create_blob", "create_tree", "create_commit"]).toContain(stage);
  expect(await testHead()).toBe(head);
  expect(await registrationOf(session.id)).toBeNull();
  await back();
  r = await register(page);
  expect(r.closed, r.message).toBe(true);
  expect(await commitsSince(head)).toHaveLength(1);
  expect((await registrationOf(session.id)).status).toBe("done");
  note(testInfo, `登録のリクエストだけを、GitHub のトークンが無効なサーバー（3104）に送って失敗させた。失敗した段階は ${stage}（サーバーのログ: ${failed.trim().slice(0, 200)}）。`);
});

test("ST-44 GitHub のトークンを無効にして登録を失敗させても、画面のメッセージ、サーバーのログ、ブラウザへの応答にトークンの値が出ない", async ({ page, request }, testInfo) => {
  const session = await newSession(request, "ST-44");
  await freshOpen(page, session);
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  await chooseNewSeries(dialog, seriesName("ST-44"));
  const bodies = [];
  page.on("response", async res => {
    if (new URL(res.url()).pathname.startsWith("/api/")) bodies.push(await res.text().catch(() => ""));
  });
  const offsets = { 3100: logSize(3100), 3104: logSize(3104) };
  await forwardTo(page, REGISTER, BAD_GITHUB_URL);
  const r = await register(page);
  expect(r.closed).toBe(false);
  expect(r.message).toContain("GitHub のトークンが無効です");
  await page.waitForTimeout(1000);
  const screen = await page.locator("body").innerText();
  const logs = logSince(3100, offsets[3100]) + logSince(3104, offsets[3104]);
  expect(logSince(3104, offsets[3104])).toContain("Log registration failed:");
  expect(bodies.some(b => b.includes("GitHub のトークンが無効です"))).toBe(true);
  expect(leaked(screen)).toBe(0);
  expect(leaked(bodies.join("\n"))).toBe(0);
  expect(leaked(logs)).toBe(0);
  markPartial(testInfo, "手順1・2を確かめた（画面の文、/api への応答の本文、サーバー 3100・3104 のログに、本物のトークン・無効にしたトークン・ほかの鍵の値がない）。手順3（GitHub の画面でトークンの権限を見る）は人が実施。");
});

test("ST-46 下書きの保存、slug の候補、コミットを失敗させると、操作と理由がサーバーのログに残り、テキスト・鍵・トークン・署名付き URL は出ない", async ({ page, request }, testInfo) => {
  const session = await newSession(request, "ST-46");
  const memoMarker = "ST46秘密のメモ本文";
  await postText(request, session, `[E2E-PW] ${memoMarker}`);
  await freshOpen(page, session);
  const offsets = { 3100: logSize(3100), 3104: logSize(3104), 3105: logSize(3105) };

  // slug の候補（GitHub のトークンが無効）
  const backSeries = await forwardTo(page, SERIES, BAD_GITHUB_URL);
  const backLog = await forwardTo(page, LOG, BAD_GITHUB_URL);
  await generate(page);
  const dialog = draftDialog(page);
  await expect(dialog.getByRole("alert")).toContainText("系統の候補を読めませんでした");
  await backSeries();
  await backLog();
  await page.waitForTimeout(500);
  await chooseNewSeries(dialog, seriesName("ST-46"));
  const titleMarker = "[E2E-PW] ST46秘密のタイトル";
  await titleInput(dialog).fill(titleMarker);

  // 下書きの保存（DB に接続できない）
  const backDraft = await forwardTo(page, DRAFT, BAD_DB_URL, { method: "PUT" });
  let r = await register(page);
  expect(r.message).toContain("下書きを保存できませんでした");
  await backDraft();

  // コミット（GitHub のトークンが無効）
  const backReg = await forwardTo(page, REGISTER, BAD_GITHUB_URL);
  r = await register(page);
  expect(r.message).toContain("サイトに登録できませんでした");
  await backReg();
  await page.waitForTimeout(1000);

  const log3104 = logSince(3104, offsets[3104]);
  const log3105 = logSince(3105, offsets[3105]);
  const all = logSince(3100, offsets[3100]) + log3104 + log3105;
  expect(log3105).toMatch(/Draft save failed:[\s\S]*sessionId: \d+[\s\S]*reason: '\w+'/);
  expect(log3104).toMatch(/Log series failed:[\s\S]*stage: '\w+'[\s\S]*status: 401/);
  expect(log3104).toMatch(/Log registration failed:[\s\S]*stage: '\w+'[\s\S]*status: \d+/);
  expect(all).not.toContain(memoMarker);
  expect(all).not.toContain("ST46秘密のタイトル");
  expect(leaked(all)).toBe(0);
  const excerpt = text => text.split(/\r?\n/).filter(l => /failed|stage|reason|status|sessionId|slug|code/.test(l)).map(l => l.trim()).join(" ");
  markPartial(testInfo, `下書きの保存（3105）、slug の候補（3104）、コミット（3104）の3つは、操作と理由がログに残り、テキスト・鍵・トークン・署名付き URL がないことを確かめた（ログの抜粋: ${excerpt(log3105 + "\n" + log3104).slice(0, 400)}）。登録履歴の保存の失敗は、起こし方が実装報告に書かれておらず、アプリのコードを変えずに起こせないため確かめていない。`);
});
