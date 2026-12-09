// 変えない仕様（本文だけの送信、「書く／話す」、Enter、slug 欄の表示幅）
import { test, expect, openSession, input, sendButton, dbMessages } from "../support/fixtures.mjs";

function writeTalk(page) {
  return page.getByRole("button", { name: /^(書く|話す)$/ });
}

test("ST-70 幅767px: 「書く」が左で初期選択、空では送れず、Enter は改行になる", async ({ page, createSession }) => {
  const session = await createSession("ST-70");
  const posted = [];
  page.on("request", r => { if (r.method() === "POST" && /\/api\/(messages|chat|media\/uploads)$/.test(new URL(r.url()).pathname)) posted.push(r.url()); });
  await page.setViewportSize({ width: 767, height: 800 });
  await page.goto("/");
  // 開き直して、メニューから作業を開く
  await page.getByRole("button", { name: "メニューを開く" }).click();
  await page.getByRole("button", { name: session.title, exact: true }).click();
  await expect(page.getByRole("button", { name: /写真・動画の一覧/ })).toBeVisible();

  const toggle = writeTalk(page);
  expect((await toggle.allInnerTexts()).map(t => t.trim())).toEqual(["書く", "話す"]);
  await expect(toggle.nth(0)).toHaveClass(/bg-white/);
  await expect(toggle.nth(1)).not.toHaveClass(/bg-white/);

  await expect(sendButton(page)).toBeDisabled();
  await input(page).fill("ST-70 一行目");
  await input(page).press("Enter");
  await input(page).pressSequentially("二行目");
  await expect(input(page)).toHaveValue("ST-70 一行目\n二行目");
  await page.waitForTimeout(1000);
  expect(posted).toEqual([]);
  expect(await dbMessages(session.id)).toHaveLength(0);
});

test("ST-71 幅768px: Shift+Enter は改行、Enter は本文だけの投稿として保存される", async ({ page, createSession }) => {
  const session = await createSession("ST-71");
  await openSession(page, session);
  await page.setViewportSize({ width: 768, height: 800 });
  await input(page).fill("ST-71 一行目");
  await input(page).press("Shift+Enter");
  await input(page).pressSequentially("二行目");
  await expect(input(page)).toHaveValue("ST-71 一行目\n二行目");
  expect(await dbMessages(session.id)).toHaveLength(0);

  const saved = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/messages");
  await input(page).press("Enter");
  expect((await saved).ok()).toBe(true);
  await expect(input(page)).toHaveValue("");
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].content).toBe("ST-71 一行目\n二行目");
  expect(messages[0].media).toHaveLength(0);
  expect(messages[0].role).toBe("user");
});

test("ST-72 slug 欄と種別の選択は、1023pxでは出ず、1024pxでは出る", async ({ page, createSession }) => {
  const session = await createSession("ST-72");
  await openSession(page, session);
  const slug = page.getByPlaceholder("slug");
  const type = page.locator("header select").first();
  await page.setViewportSize({ width: 1023, height: 800 });
  await expect(slug).toBeHidden();
  await expect(type).toBeHidden();
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(slug).toBeVisible();
  await expect(type).toBeVisible();
});
