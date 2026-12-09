// 送信、保存、一覧、拡大・再生、読み込み
import sharp from "sharp";
import { test, expect, reopen, openSession, attach, tray, input, sendAndWait, dbMessages, mediaCountButton, note, UUID_KEY } from "../support/fixtures.mjs";
import { sql } from "../support/db.mjs";
import { openPanel, closePanel, openFromPanel, expectImageShown, expectVideoPlays, deleteFromViewer } from "../support/media-helpers.mjs";
import { mediaUrl } from "../support/env.mjs";
import { head, read } from "../support/r2.mjs";

test("ST-06 本文＋写真2枚＋動画1本が1件、本文なしの写真が1件として保存され、再読み込み後も残る", async ({ page, createSession }) => {
  const session = await createSession("ST-06");
  await openSession(page, session);
  await input(page).fill("ST-06 本文");
  await attach(page, ["photo-01.jpg", "photo-02.jpg", "video-plain.mp4"]);
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  await attach(page, ["photo-03.jpg"]);
  await sendAndWait(page);

  await page.reload();
  await openSession(page, session);
  await expect(page.locator("main").getByText("ST-06 本文")).toBeVisible();
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（4件）");

  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(2);
  expect(messages[0].content).toBe("ST-06 本文");
  expect(messages[0].media.map(m => [m.kind, m.status])).toEqual([["image", "ready"], ["image", "ready"], ["video", "ready"]]);
  expect(messages[1].content).toBe("");
  expect(messages[1].media.map(m => m.kind)).toEqual(["image"]);
});

test("ST-21 同じ写真2回・同じ動画2回の保存先の名前がすべて異なり、元の名前も連番も含まない", async ({ page, createSession }) => {
  const session = await createSession("ST-21");
  await openSession(page, session);
  for (const name of ["photo-06.jpg", "photo-06.jpg", "video-1.mp4", "video-1.mp4"]) {
    await attach(page, [name]);
    await sendAndWait(page);
  }
  const media = (await dbMessages(session.id)).flatMap(m => m.media);
  expect(media).toHaveLength(4);
  const keys = media.flatMap(m => [m.object_key, m.thumb_key]).filter(Boolean);
  expect(keys.length).toBeGreaterThanOrEqual(6);
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of keys) {
    expect(key).toMatch(UUID_KEY);
    expect(key).not.toMatch(/photo|video-1|\b0*[1-4]\.(jpg|mp4)$/);
  }
});

test("ST-29 同じ写真を二度送ると2つとも保存され、エラーは出ない", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-29");
  await openSession(page, session);
  for (let i = 0; i < 2; i++) {
    await attach(page, ["photo-07.jpg"]);
    await sendAndWait(page);
  }
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
  const media = (await dbMessages(session.id)).flatMap(m => m.media);
  expect(media.map(m => m.status)).toEqual(["ready", "ready"]);
  await reopen(page, session, testInfo);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
});

test("ST-31 一覧と会話にサムネイルが出て、写真は拡大し、動画は再生される", async ({ page, createSession }) => {
  const session = await createSession("ST-31");
  await openSession(page, session);
  await attach(page, ["photo-08.jpg", "video-plain.mp4"]);
  await sendAndWait(page);
  await page.reload();
  await openSession(page, session);

  // 会話のサムネイル
  const thumbs = page.getByRole("button", { name: /写真を拡大|動画を再生/ });
  await expect(thumbs).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await expect.poll(() => thumbs.nth(i).locator("img").evaluate(img => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  }
  // 一覧のサムネイルと、拡大・再生
  const panel = await openPanel(page);
  await expect(panel.getByRole("button", { name: /写真を拡大|動画を再生/ })).toHaveCount(2);
  await closePanel(page);
  let viewer = await openFromPanel(page, 0);
  await expectImageShown(viewer);
  await viewer.getByRole("button", { name: "閉じる" }).click();
  viewer = await openFromPanel(page, 1);
  await expectVideoPlays(viewer);
});

test("ST-32 1回の送信の写真A・動画・写真Bが一覧で添付順に並び、別の作業には出ない", async ({ page, createSession }) => {
  const x = await createSession("ST-32-X");
  const y = await createSession("ST-32-Y");
  await openSession(page, x);
  await attach(page, ["photo-09.jpg", "video-2.mp4", "photo-10.jpg"]);
  await sendAndWait(page);
  await page.reload();
  await openSession(page, x);

  const [message] = await dbMessages(x.id);
  expect(message.media.map(m => m.kind)).toEqual(["image", "video", "image"]);
  const panel = await openPanel(page);
  const buttons = panel.getByRole("button", { name: /写真を拡大|動画を再生/ });
  await expect(buttons).toHaveCount(3);
  expect(await buttons.evaluateAll(els => els.map(el => el.getAttribute("aria-label")))).toEqual(["写真を拡大", "動画を再生", "写真を拡大"]);
  const srcs = await buttons.locator("img").evaluateAll(els => els.map(el => el.getAttribute("src")));
  expect(srcs).toEqual(message.media.map(m => mediaUrl(m.thumb_key)));
  await closePanel(page);

  await openSession(page, y);
  const yPanel = await openPanel(page);
  await expect(yPanel.getByText("まだ写真・動画はありません。")).toBeVisible();
});

test("ST-98 開いただけではサムネイルだけが読まれ、拡大と再生で本体が読まれる", async ({ page, createSession }) => {
  const session = await createSession("ST-98");
  await openSession(page, session);
  await attach(page, ["photo-11.jpg", "video-3.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const [photo, video] = message.media;

  // 新しく開き直して、保存先への読み込みを記録する
  const loaded = [];
  page.on("request", request => { if (request.url().startsWith(mediaUrl(""))) loaded.push(request.url()); });
  await page.goto("/");
  await openSession(page, session);
  const panel = await openPanel(page);
  await expect.poll(() => panel.locator("img").evaluateAll(els => els.every(el => el.complete && el.naturalWidth > 0))).toBe(true);
  await page.waitForTimeout(1000);
  expect(loaded).toContain(mediaUrl(photo.thumb_key));
  expect(loaded).toContain(mediaUrl(video.thumb_key));
  expect(loaded).not.toContain(mediaUrl(photo.object_key));
  expect(loaded).not.toContain(mediaUrl(video.object_key));
  await closePanel(page);

  let viewer = await openFromPanel(page, 0);
  await expectImageShown(viewer);
  expect(loaded).toContain(mediaUrl(photo.object_key));
  expect(loaded).not.toContain(mediaUrl(video.object_key));
  await viewer.getByRole("button", { name: "閉じる" }).click();
  viewer = await openFromPanel(page, 1);
  await expectVideoPlays(viewer);
  expect(loaded).toContain(mediaUrl(video.object_key));
});

test("ST-99 サムネイルの名前は推測されにくく位置情報がなく、削除すると本体もサムネイルも消える", async ({ page, createSession }, testInfo) => {
  const session = await createSession("ST-99");
  await openSession(page, session);
  await attach(page, ["over-2400-gps.jpg", "video-gps.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  expect(message.media).toHaveLength(2);
  for (const m of message.media) {
    expect(m.thumb_key).toMatch(UUID_KEY);
    expect(m.thumb_key).not.toBe(m.object_key);
    const thumb = await read("public", m.thumb_key);
    const meta = await sharp(thumb).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    expect(Math.max(meta.width, meta.height)).toBeLessThanOrEqual(480);
  }
  await reopen(page, session, testInfo);
  for (let i = 0; i < 2; i++) {
    const viewer = await openFromPanel(page, 0);
    await deleteFromViewer(page, viewer, true);
    await expect(viewer).toBeHidden();
  }
  for (const m of message.media) {
    expect(await head("public", m.object_key)).toBeNull();
    expect(await head("public", m.thumb_key)).toBeNull();
  }
  expect(await dbMessages(session.id)).toHaveLength(0);
});

test("ST-02 写真20枚を1回で送ると、20件すべてが保存され、一覧が20増える", async ({ page, createSession }) => {
  const session = await createSession("ST-02");
  await openSession(page, session);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（0件）");
  const photos = Array.from({ length: 20 }, (_, i) => `photo-${String(i + 1).padStart(2, "0")}.jpg`);
  await attach(page, photos);
  await expect(tray(page)).toHaveCount(20);
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);

  // 送信直後の画面（再読み込みなし）で、一覧が20増えている
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（20件）");
  const panel = await openPanel(page);
  await expect(panel.getByRole("button", { name: "写真を拡大" })).toHaveCount(20);
  await closePanel(page);

  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media).toHaveLength(20);
  expect(messages[0].media.every(m => m.kind === "image" && m.status === "ready")).toBe(true);
  for (const m of messages[0].media) expect(await head("public", m.object_key), m.object_key).not.toBeNull();
});

test("ST-22 slug が空の新しい作業に写真を送ると、slug を求められずに保存されてサムネイルが出る", async ({ page, createSession }) => {
  const session = await createSession("ST-22");
  const [before] = await sql`SELECT slug FROM sessions WHERE id = ${session.id}`;
  expect(before.slug).toBe("");
  await openSession(page, session);
  const dialogs = [];
  page.on("dialog", async d => { dialogs.push(d.message()); await d.dismiss(); });
  const driveCalls = [];
  page.on("request", r => { if (/\/api\/(drive|log)(\/|\?|$)/.test(new URL(r.url()).pathname)) driveCalls.push(r.url()); });

  await attach(page, ["photo-09.jpg"]);
  await sendAndWait(page);
  await expect(tray(page)).toHaveCount(0);
  const thumb = page.getByRole("button", { name: "写真を拡大" });
  await expect(thumb).toHaveCount(1);
  await expect.poll(() => thumb.locator("img").evaluate(img => img.complete && img.naturalWidth)).toBeGreaterThan(0);

  // slug の入力を求められていない: 確認の窓が出ず、slug についての知らせも出ず、slug は空のまま
  expect(dialogs).toEqual([]);
  await expect(page.getByRole("alert").filter({ hasText: /slug/i })).toHaveCount(0);
  await expect(page.getByPlaceholder("slug")).toHaveValue("");
  expect(driveCalls).toEqual([]);
  const [after] = await sql`SELECT slug FROM sessions WHERE id = ${session.id}`;
  expect(after.slug).toBe("");
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.status)).toEqual(["ready"]);
});

// AC-13「終わった数／11 が分かる表示があり、終わった数が増えていく」。
// 全部終わると進み具合の表示は消えて完了の表示に切り替わる。「11にする」と「表示を消す」は React が1回の更新にまとめるため、11／11 は描かれない（アプリの不具合ではない）。
// 判定: 「n／11」が 0 から 10 まで減らずに増えていき、そのあと表示が消えて、11個（写真10＋動画1）が DB と画面にそろう。
test("ST-23 写真10枚と動画1本を送ると、「送信中：n／11」が 0／11 から 10／11 まで増えていき、表示が消えて11個がそろう", async ({ page, createSession }, testInfo) => {
  note(testInfo, "11/11 は、完了の表示に切り替わるため、描かれない（React が更新をまとめる）。表示が増えていくことと、11枚がそろうことを確認。実機での進み方は、人が確認する");
  note(testInfo, "表示の移り変わりを画面の変化の監視（MutationObserver）で記録。見落とさないよう R2 への PUT を1件ずつ 300ms 遅らせた");
  const session = await createSession("ST-23");
  await openSession(page, session);
  await page.route(url => /r2\.cloudflarestorage\.com/.test(url.href), async route => {
    if (route.request().method() === "PUT") await new Promise(resolve => setTimeout(resolve, 300));
    return route.continue();
  });
  const photos = Array.from({ length: 10 }, (_, i) => `photo-${String(i + 1).padStart(2, "0")}.jpg`);
  await attach(page, [...photos, "video-1.mp4"]);
  await expect(tray(page)).toHaveCount(11);
  await page.evaluate(() => {
    const seen = [];
    window.__e2eProgress = seen;
    const check = () => {
      const m = document.body.innerText.match(/写真・動画を送信中：(\d+)／(\d+)/);
      const text = m ? `${m[1]}/${m[2]}` : null;
      if (text && seen[seen.length - 1] !== text) seen.push(text);
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await sendAndWait(page);
  const seen = await page.evaluate(() => window.__e2eProgress);
  note(testInfo, `記録した表示: ${seen.join("、")}`);
  const done = seen.map(s => Number(s.split("/")[0]));
  expect(seen.every(s => s.endsWith("/11"))).toBe(true);
  for (let i = 1; i < done.length; i++) expect(done[i], "終わった数が減った").toBeGreaterThan(done[i - 1]);
  for (let n = 0; n <= 10; n++) expect(done, `${n}／11 が出ていない`).toContain(n);

  // そのあと: 進み具合の表示が消え、11個が画面（再読み込みなし）と DB にそろう
  await expect(page.getByText(/写真・動画を送信中：\d+／\d+/)).toHaveCount(0);
  await expect(tray(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "写真を拡大" })).toHaveCount(10);
  await expect(page.getByRole("button", { name: "動画を再生" })).toHaveCount(1);
  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（11件）");
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.kind)).toEqual([...Array(10).fill("image"), "video"]);
  expect(messages[0].media.every(m => m.status === "ready")).toBe(true);
});
