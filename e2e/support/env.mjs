// テストが使う設定を、ルートの .env.local から読む（process.env は書き換えない。値は出力しない）
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const E2E_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ROOT_DIR = path.resolve(E2E_DIR, "..");
export const STATE_DIR = path.join(E2E_DIR, ".state");
export const GENERATED_DIR = path.join(E2E_DIR, ".generated");

export const TITLE_PREFIX = "[E2E-PW]";
export const GOOD_PORT = 3100;
export const BAD_R2_PORT = 3101;
export const GOOD_URL = `http://127.0.0.1:${GOOD_PORT}`;
export const BAD_R2_URL = `http://127.0.0.1:${BAD_R2_PORT}`;
// ST-102 で package.json の start スクリプト（next start -H 127.0.0.1）を、そのまま立てるポート
export const LOCAL_START_PORT = 3102;
// 2つ目のサーバーで使う、わざと間違えた R2 のシークレットアクセスキー（本物ではない）
export const WRONG_R2_SECRET = "E2E-WRONG-SECRET-0000000000000000000000000000000000";

let cached = null;
export function env() {
  if (cached) return cached;
  const values = {};
  for (const name of [".env", ".env.local"]) {
    const file = path.join(ROOT_DIR, name);
    if (existsSync(file)) Object.assign(values, dotenv.parse(readFileSync(file)));
  }
  // 環境変数で渡されたものを優先する
  for (const key of Object.keys(values)) if (process.env[key]) values[key] = process.env[key];
  for (const key of ["DATABASE_URL", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME", "R2_STAGING_BUCKET_NAME", "NEXT_PUBLIC_MEDIA_BASE_URL"]) {
    if (!values[key]) throw new Error(`${key} が設定されていません（ルートの .env.local）`);
  }
  cached = values;
  return values;
}

export function mediaUrl(key) {
  return `${env().NEXT_PUBLIC_MEDIA_BASE_URL.replace(/\/+$/, "")}/${key}`;
}

/** 公開版の URL（ST-69 だけが使う。なければ null） */
export function publicUrl() {
  const value = process.env.E2E_PUBLIC_URL || env().E2E_PUBLIC_URL;
  return value ? value.replace(/\/+$/, "") : null;
}
