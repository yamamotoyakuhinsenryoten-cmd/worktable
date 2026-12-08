// 保存した写真・動画の形式、位置情報、保存先に残るもの
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { test, expect, file, reopen, openSession, attach, tray, sendAndWait, dbMessages, dbMediaByRequest, collectRequestIds, markPartial, note } from "../support/fixtures.mjs";
import { openFromPanel, expectVideoPlays, collectStagingKeys, probe } from "../support/media-helpers.mjs";
import { mediaUrl } from "../support/env.mjs";
import { head, read } from "../support/r2.mjs";

const hasGpsIfd = exif => Boolean(exif) && (exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88])));

test("ST-18 写真は JPEG になり、2400px超は長辺2400px、ちょうどと未満は同じ寸法、位置情報なし、元のファイルは残らない", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "Playwright で JPEG（長辺3600px・架空のGPSつき）、2400pxちょうどの JPEG、1200px の PNG を確認し合格。HEIC・HEIF は実機で確認（自動化の対象外）。品質85は単体テスト tests/image-convert.test.mjs");
  const session = await createSession("ST-18");
  await openSession(page, session);
  const stagingKeys = collectStagingKeys(page);
  expect(hasGpsIfd((await sharp(file("over-2400-gps.jpg")).metadata()).exif)).toBe(true);

  await attach(page, ["over-2400-gps.jpg", "exact-2400.jpg", "under-2400.png"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  expect(message.media).toHaveLength(3);
  const expected = [[2400, 1800], [2400, 1600], [1200, 800]];
  for (const [i, m] of message.media.entries()) {
    expect(m.object_key).toMatch(/\.jpg$/);
    expect(m.content_type).toBe("image/jpeg");
    expect(m.staging_key).toBeNull();
    const meta = await sharp(await read("public", m.object_key)).metadata();
    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual(expected[i]);
    expect(hasGpsIfd(meta.exif)).toBe(false);
    expect(meta.exif).toBeUndefined();
  }
  // 元のファイル（仮置き）は消えている
  const keys = await stagingKeys();
  expect(keys).toHaveLength(3);
  for (const key of keys) expect(await head("staging", key)).toBeNull();
});

test("ST-19 位置情報つきの動画を送ると、保存ファイルに位置情報がなく再生できる", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "Playwright で ffmpeg で作った H.264 の MP4（架空の位置情報つき）を確認し合格。iPhone 16 の動画は実機で確認（自動化の対象外）");
  const session = await createSession("ST-19");
  await openSession(page, session);
  const original = readFileSync(file("video-gps.mp4"));
  expect(original.includes(Buffer.from("ISO6709", "latin1"))).toBe(true);

  await attach(page, ["video-gps.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const saved = await read("public", message.media[0].object_key);
  expect(saved.length).toBe(original.length);
  for (const marker of ["ISO6709", "+12.3456", "location", "©xyz"]) expect(saved.includes(Buffer.from(marker, "latin1"))).toBe(false);
  const { hasNoLocation } = await import("../../lib/mp4-location.ts");
  expect(await hasNoLocation(async (s, e) => new Uint8Array(saved.subarray(s, e)), saved.length)).toBe(true);

  await reopen(page, session, testInfo);
  const viewer = await openFromPanel(page, 0);
  await expectVideoPlays(viewer);
});

test("ST-74 保存した動画は、形式・コーデック・解像度が元と同じ", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "Playwright で ffmpeg で作った H.264/AAC の MP4（320x240）を確認し合格。iPhone 16 の動画は実機で確認（自動化の対象外）");
  const session = await createSession("ST-74");
  await openSession(page, session);
  await attach(page, ["video-gps.mp4"]);
  await sendAndWait(page);
  const [message] = await dbMessages(session.id);
  const before = probe(readFileSync(file("video-gps.mp4")));
  const after = probe(await read("public", message.media[0].object_key));
  expect(before.videoCodec).toBe("h264");
  expect(after).toEqual(before);
  note(testInfo, `形式 ${after.brand}/${after.container}、映像 ${after.videoCodec} ${after.resolution}、音声 ${after.audioCodec}`);
});

test("ST-20 位置情報を消せない動画は保存されず失敗と再送が出て、一緒に送った写真は保存される", async ({ page, createSession }, testInfo) => {
  note(testInfo, "失敗のさせ方: meta の箱の外（mdat の中）に位置情報の目印がある MP4 を生成して送る（実装報告4章の方法）");
  const session = await createSession("ST-20");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);
  await attach(page, ["photo-12.jpg", "video-marker-in-mdat.mp4"]);
  await sendAndWait(page);

  await expect(page.getByRole("alert").filter({ hasText: /video-marker-in-mdat\.mp4: .*位置情報.*保存しませんでした/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "失敗した分を同じ投稿に再送" })).toBeVisible();
  await expect(tray(page)).toHaveCount(1);
  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  expect(messages[0].media.map(m => m.kind)).toEqual(["image"]);
  // 動画は保存先にも一覧にもない（アップロードを始めていない）
  const rows = (await Promise.all([...requestIds].map(dbMediaByRequest))).flat();
  expect(rows.filter(r => r.kind === "video")).toHaveLength(0);
});

test("ST-90 変換の失敗・位置情報削除の失敗・送信の中断の後に、処理前のファイルが公開URLで読めない", async ({ page, createSession }, testInfo) => {
  markPartial(testInfo, "Playwright で、変換の失敗（画像でない中身）、動画の位置情報削除の失敗、仮置き後の再読み込みによる中断の後に、保存先・公開URLに処理前のファイルがないことを確認し合格。1時間後の片づけ（cron）で一覧に出ない行とファイルが消えることは、手で確認する");
  const session = await createSession("ST-90");
  await openSession(page, session);
  const requestIds = collectRequestIds(page);
  const stagingKeys = collectStagingKeys(page);

  // 1. 変換の失敗
  await attach(page, ["photo-13.jpg", "corrupt.jpg"]);
  await sendAndWait(page);
  await expect(page.getByRole("alert").filter({ hasText: "corrupt.jpg: 写真を変換できませんでした" })).toBeVisible();
  // 2. 動画の位置情報削除の失敗
  await page.getByRole("button", { name: "corrupt.jpgを外す" }).click();
  await attach(page, ["photo-14.jpg", "video-marker-in-mdat.mp4"]);
  await sendAndWait(page);
  await expect(page.getByRole("alert").filter({ hasText: /video-marker-in-mdat\.mp4: / })).toBeVisible();
  await page.getByRole("button", { name: "video-marker-in-mdat.mp4を外す" }).click();

  // 3. 仮置きへのアップロードが終わった後、仕上げの前に再読み込みで中断する
  await page.route(/\/api\/media\/uploads\/\d+\/complete$/, () => { /* 応答しないまま止める */ });
  const putDone = page.waitForResponse(r => r.request().method() === "PUT" && /r2\.cloudflarestorage\.com/.test(r.url()));
  await attach(page, ["large-1.jpg"]);
  await page.getByRole("button", { name: /^送信$/ }).click();
  expect((await putDone).status()).toBe(200);
  await page.reload();

  const rows = (await Promise.all([...requestIds].map(dbMediaByRequest))).flat();
  const failed = rows.filter(r => r.status === "pending");
  expect(failed.length).toBe(2); // 変換に失敗した写真と、中断した写真
  for (const r of failed) {
    expect(await head("public", r.object_key)).toBeNull();
    const response = await fetch(mediaUrl(r.object_key));
    expect(response.status).toBe(404);
  }
  expect(rows.filter(r => r.kind === "video")).toHaveLength(0);
  // 変換に失敗した写真の仮置きは消えている（中断した分の仮置きは公開しないバケットに残り、後で消える）
  const firstSend = await dbMediaByRequest([...requestIds][0]);
  const convertFailed = firstSend.find(r => r.status === "pending");
  expect(convertFailed?.staging_key).toBeTruthy();
  expect((await stagingKeys())).toContain(convertFailed.staging_key);
  expect(await head("staging", convertFailed.staging_key)).toBeNull();
});
