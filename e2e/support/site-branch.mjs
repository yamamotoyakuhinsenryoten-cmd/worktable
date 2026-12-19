// 第2段の画面テストで、サイトのリポジトリ（mountain-book-dyeshop）の登録先ブランチを読み書きする部品。
// 書き込みは、登録先ブランチがテスト用（test/ で始まる）のときだけ行い、main には決して書かない。
// トークンの値は出力しない。
import { env } from "./env.mjs";

const OWNER = "yamamotoyakuhinsenryoten-cmd";
const NAME = "mountain-book-dyeshop";
const API = "https://api.github.com";
const REPO = `${API}/repos/${OWNER}/${NAME}`;

/** 登録先ブランチ（.env.local の SITE_GITHUB_BRANCH）。テスト用でなければ止める */
export function testBranch() {
  const branch = env().SITE_GITHUB_BRANCH?.trim();
  if (!branch || !branch.startsWith("test/") || branch === "main") {
    throw new Error("登録先ブランチがテスト用（test/…）ではないため止めます");
  }
  return branch;
}

function headers() {
  const token = env().SITE_GITHUB_TOKEN;
  if (!token) throw new Error("SITE_GITHUB_TOKEN が設定されていません（ルートの .env.local）");
  return { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
}

async function gh(path, { method = "GET", body } = {}) {
  const response = await fetch(path.startsWith("http") ? path : `${REPO}${path}`, {
    method,
    headers: { ...headers(), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, data };
}

/** ブランチの先頭のコミット */
export async function headOf(branch) {
  const { ok, status, data } = await gh(`/git/ref/heads/${encodeURI(branch)}`);
  if (!ok) throw new Error(`ブランチ ${branch} を読めませんでした（HTTP ${status}）`);
  return data.object.sha;
}

export const testHead = () => headOf(testBranch());
export const mainHead = () => headOf("main");

/** 登録先ブランチのファイルの中身（なければ null） */
export async function readFile(path, ref = testBranch()) {
  const { ok, status, data } = await gh(`/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`);
  if (status === 404) return null;
  if (!ok) throw new Error(`${path} を読めませんでした（HTTP ${status}）`);
  return Buffer.from(data.content, "base64").toString("utf8");
}

/** 登録先ブランチの data/logs/<種別> のファイル名 */
export async function listLogFiles(logType, ref = testBranch()) {
  const { ok, status, data } = await gh(`/contents/data/logs/${logType}?ref=${encodeURIComponent(ref)}`);
  if (!ok) throw new Error(`data/logs/${logType} を読めませんでした（HTTP ${status}）`);
  return data.filter(item => item.type === "file").map(item => item.name);
}

/** base から登録先ブランチの先頭までのコミット（古い順） */
export async function commitsSince(baseSha) {
  const { ok, status, data } = await gh(`/compare/${baseSha}...${encodeURIComponent(testBranch())}`);
  if (!ok) throw new Error(`コミットの比較ができませんでした（HTTP ${status}）`);
  return data.commits.map(commit => ({ sha: commit.sha, message: commit.commit.message, parents: commit.parents.map(p => p.sha) }));
}

/** 1つのコミットで変わったファイル */
export async function commitFilesChanged(sha) {
  const { ok, status, data } = await gh(`/commits/${sha}`);
  if (!ok) throw new Error(`コミットを読めませんでした（HTTP ${status}）`);
  return { files: data.files.map(file => ({ filename: file.filename, status: file.status })), parents: data.parents.map(p => p.sha), message: data.commit.message };
}

/**
 * テストの準備や「GitHub の画面での手直し」の代わりに、登録先ブランチ（テスト用）にファイルをコミットする。
 * main には書かない（testBranch() がテスト用でなければ止める）。
 */
export async function commitToTestBranch(files, message) {
  const branch = testBranch();
  const base = await headOf(branch);
  const baseCommit = await gh(`/git/commits/${base}`);
  if (!baseCommit.ok) throw new Error("コミットを読めませんでした");
  const tree = await gh("/git/trees", {
    method: "POST",
    body: { base_tree: baseCommit.data.tree.sha, tree: files.map(file => ({ path: file.path, mode: "100644", type: "blob", content: file.content })) },
  });
  if (!tree.ok) throw new Error(`ツリーを作れませんでした（HTTP ${tree.status}）`);
  const commit = await gh("/git/commits", { method: "POST", body: { message: `[E2E-PW] ${message}`, tree: tree.data.sha, parents: [base] } });
  if (!commit.ok) throw new Error(`コミットを作れませんでした（HTTP ${commit.status}）`);
  const ref = await gh(`/git/refs/heads/${encodeURI(branch)}`, { method: "PATCH", body: { sha: commit.data.sha, force: false } });
  if (!ref.ok) throw new Error(`ブランチを進められませんでした（HTTP ${ref.status}）`);
  return commit.data.sha;
}

/**
 * トークンでサイトのリポジトリの中身を書けるかを確かめる。
 * どのブランチにもつながらない小さなツリー（git のオブジェクト）を1つ作るだけで、ブランチは動かさない。
 */
export async function canWriteContents() {
  const base = await headOf(testBranch());
  const commit = await gh(`/git/commits/${base}`);
  if (!commit.ok) return { ok: false, reason: `コミットを読めない（HTTP ${commit.status}）` };
  const tree = await gh("/git/trees", { method: "POST", body: { base_tree: commit.data.tree.sha, tree: [{ path: "e2e-write-probe.txt", mode: "100644", type: "blob", content: "probe" }] } });
  if (tree.ok) return { ok: true };
  return { ok: false, reason: `HTTP ${tree.status}: ${tree.data?.message ?? ""}` };
}

/** slug から export 名（ハイフンを取る） */
export const exportNameOf = slug => slug.replace(/-/g, "");

/**
 * 第2段より前に登録した記事（Worktable の登録履歴がない記事）の代わりに、テスト用の記事ファイルを作る。
 * カテゴリは「テスト」（系統の候補に出ない）。media には既存の test-001 の画像のパスを使う。
 */
export function legacyArticle(slug, { title = "[E2E-PW] 第2段より前の記事（テスト用）", media = true } = {}) {
  const mediaItems = media
    ? `[
    { type: "image", src: "/logs/test-001/img/IMG_1847.HEIC のコピー.jpg", caption: "" },
  ]`
    : "[]";
  return `import type { Log } from "../types";

export const ${exportNameOf(slug)} = {
  slug: "${slug}",
  type: "work",
  createdAt: "2026-01-01",

  title: "${title}",
  category: "テスト",

  details: [],
  insights: [],

  media: ${mediaItems},

  related: [],
} satisfies Log;
`;
}

/** 系統の候補に出る（カテゴリが「テスト」でない）テスト用の記事ファイル */
export function seriesArticle(slug, category) {
  return `import type { Log } from "../types";

export const ${exportNameOf(slug)} = {
  slug: "${slug}",
  type: "work",
  createdAt: "2026-01-01",

  title: "[E2E-PW] 系統の候補のテスト用の記事",
  category: "${category}",

  details: [],
  insights: [],

  media: [],

  related: [],
} satisfies Log;
`;
}

/** 記事ファイルの media の配列（JSON の書き方のとき）を読む */
export function mediaOf(content) {
  const match = /export const \w+ = ([\s\S]*) satisfies \w+;\s*$/.exec(content);
  if (!match) return null;
  try { return JSON.parse(match[1]).media; } catch { return null; }
}

export function articleJson(content) {
  const match = /export const \w+ = ([\s\S]*) satisfies \w+;\s*$/.exec(content);
  return match ? JSON.parse(match[1]) : null;
}
