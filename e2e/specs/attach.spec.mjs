// 添付（積み足し、×、上限、画面幅、「話す」）
import { test, expect, file, reopen, openSession, attach, tray, sendButton, input, sendAndWait, dbMessages, mediaCountButton, collectRequestIds } from "../support/fixtures.mjs";

test("ST-05 2回に分けた添付が積み足され、×で外した分は送られない", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-05");
  await openSession(page, session);
  await attach(page, ["photo-01.jpg", "photo-02.jpg"]);
  await attach(page, ["photo-03.jpg"]);
  await expect(tray(page)).toHaveCount(3);
  await page.getByRole("button", { name: "photo-02.jpgを外す" }).click();
  await expect(tray(page)).toHaveCount(2);
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);

  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.status)).toEqual(["ready", "ready"]);
  await reopen(page, session, testInfo);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
});

test("ST-08 20個は添付でき、21個目は理由が出て添付されない", async ({ page, createSession }) => {
  const session = await createSession("ST-08");
  await openSession(page, session);
  const photos = Array.from({ length: 15 }, (_, i) => `photo-${String(i + 1).padStart(2, "0")}.jpg`);
  await attach(page, [...photos, "video-1.mp4", "video-2.mp4", "video-3.mp4", "video-4.mp4", "video-5.mp4"]);
  await expect(tray(page)).toHaveCount(20);
  await attach(page, ["photo-16.jpg"]);
  await expect(tray(page)).toHaveCount(20);
  await expect(page.getByRole("alert").filter({ hasText: "photo-16.jpg: 1回に送れるのは20個までです" })).toBeVisible();
});

test("ST-09 200MBちょうどの動画は添付でき、1バイト超は理由が出て添付されない", async ({ page, createSession }) => {
  const session = await createSession("ST-09");
  await openSession(page, session);
  await attach(page, ["video-200mb.mp4"]);
  await expect(tray(page)).toHaveCount(1);
  await attach(page, ["video-200mb-plus1.mp4"]);
  await expect(tray(page)).toHaveCount(1);
  await expect(page.getByRole("alert").filter({ hasText: "video-200mb-plus1.mp4: 動画は1本200MBまでです" })).toBeVisible();
  await expect(page.getByRole("button", { name: "video-200mb.mp4を外す" })).toBeVisible();
});

test("ST-10 21枚を一度に選ぶ、写真と超過動画を一緒に選ぶ、20個から1個外して1個足す", async ({ page, createSession }) => {
  const session = await createSession("ST-10");
  await openSession(page, session);
  const all = Array.from({ length: 21 }, (_, i) => `photo-${String(i + 1).padStart(2, "0")}.jpg`);
  // 1. 一度に21枚
  await attach(page, all);
  await expect(tray(page)).toHaveCount(20);
  await expect(page.getByRole("alert").filter({ hasText: "photo-21.jpg: 1回に送れるのは20個までです" })).toBeVisible();
  // 2. すべて外し、写真1枚と 200MB を超える動画を一緒に選ぶ
  for (let i = 0; i < 20; i++) await page.getByRole("button", { name: /を外す$/ }).first().click();
  await expect(tray(page)).toHaveCount(0);
  await attach(page, ["photo-01.jpg", "video-200mb-plus1.mp4"]);
  await expect(tray(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "photo-01.jpgを外す" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "video-200mb-plus1.mp4: 動画は1本200MBまでです" })).toBeVisible();
  // 3. 20個にして、1個外して1個足す
  await attach(page, all.slice(1, 20));
  await expect(tray(page)).toHaveCount(20);
  await page.getByRole("button", { name: "photo-05.jpgを外す" }).click();
  await expect(tray(page)).toHaveCount(19);
  await attach(page, ["photo-21.jpg"]);
  await expect(tray(page)).toHaveCount(20);
  await expect(page.getByRole("button", { name: "photo-21.jpgを外す" })).toBeVisible();
});

test("ST-11 50MBちょうどの写真は添付でき、1バイト超は理由が出て添付されない", async ({ page, createSession }) => {
  const session = await createSession("ST-11");
  await openSession(page, session);
  await attach(page, ["image-50mb.jpg", "image-50mb-plus1.jpg"]);
  await expect(tray(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "image-50mb.jpgを外す" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "image-50mb-plus1.jpg: 写真は1枚50MBまでです" })).toBeVisible();
});

for (const [id, width] of [["ST-13", 767], ["ST-14", 768]]) {
  test(`${id} 幅${width}pxで「＋」から添付して送信できる`, async ({ page, createSession }, testInfo) => {
    const session = await createSession(id);
    await openSession(page, session);
    await page.setViewportSize({ width, height: 800 });
    const plus = page.getByRole("button", { name: "写真・動画を添付" });
    await expect(plus).toBeVisible();
    const chooser = page.waitForEvent("filechooser");
    await plus.click();
    await (await chooser).setFiles([file("photo-04.jpg")]);
    await expect(tray(page)).toHaveCount(1);
    await sendAndWait(page);
    // 期待結果「保存されてサムネイルが出る」: 送信直後の画面で確かめる（出なければ不合格。続けて保存は確かめる）
    await expect.soft(page.getByRole("button", { name: "写真を拡大" }), "送信直後の画面にサムネイルが出ない").toHaveCount(1, { timeout: 10_000 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await reopen(page, session, testInfo);
    await page.setViewportSize({ width, height: 800 });
    const thumb = page.getByRole("button", { name: "写真を拡大" });
    await expect(thumb).toHaveCount(1);
    await expect(thumb.locator("img")).toHaveJSProperty("complete", true);
    expect(await thumb.locator("img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    const messages = await dbMessages(session.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].media).toHaveLength(1);
  });
}

test("ST-15 写真を添付して「話す」にすると送れず、「書く」に戻すと添付を保って送れる", async ({ page, createSession }) => {
  const session = await createSession("ST-15");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);
  const sent = [];
  page.on("request", r => { if (r.method() === "POST" && /\/api\/(messages|chat|media\/uploads)/.test(r.url())) sent.push(r.url()); });

  await attach(page, ["photo-05.jpg"]);
  await input(page).fill("ST-15 本文");
  await page.getByRole("button", { name: "話す", exact: true }).click();
  await expect(page.getByText("写真・動画は「書く」で送信できます。")).toBeVisible();
  await expect(sendButton(page)).toBeDisabled();
  await input(page).press("Enter");
  await page.waitForTimeout(1500);
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "書く", exact: true }).click();
  await expect(tray(page)).toHaveCount(1);
  await expect(input(page)).toHaveValue("ST-15 本文");
  await sendAndWait(page);
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-15 本文");
  expect(messages[0].media).toHaveLength(1);
  expect(requestIds.size).toBe(1);
});
