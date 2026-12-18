// 第2段（worktable-media-publish-stage2）の ST の Playwright の設定。
// PC にインストール済みの Chrome だけを使い、毎回新しいプロファイルで起動する。
// サーバーは next build 済みの出力を next start で4つ立てる:
//   3100: 通常、3103: OpenAI の鍵が無効、3104: GitHub のトークンが無効、3105: DB に接続できない
// 登録はテスト用の登録先ブランチ（.env.local の SITE_GITHUB_BRANCH が test/ で始まること）にだけコミットする。
import { defineConfig } from "@playwright/test";
import { BAD_DB_URL, BAD_GITHUB_URL, BAD_OPENAI_URL, GOOD_URL } from "./support/env.mjs";

const httpCredentials = process.env.E2E_HTTP_USERNAME && process.env.E2E_HTTP_PASSWORD
  ? { username: process.env.E2E_HTTP_USERNAME, password: process.env.E2E_HTTP_PASSWORD }
  : undefined;

export default defineConfig({
  testDir: "./specs-stage2",
  testMatch: /.*\.spec\.mjs$/,
  globalSetup: "./support/stage2-setup.mjs",
  // 本番の DB と R2、登録先ブランチを使うので、1つずつ順に流す
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 300_000,
  expect: { timeout: 30_000 },
  outputDir: "./test-results/artifacts-stage2",
  reporter: [["list"], ["json", { outputFile: "./test-results/results-stage2.json" }], ["html", { outputFolder: "./playwright-report-stage2", open: "never" }]],
  use: {
    baseURL: GOOD_URL,
    channel: "chrome",
    headless: true,
    viewport: { width: 1280, height: 800 },
    httpCredentials,
    trace: "off",
    video: "off",
    screenshot: "only-on-failure",
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  webServer: [
    { command: "node scripts/serve.mjs 3100", url: `${GOOD_URL}/`, reuseExistingServer: false, timeout: 120_000, stdout: "ignore", stderr: "ignore" },
    { command: "node scripts/serve.mjs 3103 --wrong-openai-key", url: `${BAD_OPENAI_URL}/`, reuseExistingServer: false, timeout: 120_000, stdout: "ignore", stderr: "ignore" },
    { command: "node scripts/serve.mjs 3104 --wrong-github-token", url: `${BAD_GITHUB_URL}/`, reuseExistingServer: false, timeout: 120_000, stdout: "ignore", stderr: "ignore" },
    { command: "node scripts/serve.mjs 3105 --wrong-db-password", url: `${BAD_DB_URL}/`, reuseExistingServer: false, timeout: 120_000, stdout: "ignore", stderr: "ignore" },
  ],
});
