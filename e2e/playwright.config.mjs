// Playwright の設定。PC にインストール済みの Chrome だけを使い、毎回新しいプロファイルで起動する。
// サーバーは next build 済みの出力を next start で2つ立てる（3100: 通常、3101: R2 のシークレットアクセスキーを間違えた値）。
import { defineConfig } from "@playwright/test";
import { BAD_R2_URL, GOOD_URL } from "./support/env.mjs";

// ログイン保護がある環境で使う場合だけ、環境変数から読む（値はどこにも書かない）
const httpCredentials = process.env.E2E_HTTP_USERNAME && process.env.E2E_HTTP_PASSWORD
  ? { username: process.env.E2E_HTTP_USERNAME, password: process.env.E2E_HTTP_PASSWORD }
  : undefined;

export default defineConfig({
  testDir: "./specs",
  testMatch: /.*\.spec\.mjs$/,
  // 本番の DB と R2 を使うので、1つずつ順に流す
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  outputDir: "./test-results/artifacts",
  reporter: [["list"], ["json", { outputFile: "./test-results/results.json" }], ["html", { outputFolder: "./playwright-report", open: "never" }]],
  use: {
    baseURL: GOOD_URL,
    channel: "chrome",
    headless: true,
    viewport: { width: 1280, height: 800 },
    httpCredentials,
    // 通信の記録（署名付きURLを含む）は残さない
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  webServer: [
    { command: "node scripts/serve.mjs 3100", url: `${GOOD_URL}/`, reuseExistingServer: false, timeout: 120_000, stdout: "ignore", stderr: "ignore" },
    { command: "node scripts/serve.mjs 3101 --wrong-r2-secret", url: `${BAD_R2_URL}/`, reuseExistingServer: false, timeout: 120_000, stdout: "ignore", stderr: "ignore" },
  ],
});
