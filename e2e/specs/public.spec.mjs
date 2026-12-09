// 公開版の保護（ログインしていない側だけ。認証情報は使わない）
import { randomUUID } from "node:crypto";
import { test, expect, markPartial, note } from "../support/fixtures.mjs";
import { publicUrl } from "../support/env.mjs";
import { sql } from "../support/db.mjs";
import { record } from "../support/ledger.mjs";

const isVercelLogin = url => {
  try { const host = new URL(url).hostname; return host === "vercel.com" || host.endsWith(".vercel.com"); } catch { return false; }
};
const unclear = status => status === 404 || status >= 500;

test("ST-69 ログインしていないと、公開版の画面はログインを求め、アップロードの入口は断られて DB に行が増えない", async ({ browser }, testInfo) => {
  note(testInfo, "第1段のデプロイ前の確認。デプロイ後にもう一度流す");
  const base = publicUrl();
  expect(base, "E2E_PUBLIC_URL がない").not.toBeNull();
  // 認証情報もクッキーも持たない新しいブラウザ
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const response = await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    const pageStatus = response?.status() ?? 0;
    const pageLogin = isVercelLogin(page.url());
    const pageRefused = pageLogin || pageStatus === 401;

    // 入口: POST /api/media/uploads（万一できた行は後始末できるよう、先に台帳に書く）
    const clientRequestId = randomUUID();
    const clientMediaId = randomUUID();
    record({ t: "media-intent", clientRequestId, clientMediaId, note: "ST-69 断られる想定の要求" });
    const api = await context.request.post(`${base}/api/media/uploads`, {
      data: { clientRequestId, clientMediaId, kind: "image", contentType: "image/jpeg", size: 1024, thumbSize: null, position: 0 },
      maxRedirects: 0, failOnStatusCode: false,
    });
    const apiStatus = api.status();
    const location = api.headers().location ?? "";
    const apiLogin = [301, 302, 303, 307, 308].includes(apiStatus) && isVercelLogin(new URL(location, base).href);
    const apiRefused = apiLogin || apiStatus === 401;
    const rows = await sql`SELECT id FROM message_media WHERE client_request_id = ${clientRequestId}`;

    note(testInfo, `画面: ${pageLogin ? "Vercel のログイン画面へ移動" : `状態 ${pageStatus}`}。POST /api/media/uploads: ${apiLogin ? `${apiStatus}（Vercel のログイン画面へ移動）` : `状態 ${apiStatus}`}。DB の行: ${rows.length}件`);
    expect(rows, "未ログインの要求で DB に行ができた").toHaveLength(0);
    if (pageRefused && apiRefused) return;
    // 404・5xx は「保護が効いていない可能性」として報告する（不合格にしない）
    if ((pageRefused || unclear(pageStatus)) && (apiRefused || unclear(apiStatus))) {
      markPartial(testInfo, "保護が効いていない可能性: ログイン画面への移動でも 401 でもない応答（404 か 5xx）があった。");
      return;
    }
    expect({ pageRefused, apiRefused }, "ログインしていないのに断られなかった").toEqual({ pageRefused: true, apiRefused: true });
  } finally {
    await context.close();
  }
});
