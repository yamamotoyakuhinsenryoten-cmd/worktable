// 通信の失敗、再送、中断、応答の喪失（失敗は page.route と通信オフで再現する）
import { test, expect, openSession, attach, tray, input, sendAndWait, sendButton, dbMessages, dbMediaByRequest, collectRequestIds, mediaCountButton, note } from "../support/fixtures.mjs";

const RETRY = "失敗した分を同じ投稿に再送";
// 会話の中の、写真が並ぶ投稿（投稿ごとに1つの一覧）
const photoGroups = page => page.locator("main ul").filter({ has: page.getByRole("button", { name: "写真を拡大" }) });

test("ST-24 1枚目の完了後に通信が切れると、完了分は保存され未完了分は再送つきで残り、再送で同じ投稿に入る", async ({ page, context, createSession }, testInfo) => {
  note(testInfo, "通信のオフは Chrome の通信オフ（context.setOffline）で再現");
  const session = await createSession("ST-24");
  await openSession(page, session);
  await input(page).fill("ST-24 本文");
  await attach(page, ["large-1.jpg", "large-2.jpg", "large-3.jpg"]);

  // 1枚目の仕上げの応答が届いた時点で通信を切る
  await page.route(/\/api\/media\/uploads\/\d+\/complete$/, async route => {
    const response = await route.fetch();
    await route.fulfill({ response });
    await context.setOffline(true);
    await page.unroute(/\/api\/media\/uploads\/\d+\/complete$/);
  });
  await sendButton(page).click();
  await expect(page.getByRole("button", { name: RETRY })).toBeVisible({ timeout: 120_000 });
  await expect(tray(page)).toHaveCount(2);
  // 期待結果「本文は会話か入力欄に表示されたまま」: 送信直後の画面（再読み込みなし）で確かめる
  note(testInfo, "通信が切れた後と再送の後の画面を、再読み込みせずに確認し、そのあと手順5の再読み込みをした");
  const shown = page.locator("main").getByText("ST-24 本文");
  const inInput = await input(page).inputValue();
  await expect(inInput === "ST-24 本文" ? input(page) : shown, "本文が会話にも入力欄にも表示されていない").toBeVisible();
  await expect(page.getByRole("button", { name: "写真を拡大" })).toHaveCount(1);
  let messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.filter(m => m.status === "ready")).toHaveLength(1);

  await context.setOffline(false);
  await page.getByRole("button", { name: RETRY }).click();
  await expect(tray(page)).toHaveCount(0, { timeout: 120_000 });
  // 再送の直後（再読み込みなし）: 本文の投稿に写真が3枚
  await expect(page.locator("main").getByText("ST-24 本文")).toBeVisible();
  await expect(photoGroups(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "写真を拡大" })).toHaveCount(3);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
  // 手順5: 再読み込み
  await page.reload();
  await openSession(page, session);
  await expect(page.locator("main").getByText("ST-24 本文")).toBeVisible();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
  messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-24 本文");
  expect(messages[0].media.map(m => m.status)).toEqual(["ready", "ready", "ready"]);
});

test("ST-25 通信がない状態で送ると投稿はできず本文と添付が残り、通信を戻して送り直すと1件になる", async ({ page, context, createSession }) => {
  const session = await createSession("ST-25");
  await openSession(page, session);
  await input(page).fill("ST-25 本文");
  await attach(page, ["photo-15.jpg", "photo-16.jpg"]);
  await context.setOffline(true);
  await sendButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "photo-16.jpg:" })).toBeVisible();
  await expect(sendButton(page)).toHaveText("送信");
  await expect(input(page)).toHaveValue("ST-25 本文");
  await expect(tray(page)).toHaveCount(2);
  expect(await dbMessages(session.id)).toHaveLength(0);

  await context.setOffline(false);
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-25 本文");
  expect(messages[0].media).toHaveLength(2);
});

test("ST-26 3枚のうち1枚だけ失敗させ、遮断を解いて再送すると投稿は1件のまま3枚になる", async ({ page, createSession }, testInfo) => {
  note(testInfo, "2枚目の R2 への PUT だけを page.route で遮断");
  const session = await createSession("ST-26");
  await openSession(page, session);
  let puts = 0;
  await page.route(url => /r2\.cloudflarestorage\.com/.test(url.href), async route => {
    if (route.request().method() === "PUT" && ++puts === 2) return route.abort("failed");
    return route.continue();
  });
  await attach(page, ["photo-17.jpg", "photo-18.jpg", "photo-19.jpg"]);
  await sendAndWait(page);
  await expect(page.getByRole("button", { name: RETRY })).toBeVisible();
  let messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.filter(m => m.status === "ready")).toHaveLength(2);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.getByRole("button", { name: RETRY }).click();
  await expect(tray(page)).toHaveCount(0, { timeout: 60_000 });
  messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.status)).toEqual(["ready", "ready", "ready"]);

  // 「会話」の画面を、再読み込みせずに見る（見えた数を備考に残してから判定する）
  const thumbs = page.getByRole("button", { name: "写真を拡大" });
  await expect.poll(() => thumbs.count(), { timeout: 15_000 }).toBe(3).catch(() => {});
  const groups = await photoGroups(page).count();
  const shown = await thumbs.count();
  const listed = await mediaCountButton(page).getAttribute("aria-label").catch(() => null) ?? await mediaCountButton(page).innerText();
  note(testInfo, `再送の後の「会話」の画面（再読み込みなし）: 写真のある投稿 ${groups}件、写真 ${shown}枚、上部の表示「${listed}」`);
  expect(groups).toBe(1);
  expect(shown).toBe(3);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
});

test("ST-28 送信の途中で再読み込みすると、終わった分だけが残り、増えない", async ({ page, createSession }, testInfo) => {
  note(testInfo, "3枚目の R2 への PUT を止めた状態（低速の代わり）で、送信中：2／5 の表示を見てから再読み込みし、1分待った");
  const session = await createSession("ST-28");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);
  let puts = 0;
  await page.route(url => /r2\.cloudflarestorage\.com/.test(url.href), async route => {
    if (route.request().method() === "PUT" && ++puts >= 3) return; // 応答しないまま止める
    return route.continue();
  });
  await attach(page, ["photo-01.jpg", "photo-02.jpg", "photo-03.jpg", "photo-04.jpg", "photo-05.jpg"]);
  await sendButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: "写真・動画を送信中：2／5" })).toBeVisible({ timeout: 60_000 });
  const noted = 2;
  await page.reload();
  await page.unrouteAll({ behavior: "ignoreErrors" });

  const readyCount = async () => (await dbMessages(session.id)).flatMap(m => m.media).filter(m => m.status === "ready").length;
  const first = await readyCount();
  expect(first).toBeGreaterThanOrEqual(noted);
  expect(first).toBeLessThanOrEqual(noted + 1);
  await page.waitForTimeout(60_000);
  expect(await readyCount()).toBe(first);
  const rows = (await Promise.all([...requestIds].map(dbMediaByRequest))).flat();
  expect(rows.length).toBeLessThanOrEqual(3);

  await openSession(page, session);
  await expect(mediaCountButton(page)).toHaveAccessibleName(`写真・動画の一覧（${first}件）`);
  const thumbs = page.getByRole("button", { name: "写真を拡大" }).locator("img");
  await expect(thumbs).toHaveCount(first);
  await expect.poll(() => thumbs.evaluateAll(els => els.every(el => el.complete && el.naturalWidth > 0))).toBe(true);
});

test("ST-97 保存後に応答だけを失わせて再送すると、投稿と写真は1組だけになる", async ({ page, createSession }, testInfo) => {
  note(testInfo, "仕上げ（complete）の要求はサーバーに届け、応答だけを page.route で捨てて再現");
  const session = await createSession("ST-97");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);
  await page.route(/\/api\/media\/uploads\/\d+\/complete$/, async route => {
    await route.fetch();
    await route.abort("failed");
  });
  await input(page).fill("ST-97 本文");
  await attach(page, ["photo-06.jpg", "photo-07.jpg", "photo-08.jpg"]);
  await sendAndWait(page);
  await expect(input(page)).toHaveValue("ST-97 本文");
  await expect(tray(page)).toHaveCount(3);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  await page.reload();
  await openSession(page, session);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");

  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-97 本文");
  expect(messages[0].media).toHaveLength(3);
  expect(requestIds.size).toBe(1);
  const rows = await dbMediaByRequest([...requestIds][0]);
  expect(rows.map(r => r.status)).toEqual(["ready", "ready", "ready"]);
  expect(new Set(rows.map(r => r.object_key)).size).toBe(3);
});
