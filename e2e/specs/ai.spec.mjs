// AI への入力に、写真・動画の情報と本文のない投稿が入らないこと（AI の呼び出しは page.route で受け止め、偽の応答を返す）
import { test, expect, reopen, openSession, attach, input, sendAndWait, dbMessages } from "../support/fixtures.mjs";

const NOTE = "ブラウザから /api/chat・/api/log・/api/todos/draft に送る中身を page.route で受け止めて確認（OpenAI は呼ばず偽の応答を返した）";

/** AI に送る発言の一覧が、本文のある投稿の role と content だけか */
function expectTextOnly(messages, keys) {
  expect(Array.isArray(messages)).toBe(true);
  for (const m of messages) {
    expect(Object.keys(m).sort()).toEqual(["content", "role"]);
    expect(m.content.trim()).not.toBe("");
  }
  const json = JSON.stringify(messages);
  for (const key of keys) expect(json).not.toContain(key);
  expect(json).not.toMatch(/media\/|thumbKey|objectKey|\.jpg|\.mp4/);
}

async function prepare(page, createSession, label, testInfo) {
  const session = await createSession(label);
  await openSession(page, session);
  await input(page).fill(`${label} 本文1`);
  await sendAndWait(page);
  await attach(page, ["photo-15.jpg"]);
  await sendAndWait(page);
  await attach(page, ["video-5.mp4"]);
  await sendAndWait(page);
  await input(page).fill(`${label} 本文2`);
  await sendAndWait(page);
  const messages = await dbMessages(session.id);
  expect(messages.map(m => m.content === "")).toEqual([false, true, true, false]);
  const keys = messages.flatMap(m => m.media.flatMap(x => [x.object_key, x.thumb_key])).filter(Boolean);
  await reopen(page, session, testInfo);
  return { session, keys };
}

test("ST-16 ログ生成と「話す」の AI への入力に、写真の情報と本文のない投稿が含まれない", async ({ page, createSession }, testInfo) => {
  testInfo.annotations.push({ type: "note", description: NOTE });
  const { keys } = await prepare(page, createSession, "ST-16", testInfo);

  // ログを生成
  let logBody = null;
  await page.route("**/api/log", async route => {
    logBody = route.request().postDataJSON();
    await route.fulfill({ status: 500, json: { error: "E2E: ログ生成は呼びません" } });
  });
  await page.getByRole("button", { name: "ログを生成" }).click();
  await expect.poll(() => logBody).not.toBeNull();
  expect(logBody.messages).toHaveLength(2);
  expectTextOnly(logBody.messages, keys);

  // 話す
  let chatBody = null;
  await page.route("**/api/chat", async route => {
    chatBody = route.request().postDataJSON();
    await route.fulfill({ json: { content: "E2E: 偽の応答", sources: [], categoryIds: [], categoryClassification: "unclassified" } });
  });
  await page.getByRole("button", { name: "話す", exact: true }).click();
  await input(page).fill("ST-16 話す");
  await page.getByRole("button", { name: /^送信$/ }).click();
  await expect(page.getByText("E2E: 偽の応答")).toBeVisible();
  expect(chatBody.messages.map(m => m.content)).toEqual(["ST-16 本文1", "ST-16 本文2", "ST-16 話す"]);
  expectTextOnly(chatBody.messages, keys);
});

test("ST-17 本文のない投稿には「TODOを作成」がなく、TODO案の入力にも含まれない", async ({ page, createSession }, testInfo) => {
  testInfo.annotations.push({ type: "note", description: NOTE });
  const { keys } = await prepare(page, createSession, "ST-17", testInfo);

  // 投稿4件のうち、本文のある2件だけにボタンがある
  const bubbles = page.locator("main div.whitespace-pre-wrap");
  await expect(bubbles).toHaveCount(4);
  const hasButton = [];
  for (let i = 0; i < 4; i++) hasButton.push(await bubbles.nth(i).getByRole("button", { name: /TODOを作成/ }).count());
  expect(hasButton).toEqual([1, 0, 0, 1]);

  let draftBody = null;
  const created = [];
  page.on("request", r => { if (r.method() === "POST" && new URL(r.url()).pathname === "/api/todos") created.push(r.url()); });
  await page.route("**/api/todos/draft", async route => {
    draftBody = route.request().postDataJSON();
    await route.fulfill({ json: { draft: { title: "E2E", content: "E2E" } } });
  });
  await bubbles.nth(3).getByRole("button", { name: /TODOを作成/ }).click();
  await expect.poll(() => draftBody).not.toBeNull();
  expect(draftBody.selected).toEqual({ role: "user", content: "ST-17 本文2" });
  expect(draftBody.context.map(m => m.content)).toEqual(["ST-17 本文1", "ST-17 本文2"]);
  expectTextOnly(draftBody.context, keys);

  // TODO は作らずに閉じる
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  if (await dialog.isVisible()) await dialog.getByRole("button", { name: /キャンセル|閉じる/ }).first().click();
  await expect(dialog).toBeHidden();
  expect(created).toEqual([]);
});
