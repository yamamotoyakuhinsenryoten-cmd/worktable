// 作業を開かずに送る（画面が日時のタイトルの作業を作る）
// 後始末: この作業はタイトルが [E2E-PW] で始まらないため、台帳に印（origin: "auto-title"）をつけ、
// 台帳の ID とタイトルの完全一致、中の投稿がすべて台帳にあるときだけ消す（初回は別に了承を待つ）。
import { test, expect, attach, tray, sendAndWait, dbMessages, mediaCountButton, note } from "../support/fixtures.mjs";
import { GOOD_URL } from "../support/env.mjs";

test.describe("作業を開かずに送る", () => {
  test.use({ autoTitleSessions: true });

  test("ST-12 作業を開かずに写真1枚を送ると、日時のタイトルの新しい作業が1つ増え、その中に写真がある", async ({ page }, testInfo) => {
    note(testInfo, "後始末は、台帳に記録した作業の ID とタイトルの完全一致で行った（タイトルの形では選ばない）");
    const listIds = async () => {
      const response = await page.request.get(`${GOOD_URL}/api/sessions`);
      expect(response.ok()).toBe(true);
      return new Set((await response.json()).sessions.map(s => Number(s.id)));
    };
    await page.goto("/");
    await expect(page.getByPlaceholder("ここに雑に書く……")).toBeVisible();
    // 作業を選んでいない（作業の写真・動画の件数のボタンがない）
    await expect(mediaCountButton(page)).toHaveCount(0);
    const before = await listIds();

    await attach(page, ["photo-10.jpg"]);
    await expect(tray(page)).toHaveCount(1);
    const completed = page.waitForResponse(r => /\/api\/media\/uploads\/\d+\/complete$/.test(r.url()) && r.request().method() === "POST");
    await sendAndWait(page);
    const data = await (await completed).json();
    const created = { id: Number(data.session.id), title: data.session.title };
    note(testInfo, `作られた作業のタイトル: ${created.title}`);

    // 日時のタイトル（例: 2026/12/09 07:15）
    expect(created.title).toMatch(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/);
    expect(before.has(created.id)).toBe(false);
    const after = await listIds();
    const added = [...after].filter(id => !before.has(id));
    expect(added).toEqual([created.id]);

    // 画面（再読み込みなし）: 作業の一覧に出て、開いている作業に写真がある
    await expect(page.getByRole("button", { name: created.title, exact: true }).first()).toBeVisible();
    await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（1件）");
    const thumb = page.getByRole("button", { name: "写真を拡大" });
    await expect(thumb).toHaveCount(1);
    await expect.poll(() => thumb.locator("img").evaluate(img => img.complete && img.naturalWidth)).toBeGreaterThan(0);

    const messages = await dbMessages(created.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].media.map(m => [m.kind, m.status])).toEqual([["image", "ready"]]);
  });
});
