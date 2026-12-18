/** 登録でコミットするサイトのリポジトリ（環境変数にはしない） */
export const SITE_REPOSITORY = { owner: "yamamotoyakuhinsenryoten-cmd", name: "mountain-book-dyeshop" };

const API = "https://api.github.com";
const LOG_DIRS = ["work", "experience", "development"] as const;

/** GitHub とのやり取りの失敗。message には画面に出してよい言葉だけを入れる（トークンや応答の本文は入れない） */
export class SiteRepoError extends Error {
  readonly stage: string;
  readonly status?: number;
  /** ブランチを進める呼び出しで応答が分からず、コミットされたかどうか分からない */
  readonly uncertain: boolean;
  constructor(message: string, stage: string, status?: number, uncertain = false) {
    super(message);
    this.stage = stage;
    this.status = status;
    this.uncertain = uncertain;
  }
}

/** 登録先ブランチが、読んだ後に別のコミットで進んでいた（R-49） */
export class SiteRepoConflictError extends SiteRepoError {}

export type LogsSnapshot = {
  /** 読んだときの登録先ブランチの先頭のコミット */
  headSha: string;
  /** data/logs/<種別>/*.ts と data/logs/index.ts の中身 */
  files: { path: string; content: string }[];
};

export type SiteRepo = {
  branch: string;
  readLogs(): Promise<LogsSnapshot>;
  commitFiles(input: { baseSha: string; files: { path: string; content: string }[]; message: string }): Promise<string>;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * 環境変数から、サイトのリポジトリを読み書きする道具を作る。
 *
 * 1. SITE_GITHUB_TOKEN と SITE_GITHUB_BRANCH がなければ失敗にする（main を代わりに使わない）
 * 2. createSiteRepo に渡す
 *
 * @example
 * const repo = siteRepoFromEnv(); // => { branch: "main", readLogs, commitFiles }
 */
export function siteRepoFromEnv(
  env: Record<string, string | undefined> = { SITE_GITHUB_TOKEN: process.env.SITE_GITHUB_TOKEN, SITE_GITHUB_BRANCH: process.env.SITE_GITHUB_BRANCH },
): SiteRepo {
  const token = env.SITE_GITHUB_TOKEN?.trim();
  const branch = env.SITE_GITHUB_BRANCH?.trim();
  if (!token) throw new SiteRepoError("サイトのリポジトリに書き込むための設定（SITE_GITHUB_TOKEN）がありません", "config");
  if (!branch) throw new SiteRepoError("登録先ブランチの設定（SITE_GITHUB_BRANCH）がありません", "config");
  return createSiteRepo({ token, branch });
}

/**
 * GitHub の API で、サイトのリポジトリの登録先ブランチを読み書きする道具を作る。
 *
 * 1. readLogs: ブランチの先頭を読み、そのコミットの data/logs を GraphQL の1回で読む
 * 2. commitFiles: ファイルをまとめて1つのコミットにし、ブランチを進める（強制はしない）
 *
 * @example
 * const repo = createSiteRepo({ token, branch: "test/worktable-stage2" });
 * await repo.commitFiles({ baseSha, files, message }); // => "新しいコミットの SHA"
 */
export function createSiteRepo({ token, branch, fetch: fetchImpl = fetch }: { token: string; branch: string; fetch?: FetchLike }): SiteRepo {
  const { owner, name } = SITE_REPOSITORY;
  const repoPath = `/repos/${owner}/${name}`;

  async function call(stage: string, path: string, init?: { method?: string; body?: unknown }) {
    let response: Response;
    try {
      response = await fetchImpl(`${API}${path}`, {
        method: init?.method ?? "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
        },
        body: init?.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      // ブランチを進める呼び出しは、GitHub 側で済んでいるかもしれない
      throw new SiteRepoError("GitHub に接続できませんでした", stage, undefined, stage === "update_ref");
    }
    const data = await response.json().catch(() => null) as Record<string, unknown> | null;
    return { response, data };
  }

  function fail(stage: string, status: number): never {
    if (status === 401) throw new SiteRepoError("GitHub のトークンが無効です", stage, status);
    if (status === 403 || status === 429) throw new SiteRepoError("GitHub に断られました（権限か回数の上限）", stage, status);
    if (status === 404) throw new SiteRepoError("サイトのリポジトリか登録先ブランチが見つかりません", stage, status);
    throw new SiteRepoError(`GitHub がエラーを返しました（HTTP ${status}）`, stage, status);
  }

  async function headSha(): Promise<string> {
    const { response, data } = await call("read_ref", `${repoPath}/git/ref/heads/${encodeURI(branch)}`);
    const sha = (data?.object as Record<string, unknown> | undefined)?.sha;
    if (!response.ok || typeof sha !== "string") fail("read_ref", response.status);
    return sha;
  }

  async function readLogs(): Promise<LogsSnapshot> {
    const sha = await headSha();
    // 1つの問い合わせで、3つの種別のフォルダと index.ts を、同じコミットから読む
    const trees = LOG_DIRS.map(dir => `${dir}: object(expression: "${sha}:data/logs/${dir}") { ... on Tree { entries { name object { ... on Blob { text } } } } }`).join("\n");
    const query = `query { repository(owner: "${owner}", name: "${name}") {\n${trees}\nindex: object(expression: "${sha}:data/logs/index.ts") { ... on Blob { text } }\n} }`;
    const { response, data } = await call("read_logs", "/graphql", { method: "POST", body: { query } });
    const repository = (data?.data as Record<string, unknown> | undefined)?.repository as Record<string, { entries?: { name: string; object: { text?: string | null } | null }[]; text?: string | null } | null> | undefined;
    if (!response.ok || !repository || data?.errors) fail("read_logs", response.ok ? 502 : response.status);
    const files: LogsSnapshot["files"] = [];
    for (const dir of LOG_DIRS) {
      for (const entry of repository[dir]?.entries ?? []) {
        if (typeof entry.object?.text === "string") files.push({ path: `data/logs/${dir}/${entry.name}`, content: entry.object.text });
      }
    }
    if (typeof repository.index?.text !== "string") throw new SiteRepoError("登録先ブランチに data/logs/index.ts がありません", "read_logs");
    files.push({ path: "data/logs/index.ts", content: repository.index.text });
    return { headSha: sha, files };
  }

  async function commitFiles({ baseSha, files, message }: { baseSha: string; files: { path: string; content: string }[]; message: string }): Promise<string> {
    const base = await call("read_commit", `${repoPath}/git/commits/${baseSha}`);
    const baseTree = (base.data?.tree as Record<string, unknown> | undefined)?.sha;
    if (!base.response.ok || typeof baseTree !== "string") fail("read_commit", base.response.status);

    const tree = await call("create_tree", `${repoPath}/git/trees`, {
      method: "POST",
      body: { base_tree: baseTree, tree: files.map(file => ({ path: file.path, mode: "100644", type: "blob", content: file.content })) },
    });
    if (!tree.response.ok || typeof tree.data?.sha !== "string") fail("create_tree", tree.response.status);

    const commit = await call("create_commit", `${repoPath}/git/commits`, {
      method: "POST",
      body: { message, tree: tree.data.sha, parents: [baseSha] },
    });
    if (!commit.response.ok || typeof commit.data?.sha !== "string") fail("create_commit", commit.response.status);

    // force: false なので、読んだ後にブランチが進んでいたら GitHub が 422 で断る
    const ref = await call("update_ref", `${repoPath}/git/refs/heads/${encodeURI(branch)}`, {
      method: "PATCH",
      body: { sha: commit.data.sha, force: false },
    });
    if (ref.response.status === 422) throw new SiteRepoConflictError("登録先ブランチが途中で進みました", "update_ref", 422);
    // 5xx は、GitHub 側でブランチが進んだかどうか分からない
    if (ref.response.status >= 500) throw new SiteRepoError(`GitHub がエラーを返しました（HTTP ${ref.response.status}）`, "update_ref", ref.response.status, true);
    if (!ref.response.ok) fail("update_ref", ref.response.status);
    return commit.data.sha as string;
  }

  return { branch, readLogs, commitFiles };
}
