// テストの共通部品: 作ったものを台帳に記録する、作業を作る・開く、添付して送る、DB と R2 を調べる
import { test as base, expect } from "@playwright/test";
import path from "node:path";
import { GENERATED_DIR, GOOD_URL, TITLE_PREFIX } from "./env.mjs";
import { sql } from "./db.mjs";
import { record } from "./ledger.mjs";

export { expect };
export const file = name => path.join(GENERATED_DIR, name);
export const UUID_KEY = /^media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|mp4|mov)$/;
const RUN_ID = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12);

function pathOf(url) {
  try { return new URL(url).pathname; } catch { return ""; }
}

/**
 * ブラウザの通信を見て、作ったものを台帳に書く。
 * autoTitle が true のテスト（ST-12）だけ、画面が作った日時のタイトルの作業に origin: "auto-title" の印をつける。
 * 印のある作業は、後始末で「台帳の ID とタイトルの完全一致」と「中の投稿がすべて台帳にある」がそろったときだけ消す。
 */
function watchContext(context, pending, autoTitle) {
  const sessionEntry = session => {
    const entry = { t: "session", id: Number(session.id), title: session.title };
    if (autoTitle && !String(session.title).startsWith(TITLE_PREFIX)) entry.origin = "auto-title";
    return entry;
  };
  const mediaIdToClient = new Map();
  context.on("request", request => {
    if (request.method() !== "POST" || pathOf(request.url()) !== "/api/media/uploads") return;
    const body = request.postDataJSON();
    if (body?.clientRequestId && body?.clientMediaId) {
      record({ t: "media-intent", clientRequestId: body.clientRequestId, clientMediaId: body.clientMediaId });
    }
  });
  context.on("response", response => {
    const request = response.request();
    if (request.method() !== "POST") return;
    const p = pathOf(response.url());
    const job = (async () => {
      if (p === "/api/media/uploads") {
        const body = request.postDataJSON();
        const data = await response.json().catch(() => null);
        if (!data?.id) return;
        mediaIdToClient.set(Number(data.id), body.clientMediaId);
        // 作ったキーを、ID と clientMediaId の完全一致で引いて台帳に書く
        const rows = await sql`SELECT id, object_key, thumb_key, staging_key FROM message_media WHERE id = ${data.id} AND client_media_id = ${body.clientMediaId}`;
        if (rows[0]) record({ t: "media", id: Number(rows[0].id), clientMediaId: body.clientMediaId, clientRequestId: body.clientRequestId, objectKey: rows[0].object_key, thumbKey: rows[0].thumb_key, stagingKey: rows[0].staging_key });
      } else if (/^\/api\/media\/uploads\/\d+\/complete$/.test(p)) {
        const data = await response.json().catch(() => null);
        if (!data?.message) return;
        record({ t: "message", id: Number(data.message.id), sessionId: Number(data.session.id) });
        if (data.session && !String(data.session.title).startsWith(TITLE_PREFIX)) {
          record({ ...sessionEntry(data.session), note: "送信で作られた作業" });
        }
        const clientRequestId = request.postDataJSON()?.clientRequestId;
        for (const m of data.message.media ?? []) {
          const clientMediaId = mediaIdToClient.get(Number(m.id));
          if (clientMediaId) record({ t: "media", id: Number(m.id), clientMediaId, clientRequestId, objectKey: m.objectKey, thumbKey: m.thumbKey });
        }
      } else if (p === "/api/messages") {
        const data = await response.json().catch(() => null);
        if (data?.message?.id) record({ t: "message", id: Number(data.message.id), sessionId: Number(data.message.session_id ?? request.postDataJSON()?.sessionId) });
      } else if (p === "/api/sessions") {
        const data = await response.json().catch(() => null);
        if (data?.session?.id) record(sessionEntry(data.session));
      }
    })().catch(error => console.error("台帳への記録に失敗しました:", error.message));
    pending.push(job);
  });
}

export const test = base.extend({
  // 画面が作る日時のタイトルの作業を、後始末の対象として台帳に印をつけるか（ST-12 だけ test.use で true にする）
  autoTitleSessions: [false, { option: true }],
  // 2つ目の引数は Playwright の fixture の受け渡し（React のフックの規則に当たらないよう provide と呼ぶ）
  context: async ({ context, autoTitleSessions }, provide) => {
    const pending = [];
    watchContext(context, pending, autoTitleSessions);
    await provide(context);
    await Promise.allSettled(pending);
  },
  /** テスト用の作業を作る（タイトルは [E2E-PW] で始まる） */
  createSession: async ({ request }, provide) => {
    await provide(async (label, baseURL = GOOD_URL) => {
      const title = `${TITLE_PREFIX} ${label} ${RUN_ID}-${Math.random().toString(36).slice(2, 6)}`;
      const response = await request.post(`${baseURL}/api/sessions`, { data: { title, logType: "work", slug: "" } });
      const data = await response.json();
      if (!response.ok() || !data.session?.id) throw new Error("作業を作れませんでした");
      record({ t: "session", id: Number(data.session.id), title: data.session.title });
      return { id: Number(data.session.id), title: data.session.title };
    });
  },
});

/** 作業一覧から、その作業を開く（幅768px以上の画面） */
export async function openSession(page, session, baseURL = GOOD_URL) {
  if (!page.url().startsWith(baseURL)) await page.goto(`${baseURL}/`);
  const button = page.getByRole("button", { name: session.title, exact: true });
  await expect(button).toBeVisible({ timeout: 30_000 });
  await button.click();
  await expect(page.getByRole("button", { name: /写真・動画の一覧（\d+件）/ })).toBeVisible();
}

export function attachInput(page) {
  return page.locator('input[type="file"][accept="image/*,video/*"]');
}

// 再生できる動画（サムネイルが作られるもの。位置情報の目印つきの動画も、先頭は再生できる）
const PLAYABLE_VIDEO = /^video-(gps|plain|\d|marker-in-mdat)\.mp4$/;

/** 添付する。再生できる動画は、人が見るのと同じく、添付の一覧にサムネイルが出るまで待つ */
export async function attach(page, names) {
  await attachInput(page).setInputFiles(names.map(file));
  for (const name of new Set(names.filter(n => PLAYABLE_VIDEO.test(n)))) {
    const item = page.getByRole("list", { name: "添付する写真・動画" }).getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: `${name}を外す` }) });
    await expect(item.locator("img").first()).toBeVisible({ timeout: 30_000 });
  }
}

/**
 * 再読み込みして作業を開き直す。
 * 送信直後の表示が確認の目的でないケースでは、保存された結果を開き直してから画面で確かめる（備考に書く）。
 */
export async function reopen(page, session, testInfo, baseURL = GOOD_URL) {
  if (testInfo && !testInfo.annotations.some(a => a.description?.startsWith(REOPEN_NOTE))) testInfo.annotations.push({ type: "note", description: REOPEN_NOTE });
  await page.goto(`${baseURL}/`);
  await openSession(page, session, baseURL);
}
export const REOPEN_NOTE = "画面の確認は、再読み込みして作業を開き直してから行った（送信直後の画面は ST-13・ST-14・ST-24・ST-26 で確認）。";

export function tray(page) {
  return page.getByRole("list", { name: "添付する写真・動画" }).getByRole("listitem");
}

export function sendButton(page) {
  return page.getByRole("button", { name: /^(送信|送信中…)$/ });
}

export function input(page) {
  return page.getByPlaceholder("ここに雑に書く……");
}

/** 送信して、送信中の表示が消えるまで待つ */
export async function sendAndWait(page) {
  await sendButton(page).click();
  await expect(sendButton(page)).toHaveText("送信", { timeout: 120_000 });
}

/** 作業の写真・動画の件数（画面上部のボタン） */
export function mediaCountButton(page) {
  return page.getByRole("button", { name: /写真・動画の一覧（\d+件）/ });
}

/** DB: 作業の投稿と、ready の写真・動画 */
export async function dbMessages(sessionId) {
  const messages = await sql`SELECT id, content, role, client_request_id FROM messages WHERE session_id = ${sessionId} ORDER BY id`;
  const result = [];
  for (const m of messages) {
    const media = await sql`SELECT id, kind, status, position, object_key, thumb_key, staging_key, content_type, size_bytes, client_media_id
      FROM message_media WHERE message_id = ${m.id} ORDER BY position, id`;
    result.push({ ...m, id: Number(m.id), media: media.map(x => ({ ...x, id: Number(x.id) })) });
  }
  return result;
}

/** DB: 送信（clientRequestId）ごとの写真・動画の行（pending も含む） */
export async function dbMediaByRequest(clientRequestId) {
  const rows = await sql`SELECT id, kind, status, position, object_key, thumb_key, staging_key, message_id FROM message_media WHERE client_request_id = ${clientRequestId} ORDER BY position, id`;
  return rows.map(x => ({ ...x, id: Number(x.id) }));
}

/** ブラウザから送った送信 ID を集める */
export function collectRequestIds(page) {
  const ids = new Set();
  page.on("request", request => {
    if (request.method() === "POST" && pathOf(request.url()) === "/api/media/uploads") {
      const id = request.postDataJSON()?.clientRequestId;
      if (id) ids.add(id);
    }
  });
  return ids;
}

/** R2 への PUT（署名付きURL）か */
export function isR2Put(request) {
  return request.method() === "PUT" && /r2\.cloudflarestorage\.com/.test(request.url());
}

/** 部分的にしか自動で確かめていないケースの印（xlsx の結果欄は空けて、備考に書く） */
export function markPartial(testInfo, note) {
  testInfo.annotations.push({ type: "partial", description: note });
}

export function note(testInfo, text) {
  testInfo.annotations.push({ type: "note", description: text });
}
