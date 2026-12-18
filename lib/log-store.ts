import { sql } from "@/lib/db";
import { SlugTakenError, type Registration, type RegistrationStore, type SelectedMedia } from "@/lib/log-registration";
import type { LogDraft, LogType } from "@/lib/log-schema";

export type SavedDraft = {
  draft: LogDraft;
  mediaIds: number[];
  seriesKind: "existing" | "new" | null;
  savedAt: string;
};

/** 画面に返す登録の状態（なし・途中・済み）と、登録した slug とログ種別 */
export type RegistrationState = { status: "pending" | "done"; slug: string; logType: LogType } | null;

export class DraftError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type RegistrationRow = {
  session_id: string | number;
  log_type: LogType;
  slug: string;
  status: "pending" | "done";
  pending_file: string | null;
  pending_media_ids: unknown;
  file_content: string | null;
  media_ids: unknown;
  has_registered_media: boolean;
};

const ids = (value: unknown): number[] => (Array.isArray(value) ? value.map(Number).filter(Number.isSafeInteger) : []);

function toRegistration(row: RegistrationRow): Registration {
  return {
    sessionId: Number(row.session_id),
    logType: row.log_type,
    slug: row.slug,
    status: row.status,
    pendingFile: row.pending_file,
    pendingMediaIds: row.pending_media_ids === null ? null : ids(row.pending_media_ids),
    fileContent: row.file_content,
    mediaIds: ids(row.media_ids),
    hasRegisteredMedia: row.has_registered_media,
  };
}

/** DB の一意の制約（slug）に当たったか */
function isSlugConflict(error: unknown) {
  return !!error && typeof error === "object" && "code" in error && error.code === "23505"
    && "constraint" in error && error.constraint === "log_registrations_slug_key";
}

/**
 * 登録履歴（log_registrations）を DB で読み書きする道具。
 *
 * 1. 途中にするときは、slug の一意の制約に当たったら SlugTakenError にする
 * 2. 戻すときは、前の行の中身に戻す（前がなければ消す）
 * 3. 仕上げるときは、書いた記事ファイルと画像・動画を残し、途中の分を空にする
 *
 * @example
 * await registrationStore.getRegistration(1); // => { sessionId: 1, slug: "aroha-003", status: "done", … }
 */
export const registrationStore: RegistrationStore = {
  async getRegistration(sessionId) {
    const rows = await sql`SELECT * FROM log_registrations WHERE session_id = ${sessionId}` as RegistrationRow[];
    return rows[0] ? toRegistration(rows[0]) : null;
  },
  async findSessionBySlug(slug) {
    const rows = await sql`SELECT session_id FROM log_registrations WHERE slug = ${slug}`;
    return rows[0] ? Number(rows[0].session_id) : null;
  },
  async beginPending({ sessionId, logType, slug, pendingFile, pendingMediaIds }) {
    try {
      await sql`
        INSERT INTO log_registrations (session_id, log_type, slug, status, pending_file, pending_media_ids)
        VALUES (${sessionId}, ${logType}, ${slug}, 'pending', ${pendingFile}, ${JSON.stringify(pendingMediaIds)}::jsonb)
        ON CONFLICT (session_id) DO UPDATE SET
          log_type = EXCLUDED.log_type, slug = EXCLUDED.slug, status = 'pending',
          pending_file = EXCLUDED.pending_file, pending_media_ids = EXCLUDED.pending_media_ids, updated_at = NOW()
      `;
    } catch (error) {
      if (isSlugConflict(error)) throw new SlugTakenError("slug is taken");
      throw error;
    }
  },
  async restore(sessionId, previous) {
    if (!previous) {
      await sql`DELETE FROM log_registrations WHERE session_id = ${sessionId}`;
      return;
    }
    await sql`
      UPDATE log_registrations SET
        log_type = ${previous.logType}, slug = ${previous.slug}, status = ${previous.status},
        pending_file = ${previous.pendingFile},
        pending_media_ids = ${previous.pendingMediaIds === null ? null : JSON.stringify(previous.pendingMediaIds)}::jsonb,
        updated_at = NOW()
      WHERE session_id = ${sessionId}
    `;
  },
  async finish({ sessionId, fileContent, mediaIds, commitSha }) {
    const rows = await sql`
      UPDATE log_registrations SET
        status = 'done', pending_file = NULL, pending_media_ids = NULL,
        file_content = ${fileContent}, media_ids = ${JSON.stringify(mediaIds)}::jsonb,
        has_registered_media = has_registered_media OR ${mediaIds.length > 0},
        commit_sha = ${commitSha}, registered_at = NOW(), updated_at = NOW()
      WHERE session_id = ${sessionId}
      RETURNING session_id
    `;
    if (rows.length === 0) throw new Error("registration row is missing");
  },
};

/** セッションの登録の状態を読む（なければ null） */
export async function getRegistrationState(sessionId: number): Promise<RegistrationState> {
  const rows = await sql`SELECT status, slug, log_type FROM log_registrations WHERE session_id = ${sessionId}`;
  return rows[0] ? { status: rows[0].status, slug: rows[0].slug, logType: rows[0].log_type } : null;
}

/** セッションの保存済みの下書きを読む（なければ null） */
export async function getDraft(sessionId: number): Promise<SavedDraft | null> {
  const rows = await sql`SELECT draft, media_ids, series_kind, saved_at FROM log_drafts WHERE session_id = ${sessionId}`;
  if (!rows[0]) return null;
  return { draft: rows[0].draft as LogDraft, mediaIds: ids(rows[0].media_ids), seriesKind: rows[0].series_kind, savedAt: String(rows[0].saved_at) };
}

/**
 * セッションの画像・動画のうち、指定したものを指定した順で返す。
 *
 * 1. このセッションの、仕上がった（ready）画像・動画だけを読む
 * 2. ひとつでも見つからなければ失敗にする
 *
 * @example
 * await selectSessionMedia(1, [9, 7]); // => [{ id: 9, kind: "video", objectKey: "media/….mp4" }, { id: 7, … }]
 */
export async function selectSessionMedia(sessionId: number, mediaIds: number[]): Promise<SelectedMedia[]> {
  if (mediaIds.length === 0) return [];
  const rows = await sql`
    SELECT mm.id, mm.kind, mm.object_key
    FROM message_media mm JOIN messages m ON m.id = mm.message_id
    WHERE m.session_id = ${sessionId} AND mm.status = 'ready' AND mm.id = ANY(${mediaIds}::bigint[])
  `;
  const byId = new Map(rows.map(row => [Number(row.id), { id: Number(row.id), kind: row.kind as "image" | "video", objectKey: String(row.object_key) }]));
  const selected = mediaIds.map(id => byId.get(id));
  if (selected.some(item => !item)) throw new DraftError("選んだ写真・動画の一部が見つかりません。選び直してください", 400);
  return selected as SelectedMedia[];
}

/**
 * 「登録」を押した時点の下書きを保存する（R-21、R-27、R-40）。
 *
 * 1. 登録を始めた後なら、slug とログ種別が変わっていないかを確かめる
 * 2. 画像・動画がこのセッションのものかを確かめる
 * 3. 下書きと、セッションの slug・ログ種別を一度に保存する
 *
 * @example
 * await saveDraft(1, { draft, mediaIds: [7], seriesKind: "existing" }); // => { savedAt: "…" }
 */
export async function saveDraft(sessionId: number, input: { draft: LogDraft; mediaIds: number[]; seriesKind: "existing" | "new" | null }) {
  const registration = await getRegistrationState(sessionId);
  if (registration && (registration.slug !== input.draft.slug || registration.logType !== input.draft.type)) {
    throw new DraftError("登録を始めた後は、slug とログ種別を変えられません", 409);
  }
  await selectSessionMedia(sessionId, input.mediaIds);
  const [, drafts] = await sql.transaction([
    sql`UPDATE sessions SET slug = ${input.draft.slug}, log_type = ${input.draft.type}, updated_at = NOW() WHERE id = ${sessionId}`,
    sql`
      INSERT INTO log_drafts (session_id, draft, media_ids, series_kind, saved_at)
      VALUES (${sessionId}, ${JSON.stringify(input.draft)}::jsonb, ${JSON.stringify(input.mediaIds)}::jsonb, ${input.seriesKind}, NOW())
      ON CONFLICT (session_id) DO UPDATE SET
        draft = EXCLUDED.draft, media_ids = EXCLUDED.media_ids, series_kind = EXCLUDED.series_kind, saved_at = NOW()
      RETURNING saved_at
    `,
  ]);
  return { savedAt: String(drafts[0]?.saved_at ?? "") };
}

/** 登録の状態から、セッションの slug・ログ種別の変更を断るかを決める（R-27） */
export async function assertSessionUnlocked(sessionId: number, change: { slug?: string; logType?: string }) {
  const registration = await getRegistrationState(sessionId);
  if (!registration) return;
  if ((change.slug !== undefined && change.slug !== registration.slug) || (change.logType !== undefined && change.logType !== registration.logType)) {
    throw new DraftError("登録を始めた後は、slug とログ種別を変えられません", 409);
  }
}
