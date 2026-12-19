// @ts-expect-error Node's native TypeScript execution requires explicit source extensions.
import { addToIndex, articlePath, buildArticleFile, checkRegistration, INDEX_PATH, mediaSrc, sameFile } from "./log-article.ts";
import type { ArticleMedia, RegistrationConfirmation } from "./log-article";
import type { LogDraft, LogType } from "./log-schema";
// @ts-expect-error Node's native TypeScript execution requires explicit source extensions.
import { SiteRepoConflictError, SiteRepoError } from "./site-repo.ts";
import type { LogsSnapshot, SiteRepo } from "./site-repo";

/** 登録履歴（log_registrations）の1行 */
export type Registration = {
  sessionId: number;
  logType: LogType;
  slug: string;
  status: "pending" | "done";
  pendingFile: string | null;
  pendingMediaIds: number[] | null;
  fileContent: string | null;
  mediaIds: number[];
  hasRegisteredMedia: boolean;
};

/** 記事に載せる画像・動画（選んだ順） */
export type SelectedMedia = { id: number; kind: "image" | "video"; objectKey: string };

export type RegistrationStore = {
  getRegistration(sessionId: number): Promise<Registration | null>;
  findSessionBySlug(slug: string): Promise<number | null>;
  /** 登録履歴を途中にし、書く予定の記事ファイルと画像・動画を保存する。slug が別のセッションのものなら SlugTakenError */
  beginPending(input: { sessionId: number; logType: LogType; slug: string; pendingFile: string; pendingMediaIds: number[] }): Promise<void>;
  /** 途中にする前の状態に戻す（前がなければ行を消す） */
  restore(sessionId: number, previous: Registration | null): Promise<void>;
  /** 仕上がった登録を残す */
  finish(input: { sessionId: number; fileContent: string; mediaIds: number[]; commitSha: string | null }): Promise<void>;
};

export class SlugTakenError extends Error {}

/** 登録の失敗。message は画面に出してよい言葉、stage はサーバーのログに残す段階 */
export class RegistrationError extends Error {
  readonly status: number;
  readonly stage: string;
  readonly code: string;
  /** サーバーのログに残す理由：GitHub の HTTP 状態と、DB のエラーの番号（SQLSTATE） */
  readonly githubStatus?: number;
  readonly dbCode?: string;
  constructor(message: string, status: number, stage: string, code = "failed", detail: { githubStatus?: number; dbCode?: string } = {}) {
    super(message);
    this.status = status;
    this.stage = stage;
    this.code = code;
    this.githubStatus = detail.githubStatus;
    this.dbCode = detail.dbCode;
  }
}

/**
 * DB のエラーから、ログに残してよい理由の番号（SQLSTATE）だけを取り出す。
 *
 * 1. エラーに5文字の英数字の code があれば、それを返す
 * 2. なければ undefined（メッセージや値は返さない）
 *
 * @example
 * dbErrorCode({ code: "42501" }); // => "42501"
 */
export function dbErrorCode(error: unknown): string | undefined {
  const code = error && typeof error === "object" && "code" in error ? (error as { code: unknown }).code : undefined;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
}

export type RegisterInput = {
  sessionId: number;
  draft: LogDraft;
  selected: SelectedMedia[];
  confirmed: RegistrationConfirmation[];
};

export type RegisterResult =
  | { status: "needs_confirmation"; confirmations: RegistrationConfirmation[] }
  | { status: "done"; file: string; commitSha: string | null; committed: boolean };

const SLUG_TAKEN = "この slug は別のセッションが登録しています。別の slug を選んでください";

/**
 * 下書きを、登録先ブランチに1つのコミットで登録する（R-42、R-43、R-48、R-49）。
 *
 * 1. 登録後の slug・ログ種別の変更と、別のセッションの slug を断る
 * 2. 登録先ブランチを読み、途中で止まった登録なら、コミットせずに登録履歴を仕上げる。今回の下書きが仕上げた中身と違えば、続けて登録する
 * 3. 確認が要るのに、まだ確認されていなければ、確認の種類を返す（コミットしない）
 * 4. 登録履歴を途中にしてから、記事ファイルと index.ts をコミットする。ブランチが進んでいたら、確かめ直して1回だけやり直す
 * 5. コミットの前に失敗したら登録履歴を戻す。コミットされたか分からないときは途中のまま残す。コミットの後は登録履歴を仕上げる（失敗しても取り消さない）
 *
 * @example
 * await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store }); // => { status: "done", file: "data/logs/work/aroha-003.ts", commitSha: "…", committed: true }
 */
export async function registerLog(input: RegisterInput, deps: { repo: SiteRepo; store: RegistrationStore }): Promise<RegisterResult> {
  const { sessionId, draft, selected, confirmed } = input;
  const { repo, store } = deps;
  const slug = draft.slug;
  const path = articlePath(draft.type, slug);
  const media: ArticleMedia[] = selected.map(item => ({ type: item.kind, src: mediaSrc(item.objectKey) }));
  const mediaIds = selected.map(item => item.id);

  let previous = await step("read_registration", () => store.getRegistration(sessionId));
  if (previous && (previous.slug !== slug || previous.logType !== draft.type)) {
    throw new RegistrationError("登録を始めた後は、slug とログ種別を変えられません", 409, "check", "locked");
  }
  const owner = await step("read_registration", () => store.findSessionBySlug(slug));
  if (owner !== null && owner !== sessionId) throw new RegistrationError(SLUG_TAKEN, 409, "check", "slug_taken");

  let snapshot = await readLogs(repo);

  // コミットの後で止まった登録は、ブランチにある中身が書く予定のものと同じなら、コミットせずに仕上げる
  const current = fileOf(snapshot, path);
  if (previous?.status === "pending" && previous.pendingFile !== null && current !== null && sameFile(previous.pendingFile, current)) {
    const finishedMediaIds = previous.pendingMediaIds ?? [];
    await finish(store, { sessionId, fileContent: current, mediaIds: finishedMediaIds, commitSha: snapshot.headSha });
    previous = {
      ...previous, status: "done", pendingFile: null, pendingMediaIds: null, fileContent: current, mediaIds: finishedMediaIds,
      hasRegisteredMedia: previous.hasRegisteredMedia || finishedMediaIds.length > 0,
    };
    // 今回の下書きが仕上げた中身と同じなら、ここで終わり。違えば、続けて普通の登録に進む
    if (sameFile(prepare(snapshot, previous, draft, media, path).file, current)) {
      return { status: "done", file: path, commitSha: snapshot.headSha, committed: false };
    }
  }

  let plan = prepare(snapshot, previous, draft, media, path);
  const missing = plan.confirmations.filter(item => !confirmed.includes(item));
  if (missing.length > 0) return { status: "needs_confirmation", confirmations: missing };

  let commitSha: string | null = null;
  try {
    await beginPending(store, { sessionId, logType: draft.type, slug, pendingFile: plan.file, pendingMediaIds: mediaIds });
    try {
      commitSha = await repo.commitFiles({ baseSha: snapshot.headSha, files: plan.files, message: commitMessage(slug) });
    } catch (error) {
      if (!(error instanceof SiteRepoConflictError)) throw error;
      // ブランチが途中で進んだ：最新を読み直し、確認が要る状態になっていなければ1回だけやり直す
      snapshot = await readLogs(repo);
      plan = prepare(snapshot, previous, draft, media, path);
      if (plan.confirmations.some(item => !confirmed.includes(item))) {
        throw new RegistrationError("登録の最中にサイトの記事が変わり、確認が必要になりました。もう一度「登録」を押してください", 409, "retry_check", "changed");
      }
      await beginPending(store, { sessionId, logType: draft.type, slug, pendingFile: plan.file, pendingMediaIds: mediaIds });
      try {
        commitSha = await repo.commitFiles({ baseSha: snapshot.headSha, files: plan.files, message: commitMessage(slug) });
      } catch (retryError) {
        if (retryError instanceof SiteRepoConflictError) {
          throw new RegistrationError("登録先ブランチが続けて変わったため、登録できませんでした。もう一度「登録」を押してください", 409, "retry_commit", "conflict");
        }
        throw retryError;
      }
    }
  } catch (error) {
    // コミットされたか分からない：途中のまま残し、押し直したときにブランチの中身と照らして仕上げる
    if (error instanceof SiteRepoError && error.uncertain) {
      throw new RegistrationError("サイトに登録できたか確かめられませんでした。もう一度「登録」を押してください（登録できていれば、そのまま仕上げます）", 502, error.stage, "uncertain", { githubStatus: error.status });
    }
    // コミットの前の失敗：登録履歴を登録前に戻す
    await store.restore(sessionId, previous).catch(restoreError => {
      console.error("Registration restore failed:", restoreError instanceof Error ? restoreError.name : "unknown");
    });
    throw toRegistrationError(error);
  }

  await finish(store, { sessionId, fileContent: plan.file, mediaIds, commitSha });
  return { status: "done", file: path, commitSha, committed: true };
}

function commitMessage(slug: string) {
  return `logs: ${slug} を登録（Worktable）`;
}

function fileOf(snapshot: LogsSnapshot, path: string): string | null {
  return snapshot.files.find(file => file.path === path)?.content ?? null;
}

/** ブランチの中身から、確認が要ることと、コミットするファイルを決める */
function prepare(snapshot: LogsSnapshot, previous: Registration | null, draft: LogDraft, media: ArticleMedia[], path: string) {
  const currentFile = fileOf(snapshot, path);
  const check = checkRegistration({
    currentFile,
    registeredFile: previous?.fileContent ?? null,
    hasRegisteredMedia: previous?.hasRegisteredMedia ?? false,
    selected: media,
  });
  const file = buildArticleFile(draft, check.plan);
  const index = addToIndex(fileOf(snapshot, INDEX_PATH) ?? "", draft.type, draft.slug);
  const files = [{ path, content: file }, ...(index.changed ? [{ path: INDEX_PATH, content: index.content }] : [])];
  return { confirmations: check.confirmations, file, files };
}

async function readLogs(repo: SiteRepo) {
  try {
    return await repo.readLogs();
  } catch (error) {
    throw toRegistrationError(error);
  }
}

async function beginPending(store: RegistrationStore, input: Parameters<RegistrationStore["beginPending"]>[0]) {
  try {
    await store.beginPending(input);
  } catch (error) {
    if (error instanceof SlugTakenError) throw new RegistrationError(SLUG_TAKEN, 409, "begin_pending", "slug_taken");
    throw new RegistrationError("登録履歴を保存できませんでした。もう一度「登録」を押してください", 500, "begin_pending", "failed", { dbCode: dbErrorCode(error) });
  }
}

async function finish(store: RegistrationStore, input: Parameters<RegistrationStore["finish"]>[0]) {
  try {
    await store.finish(input);
  } catch (error) {
    throw new RegistrationError("サイトには登録しましたが、登録履歴を保存できませんでした。もう一度「登録」を押すと仕上げます", 500, "finish", "finish_failed", { dbCode: dbErrorCode(error) });
  }
}

async function step<T>(stage: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw new RegistrationError("登録履歴を読めませんでした。もう一度「登録」を押してください", 500, stage, "failed", { dbCode: dbErrorCode(error) });
  }
}

function toRegistrationError(error: unknown): RegistrationError {
  if (error instanceof RegistrationError) return error;
  if (error && typeof error === "object" && "stage" in error && error instanceof Error) {
    const githubStatus = error instanceof SiteRepoError ? error.status : undefined;
    return new RegistrationError(`サイトに登録できませんでした：${error.message}`, 502, String((error as { stage: unknown }).stage), "failed", { githubStatus });
  }
  return new RegistrationError("サイトに登録できませんでした", 500, "unknown");
}
