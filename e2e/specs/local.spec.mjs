// ローカル版（next start）で確かめるケース: 大きいファイルの保存、PC 自身からだけ開けること
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, readFileSync, statSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { test, expect, file, openSession, attach, tray, sendButton, dbMessages, mediaCountButton, markPartial, note } from "../support/fixtures.mjs";
import { openPanel, expectVideoPlays } from "../support/media-helpers.mjs";
import { head } from "../support/r2.mjs";
import { LOCAL_START_PORT, ROOT_DIR, STATE_DIR } from "../support/env.mjs";

const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

test("ST-80 ローカル版で 4.5MB を超える写真と 200MB ちょうどの動画を送ると、両方 R2 に保存され、動画を再生できる", async ({ page, createSession }, testInfo) => {
  test.setTimeout(900_000);
  note(testInfo, "ローカル版は next start（127.0.0.1:3100）。写真は large-1.jpg、動画は ST-09 用に生成した 209,715,200 バイトの MP4");
  const photoSize = statSync(file("large-1.jpg")).size;
  expect(photoSize).toBeGreaterThan(4.5 * 1024 * 1024);
  expect(statSync(file("video-200mb.mp4")).size).toBe(MAX_VIDEO_BYTES);

  const session = await createSession("ST-80");
  await openSession(page, session);
  await attach(page, ["large-1.jpg", "video-200mb.mp4"]);
  await expect(tray(page)).toHaveCount(2);
  const started = Date.now();
  await sendButton(page).click();
  await expect(sendButton(page)).toHaveText("送信", { timeout: 840_000 });
  await expect(tray(page)).toHaveCount(0);
  note(testInfo, `写真 ${photoSize.toLocaleString("en-US")} バイト。送信にかかった時間: 約${Math.round((Date.now() - started) / 1000)}秒`);

  const messages = await dbMessages(session.id);
  expect(messages).toHaveLength(1);
  const [photo, video] = messages[0].media;
  expect([photo.kind, photo.status, video.kind, video.status]).toEqual(["image", "ready", "video", "ready"]);
  expect(await head("public", photo.object_key)).not.toBeNull();
  const savedVideo = await head("public", video.object_key);
  expect(savedVideo?.size).toBe(MAX_VIDEO_BYTES);

  await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（2件）");
  const panel = await openPanel(page);
  await panel.getByRole("button", { name: "動画を再生" }).click();
  const viewer = page.getByRole("dialog", { name: "動画", exact: true });
  await expect(viewer).toBeVisible();
  await expectVideoPlays(viewer);
});

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === "IPv4" && !i.internal).map(i => i.address);
}

function canConnect(host, port) {
  return new Promise(resolve => {
    const socket = net.connect({ host, port, timeout: 3000 });
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
  });
}

function stopTree(child) {
  if (!child?.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

test("ST-102 package.json の start（next start）で立てたローカル版は、127.0.0.1 では開け、LAN の IP アドレスでは開けない", async ({ page }, testInfo) => {
  const startScript = JSON.parse(readFileSync(path.join(ROOT_DIR, "package.json"), "utf8")).scripts.start;
  note(testInfo, `npm run start（${startScript}）をポート${LOCAL_START_PORT}で起動して確認。npm run dev は使っていない`);
  expect(startScript).toMatch(/^next start\b.*-H 127\.0\.0\.1/);

  const log = createWriteStream(path.join(STATE_DIR, `server-${LOCAL_START_PORT}.log`), { flags: "w" });
  const child = spawn("npm", ["run", "start", "--", "-p", String(LOCAL_START_PORT)], {
    cwd: ROOT_DIR, shell: true, env: { ...process.env, NODE_ENV: "production", NO_COLOR: "1", FORCE_COLOR: "0" }, stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  try {
    await expect.poll(() => canConnect("127.0.0.1", LOCAL_START_PORT), { timeout: 60_000 }).toBe(true);
    const response = await page.goto(`http://127.0.0.1:${LOCAL_START_PORT}/`);
    expect(response?.status()).toBe(200);
    await expect(page.getByPlaceholder("ここに雑に書く……")).toBeVisible();

    const lan = lanAddresses();
    if (lan.length === 0) {
      markPartial(testInfo, "127.0.0.1 で開けることは確認し合格。LAN の IP アドレスがない（ネットワークにつながっていない）ため、開けないことは確かめていない");
      return;
    }
    note(testInfo, `LAN の IP アドレス ${lan.length} 個（値は記録しない）で開けないことを確認`);
    for (const address of lan) {
      expect(await canConnect(address, LOCAL_START_PORT), "LAN の IP アドレスでつながった").toBe(false);
      const error = await page.goto(`http://${address}:${LOCAL_START_PORT}/`, { timeout: 15_000 }).then(() => null, e => e.message);
      expect(error, "LAN の IP アドレスで開けた").toMatch(/ERR_CONNECTION_REFUSED|ERR_ADDRESS_UNREACHABLE|ERR_CONNECTION_TIMED_OUT|Timeout/);
    }
  } finally {
    stopTree(child);
  }
});
