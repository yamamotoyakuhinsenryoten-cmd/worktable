// 第2段（下書き、slug、GitHub への登録）の画面テストの共通部品。
// 作った作業・投稿は台帳に書き、後始末で作業の ID の完全一致から、下書き（log_drafts）と登録履歴（log_registrations）も消す。
import { expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { GOOD_URL, STATE_DIR, TITLE_PREFIX } from "./env.mjs";
import { sql } from "./db.mjs";
import { record } from "./ledger.mjs";
import { attach, dbMessages, input, openSession, sendAndWait } from "./fixtures.mjs";

/** 実行の前に記録した、main と登録先ブランチの先頭、トークンで書けるか（support/stage2-setup.mjs） */
export function headsBefore() {
  const file = path.join(STATE_DIR, "stage2-heads-before.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

export const NO_COMMIT_REASON = "トークンでサイトのリポジトリに書き込めない（GitHub: Resource not accessible by personal access token、contents=write が要る）ため、登録（コミット）が要るこのケースは流していない";

/** 登録（コミット）が要るテストで、トークンで書けなければ飛ばす */
export function requireCommit(test) {
  const before = headsBefore();
  test.skip(!before?.canCommit?.ok, NO_COMMIT_REASON);
}

/** 画面を読み直して、その作業を開く（API で作った作業は、読み直さないと一覧に出ない） */
export async function freshOpen(page, session) {
  await page.goto("/");
  await openSession(page, session);
}

// この実行の目印（系統名に使う。半角英小文字と数字だけ）
export const RUN = `r${Date.now().toString(36).slice(-6)}`;

/** テスト用の新しい系統名（例 e2est10r1a2b3c） */
export function seriesName(caseId, extra = "") {
  return `e2e${caseId.toLowerCase().replace(/[^a-z0-9]/g, "")}${extra}${RUN}`;
}

/** テスト用の作業を API で作り、台帳に書く */
export async function newSession(request, label, { logType = "work", slug = "" } = {}) {
  const title = `${TITLE_PREFIX} ${label} ${RUN}-${Math.random().toString(36).slice(2, 6)}`;
  const response = await request.post(`${GOOD_URL}/api/sessions`, { data: { title, logType, slug } });
  const data = await response.json();
  if (!response.ok() || !data.session?.id) throw new Error("作業を作れませんでした");
  record({ t: "session", id: Number(data.session.id), title: data.session.title });
  return { id: Number(data.session.id), title: data.session.title };
}

/** 本文だけの投稿を API で入れ、台帳に書く（下書きの材料。送信の画面は ST-50 で確かめる） */
export async function postText(request, session, content) {
  const response = await request.post(`${GOOD_URL}/api/messages`, { data: { sessionId: session.id, content, role: "user" } });
  const data = await response.json();
  if (!response.ok() || !data.message?.id) throw new Error("投稿を入れられませんでした");
  record({ t: "message", id: Number(data.message.id), sessionId: session.id });
  return Number(data.message.id);
}

/** 画面から写真・動画（と本文）を送り、その作業の写真・動画を DB の順（投稿、位置）で返す */
export async function sendMedia(page, session, names, text = "") {
  await freshOpen(page, session);
  await attach(page, names);
  if (text) await input(page).fill(text);
  await sendAndWait(page);
  return sessionMedia(session.id);
}

/** 作業の写真・動画（ready のもの、画面の一覧と同じ順） */
export async function sessionMedia(sessionId) {
  const messages = await dbMessages(sessionId);
  return messages.flatMap(m => m.media.filter(x => x.status === "ready"));
}

export function draftDialog(page) {
  return page.getByRole("dialog", { name: "ログ内容の確認・編集" });
}

export function generateButton(page) {
  return page.getByRole("button", { name: /^(ログを生成|生成中…)$/ });
}

export function openDraftButton(page) {
  return page.getByRole("button", { name: /^(下書きを開く|開いています…)$/ });
}

/** 「ログを生成」を押し、/api/log の応答（JSON）を返す。下書き画面が開くまで待つ */
export async function generate(page, { expectOpen = true } = {}) {
  await expect(generateButton(page)).toBeEnabled();
  const responsePromise = page.waitForResponse(r => new URL(r.url()).pathname === "/api/log" && r.request().method() === "POST", { timeout: 170_000 });
  await generateButton(page).click();
  const response = await responsePromise;
  const data = await response.json().catch(() => null);
  if (expectOpen) await expect(draftDialog(page)).toBeVisible({ timeout: 30_000 });
  return { status: response.status(), data };
}

/** 「下書きを開く」を押して開く */
export async function openDraft(page) {
  await expect(openDraftButton(page)).toBeEnabled();
  await openDraftButton(page).click();
  await expect(draftDialog(page)).toBeVisible();
}

/** 下書き画面で選んでいる slug（未選択なら「未選択」） */
export function selectedSlug(dialog) {
  return dialog.locator("p", { hasText: "選んでいる slug:" }).locator("span.font-mono");
}

export function seriesKindLabel(dialog) {
  return dialog.getByTestId("series-kind");
}

export function candidateList(dialog) {
  return dialog.getByRole("list", { name: "系統の候補" });
}

/** 系統の候補が読み終わるまで待つ */
export async function waitCandidates(dialog) {
  await expect(dialog.getByText("候補を読み込み中…")).toHaveCount(0, { timeout: 30_000 });
}

/** 新しい系統の名前を入れて「この名前にする」 */
export async function chooseNewSeries(dialog, name) {
  await dialog.getByRole("textbox", { name: "新しい系統の名前" }).fill(name);
  await dialog.getByRole("button", { name: "この名前にする" }).click();
  await expect(dialog.getByRole("button", { name: "この名前にする" })).toBeVisible();
  await expect(selectedSlug(dialog)).not.toHaveText("未選択");
}

export function titleInput(dialog) {
  return dialog.getByRole("textbox", { name: "タイトル", exact: true }).first();
}

/** 記事に載せる写真・動画のボタン（画面の一覧の順） */
export function pickerButtons(dialog) {
  return dialog.getByRole("list", { name: "記事に載せる写真・動画" }).getByRole("button");
}

/** 選んだ番号（ボタンごと。選ばれていなければ null） */
export async function pickerOrders(dialog) {
  const buttons = pickerButtons(dialog);
  const count = await buttons.count();
  const result = [];
  for (let i = 0; i < count; i++) {
    const label = await buttons.nth(i).getAttribute("aria-label");
    const m = /（(\d+)番目）/.exec(label ?? "");
    result.push(m ? Number(m[1]) : null);
  }
  return result;
}

/** 画面の一覧の i 番目（0から）を、指定した順にタップする */
export async function tapMedia(dialog, indexes) {
  for (const i of indexes) await pickerButtons(dialog).nth(i).click();
}

/**
 * 「登録」を押す。確認（window.confirm）が出たら answers の順に答える（true: 実行、false: キャンセル）。
 * 終わり（下書き画面が閉じる、または「登録」に戻る）まで待ち、確認の文と、/api/register-log の応答を返す。
 */
export async function register(page, { answers = [] } = {}) {
  const dialog = draftDialog(page);
  const confirms = [];
  const responses = [];
  const queue = [...answers];
  const onDialog = async d => {
    confirms.push(d.message());
    const answer = queue.length ? queue.shift() : false;
    if (answer) await d.accept(); else await d.dismiss();
  };
  const onResponse = async r => {
    const p = new URL(r.url()).pathname;
    if (r.request().method() === "POST" && p === "/api/register-log") responses.push({ status: r.status(), body: await r.json().catch(() => null) });
    if (r.request().method() === "PUT" && /^\/api\/sessions\/\d+\/draft$/.test(p)) responses.push({ draft: true, status: r.status(), body: await r.json().catch(() => null) });
  };
  page.on("dialog", onDialog);
  page.on("response", onResponse);
  try {
    await dialog.getByRole("button", { name: "登録", exact: true }).click();
    await expect.poll(async () => (await dialog.isVisible()) ? await dialog.getByRole("button", { name: /^(登録|登録中…)$/ }).innerText() : "closed", { timeout: 120_000 })
      .not.toBe("登録中…");
    // 応答の記録が終わるのを待つ
    await page.waitForTimeout(300);
  } finally {
    page.off("dialog", onDialog);
    page.off("response", onResponse);
  }
  const closed = !(await dialog.isVisible());
  const message = closed
    ? await page.locator("header").getByRole("status").or(page.locator("header").getByRole("alert")).first().innerText().catch(() => "")
    : await dialog.getByRole("status").innerText().catch(() => "");
  return { closed, confirms, responses, message };
}

/** DB: 作業の登録履歴 */
export async function registrationOf(sessionId) {
  const rows = await sql`SELECT session_id, log_type, slug, status, pending_file, pending_media_ids, file_content, media_ids, has_registered_media, commit_sha FROM log_registrations WHERE session_id = ${sessionId}`;
  return rows[0] ?? null;
}

/** DB: 作業の保存済みの下書き */
export async function draftOf(sessionId) {
  const rows = await sql`SELECT draft, media_ids, series_kind FROM log_drafts WHERE session_id = ${sessionId}`;
  return rows[0] ?? null;
}

/** DB: 作業の slug とログ種別 */
export async function sessionRow(sessionId) {
  const rows = await sql`SELECT id, slug, log_type FROM sessions WHERE id = ${sessionId}`;
  return rows[0] ?? null;
}

/** 画面上部の slug 欄とログ種別の選択（幅1024px以上で出る） */
export function headerSlug(page) {
  return page.getByPlaceholder("slug");
}
export function headerType(page) {
  return page.locator("header select").first();
}

/** このリクエストだけを、別のサーバー（失敗を起こすもの）に送る。戻り値を呼ぶと元に戻す */
export async function forwardTo(page, pathPattern, targetBase, { method } = {}) {
  const matcher = url => pathPattern.test(new URL(url).pathname);
  const handler = async route => {
    if (method && route.request().method() !== method) return route.fallback();
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${targetBase}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  };
  await page.route(matcher, handler);
  return () => page.unroute(matcher, handler);
}

/** 登録先ブランチの記事の一覧（全種別）。withCategory なら、指定したログ種別の記事のカテゴリも読む */
export async function branchArticles({ withCategoryOf = null } = {}) {
  const { listLogFiles, readFile } = await import("./site-branch.mjs");
  const result = [];
  for (const logType of ["work", "experience", "development"]) {
    for (const name of await listLogFiles(logType)) {
      const m = /^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d{3,})\.ts$/.exec(name);
      if (!m) continue;
      const entry = { logType, slug: name.replace(/\.ts$/, ""), series: m[1], number: Number(m[2]) };
      if (withCategoryOf === logType) {
        const content = await readFile(`data/logs/${logType}/${name}`);
        entry.category = /["']?category["']?\s*:\s*(["'])(.*?)\1/.exec(content ?? "")?.[2] ?? "";
      }
      result.push(entry);
    }
  }
  return result;
}

/** 系統の次の slug（全種別を通した最大＋1、なければ001） */
export function nextSlugOf(series, articles) {
  const max = articles.filter(a => a.series === series).reduce((m, a) => Math.max(m, a.number), 0);
  return `${series}-${String(max + 1).padStart(3, "0")}`;
}

/** 下書き画面を「キャンセル」で閉じる（確認が出たら実行する）。確認が出たかを返す */
export async function cancelDraft(page) {
  const dialog = draftDialog(page);
  let asked = null;
  const onDialog = d => { asked = d.message(); void d.accept(); };
  page.on("dialog", onDialog);
  try {
    await dialog.getByRole("button", { name: "キャンセル" }).click();
    await expect(dialog).toBeHidden();
  } finally {
    page.off("dialog", onDialog);
  }
  return asked;
}
