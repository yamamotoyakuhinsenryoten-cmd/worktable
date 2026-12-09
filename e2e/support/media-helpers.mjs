// 写真・動画の一覧、拡大・再生の画面、保存先のファイルを調べる部品
import { expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegPath from "ffmpeg-static";
import { sql } from "./db.mjs";
import { mediaCountButton } from "./fixtures.mjs";

export async function openPanel(page) {
  const panel = page.getByRole("dialog", { name: /写真・動画（\d+）/ });
  if (await panel.isVisible()) return panel;
  await mediaCountButton(page).click();
  await expect(panel).toBeVisible();
  return panel;
}

export async function closePanel(page) {
  await page.getByRole("dialog", { name: /写真・動画（\d+）/ }).getByRole("button", { name: "閉じる" }).click();
}

/** 一覧の n 番目を開き、拡大・再生の画面を返す */
export async function openFromPanel(page, index) {
  const panel = await openPanel(page);
  await panel.getByRole("button", { name: /写真を拡大|動画を再生/ }).nth(index).click();
  const viewer = page.getByRole("dialog", { name: /^(写真|動画)$/ });
  await expect(viewer).toBeVisible();
  return viewer;
}

/** 拡大した写真が表示されたか */
export async function expectImageShown(viewer) {
  const img = viewer.locator("img");
  await expect.poll(() => img.evaluate(el => el.complete && el.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(0);
}

/** 動画が読み込まれて再生が進むか */
export async function expectVideoPlays(viewer) {
  const video = viewer.locator("video");
  await expect.poll(() => video.evaluate(el => (el.error ? -1 : el.readyState)), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  expect(await video.evaluate(el => el.videoWidth)).toBeGreaterThan(0);
  await expect.poll(() => video.evaluate(el => el.currentTime), { timeout: 15_000 }).toBeGreaterThan(0);
}

/** 削除ボタンを押し、確認で accept（true）か dismiss（false）。確認の文言を返す */
export async function deleteFromViewer(page, viewer, accept) {
  let message = null;
  // confirm はクリックの完了を止めるので、出たらすぐに答える
  page.once("dialog", async d => { message = d.message(); if (accept) await d.accept(); else await d.dismiss(); });
  await viewer.getByRole("button", { name: "削除" }).click();
  await expect.poll(() => message).toContain("削除しますか");
  return message;
}

/** アップロードの開始の応答から、仮置きのキーを集める（DB を ID と clientMediaId の完全一致で引く） */
export function collectStagingKeys(page) {
  const jobs = [];
  page.on("response", response => {
    const request = response.request();
    if (request.method() !== "POST" || new URL(response.url()).pathname !== "/api/media/uploads") return;
    jobs.push((async () => {
      const body = request.postDataJSON();
      const data = await response.json().catch(() => null);
      if (!data?.id) return null;
      const rows = await sql`SELECT staging_key FROM message_media WHERE id = ${data.id} AND client_media_id = ${body.clientMediaId}`;
      return rows[0]?.staging_key ?? null;
    })());
  });
  return async () => (await Promise.all(jobs)).filter(Boolean);
}

/** ffmpeg で、入れ物の種類と映像・音声の形式を読む */
export function probe(buffer) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "e2e-probe-"));
  const file = path.join(dir, "input.mp4");
  writeFileSync(file, buffer);
  const result = spawnSync(ffmpegPath, ["-hide_banner", "-i", file], { encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  const text = result.stderr;
  const brand = buffer.subarray(8, 12).toString("latin1");
  const video = text.match(/Stream #\d+:\d+[^:]*: Video: (\w+)[^,]*,[^,]*?,? ?[^\n]*?(\d{2,5}x\d{2,5})/);
  const audio = text.match(/Stream #\d+:\d+[^:]*: Audio: (\w+)/);
  const container = text.match(/Input #0, ([^,]+(?:,[^,]+)*?), from/)?.[1] ?? "";
  return { brand, container, videoCodec: video?.[1] ?? null, resolution: video?.[2] ?? null, audioCodec: audio?.[1] ?? null };
}
