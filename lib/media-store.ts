import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";
import { convertToJpeg, createThumbnail } from "@/lib/image-convert";
import { MAX_ITEMS_PER_SEND, sizeLimitError, type MediaKind } from "@/lib/media-limits";
import { hasNoLocation } from "@/lib/mp4-location";
import { createUploadUrl, deleteR2Object, headR2Object, readR2Object, uploadToR2 } from "@/lib/r2";

export const STALE_UPLOAD_MINUTES = 60;

export class MediaError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "MediaError";
    this.status = status;
  }
}

export type MediaItem = {
  id: number;
  kind: MediaKind;
  objectKey: string;
  thumbKey: string | null;
  contentType: string;
};

type MediaRow = {
  id: string | number;
  client_request_id: string;
  kind: MediaKind;
  status: "pending" | "ready";
  object_key: string;
  thumb_key: string | null;
  staging_key: string | null;
  content_type: string;
  size_bytes: string | number;
  message_id: string | number | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ブラウザで作ったID（UUID の形）として正しいかを確かめる。
 *
 * 1. 文字列であることを確かめる
 * 2. UUID の形に合うかを確かめる
 *
 * @example
 * isClientId("3f2b…-…"); // => true
 */
export function isClientId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * ログに出すエラーの文から、鍵や署名付きURLを伏せる。
 *
 * 1. R2 の鍵と DB の接続先を「[非表示]」に置き換える
 * 2. URL を「[URL]」に置き換え、300文字までにする
 *
 * @example
 * sanitizeForLog(new Error("PUT https://…?X-Amz-Signature=…")); // => "PUT [URL]"
 */
export function sanitizeForLog(error: unknown) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of [process.env.R2_SECRET_ACCESS_KEY, process.env.R2_ACCESS_KEY_ID, process.env.DATABASE_URL]) {
    if (secret) message = message.split(secret).join("[非表示]");
  }
  return message.replace(/https?:\/\/\S+/g, "[URL]").slice(0, 300);
}

/**
 * 写真・動画の操作の失敗を、操作・段階・理由だけでサーバーのログに残す。
 *
 * 1. 操作（保存・削除など）と段階を書く
 * 2. 理由は、伏せ字にしたエラーの文だけを書く
 *
 * @example
 * logMediaFailure("delete", "r2", error); // => ログに { operation: "delete", stage: "r2", … }
 */
export function logMediaFailure(operation: string, stage: string, error: unknown) {
  console.error("Media operation failed", {
    operation,
    stage,
    reason: error instanceof Error ? error.name : "unknown",
    detail: sanitizeForLog(error),
  });
}

function toItem(row: MediaRow): MediaItem {
  return {
    id: Number(row.id),
    kind: row.kind,
    objectKey: row.object_key,
    thumbKey: row.thumb_key,
    contentType: row.content_type,
  };
}

function videoExtension(contentType: string) {
  return contentType === "video/quicktime" ? "mov" : "mp4";
}

/**
 * 送信の途中で止まった、1時間以上前のアップロードを片づける。
 *
 * 1. 古い pending の行を50件まで探す
 * 2. 仮置きと保存先のファイルを消す
 * 3. 行を消す（消せなかった分は次の機会に回す）
 *
 * @example
 * await cleanupStaleUploads(); // => { checked: 2, removed: 2 }
 */
export async function cleanupStaleUploads() {
  const rows = (await sql`
    SELECT id, object_key, thumb_key, staging_key
    FROM message_media
    WHERE status = 'pending' AND created_at < NOW() - make_interval(mins => ${STALE_UPLOAD_MINUTES})
    ORDER BY created_at
    LIMIT 50
  `) as Pick<MediaRow, "id" | "object_key" | "thumb_key" | "staging_key">[];

  let removed = 0;
  for (const row of rows) {
    try {
      if (row.staging_key) await deleteR2Object("staging", row.staging_key);
      await deleteR2Object("public", row.object_key);
      if (row.thumb_key) await deleteR2Object("public", row.thumb_key);
      await sql`DELETE FROM message_media WHERE id = ${row.id} AND status = 'pending'`;
      removed++;
    } catch (error) {
      logMediaFailure("cleanup", "delete", error);
    }
  }
  return { checked: rows.length, removed };
}

export type StartUploadInput = {
  clientRequestId: string;
  clientMediaId: string;
  kind: MediaKind;
  contentType: string;
  size: number;
  thumbSize: number | null;
  position: number;
};

/**
 * 写真・動画1個のアップロードを始め、置き先の署名付きURLを返す。
 *
 * 1. 大きさと順番を確かめる
 * 2. 同じIDが保存済みなら、その結果を返す（二重にしない）
 * 3. まだなければ、推測されにくい名前を決めて pending で記録する
 * 4. 写真は仮置き、動画は保存先への署名付きURLを作る
 *
 * @example
 * await startUpload({ kind: "image", size: 1234, … }); // => { status: "pending", id: 5, uploadUrl: "https://…" }
 */
export async function startUpload(input: StartUploadInput) {
  const limitError = sizeLimitError(input.kind, input.size);
  if (limitError) throw new MediaError(limitError, 400);
  if (!Number.isInteger(input.position) || input.position < 0 || input.position >= MAX_ITEMS_PER_SEND) {
    throw new MediaError("添付の順番が不正です", 400);
  }
  if (input.kind === "video" && !input.contentType.startsWith("video/")) throw new MediaError("動画の種類が不正です", 400);

  const existing = (await sql`
    SELECT * FROM message_media WHERE client_media_id = ${input.clientMediaId}
  `) as MediaRow[];
  let row = existing[0];

  if (row && (row.client_request_id !== input.clientRequestId || row.kind !== input.kind || Number(row.size_bytes) !== input.size)) {
    throw new MediaError("添付の情報が一致しません", 409);
  }
  if (row?.status === "ready") return { status: "ready" as const, id: Number(row.id), media: toItem(row) };

  if (!row) {
    // 名前は推測されにくい UUID にし、サムネイルは本体と別の UUID にする
    const objectKey = input.kind === "image" ? `media/${randomUUID()}.jpg` : `media/${randomUUID()}.${videoExtension(input.contentType)}`;
    const stagingKey = input.kind === "image" ? `tmp/${randomUUID()}` : null;
    const thumbKey = input.kind === "image" || input.thumbSize ? `media/${randomUUID()}.jpg` : null;
    const inserted = (await sql`
      INSERT INTO message_media (client_media_id, client_request_id, kind, position, object_key, thumb_key, staging_key, content_type, size_bytes)
      VALUES (${input.clientMediaId}, ${input.clientRequestId}, ${input.kind}, ${input.position}, ${objectKey}, ${thumbKey}, ${stagingKey}, ${input.kind === "image" ? "image/jpeg" : input.contentType}, ${input.size})
      ON CONFLICT (client_media_id) DO NOTHING
      RETURNING *
    `) as MediaRow[];
    if (!inserted[0]) throw new MediaError("同じ添付を処理中です。もう一度送ってください", 409);
    row = inserted[0];
  }

  const uploadUrl = row.kind === "image"
    ? await createUploadUrl("staging", row.staging_key!, input.contentType || "application/octet-stream", input.size)
    : await createUploadUrl("public", row.object_key, row.content_type, input.size);
  const thumbUploadUrl = row.kind === "video" && row.thumb_key && input.thumbSize
    ? await createUploadUrl("public", row.thumb_key, "image/jpeg", input.thumbSize)
    : null;

  return { status: "pending" as const, id: Number(row.id), uploadUrl, thumbUploadUrl, uploadContentType: input.contentType || "application/octet-stream" };
}

async function processImage(row: MediaRow) {
  const stagingKey = row.staging_key;
  if (!stagingKey) throw new MediaError("写真のアップロードが見つかりません", 409);
  const staged = await headR2Object("staging", stagingKey);
  if (!staged) throw new MediaError("写真のアップロードが完了していません", 409);

  try {
    const original = Buffer.from(await readR2Object("staging", stagingKey));
    let jpeg: Buffer;
    let thumb: Buffer;
    try {
      jpeg = await convertToJpeg(original);
      thumb = await createThumbnail(jpeg);
    } catch (error) {
      logMediaFailure("save", "convert", error);
      throw new MediaError("写真を変換できませんでした", 422);
    }
    await uploadToR2(row.object_key, jpeg, "image/jpeg");
    await uploadToR2(row.thumb_key!, thumb, "image/jpeg");
  } finally {
    // 元の写真は残さない（消せなくても仮置きのバケットのライフサイクルで1日後に消える）
    await deleteR2Object("staging", stagingKey).catch(error => logMediaFailure("save", "delete_staging", error));
  }
}

async function verifyVideo(row: MediaRow) {
  const uploaded = await headR2Object("public", row.object_key);
  if (!uploaded) throw new MediaError("動画のアップロードが完了していません", 409);

  let clean = false;
  try {
    clean = await hasNoLocation((start, end) => readR2Object("public", row.object_key, { start, end }), uploaded.size);
  } catch (error) {
    logMediaFailure("save", "verify_video", error);
  }
  if (!clean) {
    await deleteR2Object("public", row.object_key).catch(error => logMediaFailure("save", "delete_video", error));
    if (row.thumb_key) await deleteR2Object("public", row.thumb_key).catch(error => logMediaFailure("save", "delete_thumb", error));
    throw new MediaError("動画の位置情報を消せなかったため保存しませんでした", 422);
  }

  if (row.thumb_key && !(await headR2Object("public", row.thumb_key))) return null;
  return row.thumb_key;
}

export type CompleteUploadInput = {
  id: number;
  clientRequestId: string;
  sessionId: number | null;
  sessionTitle: string;
  content: string;
};

/**
 * 置き終わった写真・動画を仕上げ、投稿に加える。
 *
 * 1. 写真は変換してサムネイルを作り、仮置きを消す
 * 2. 動画は位置情報が残っていないかを確かめる
 * 3. 最初の1個なら作業（必要なら）と投稿を作り、本文も保存する
 * 4. 写真・動画を ready にして、投稿と作業を返す
 *
 * @example
 * await completeUpload({ id: 5, clientRequestId, sessionId: null, … }); // => { message: { id: 1146, media: [...] }, session: {...} }
 */
export async function completeUpload(input: CompleteUploadInput) {
  const rows = (await sql`
    SELECT * FROM message_media WHERE id = ${input.id} AND client_request_id = ${input.clientRequestId}
  `) as MediaRow[];
  const row = rows[0];
  if (!row) throw new MediaError("添付が見つかりません", 404);

  let thumbKey = row.thumb_key;
  if (row.status === "pending") {
    if (row.kind === "image") await processImage(row);
    else thumbKey = await verifyVideo(row);
  }

  // 最初の1個が成功したときだけ、作業（必要なら）と投稿を作り、本文も一緒に保存する
  const finalized = await sql`
    WITH existing AS (
      SELECT id, session_id FROM messages WHERE client_request_id = ${input.clientRequestId}
    ), new_session AS (
      INSERT INTO sessions (title, log_type, slug)
      SELECT ${input.sessionTitle}, 'work', ''
      WHERE ${input.sessionId}::bigint IS NULL AND NOT EXISTS (SELECT 1 FROM existing)
      RETURNING id
    ), target_session AS (
      SELECT id FROM new_session
      UNION ALL
      SELECT id FROM sessions WHERE id = ${input.sessionId}::bigint AND NOT EXISTS (SELECT 1 FROM existing)
    ), new_message AS (
      INSERT INTO messages (session_id, content, role, client_request_id)
      SELECT id, ${input.content}, 'user', ${input.clientRequestId} FROM target_session
      ON CONFLICT (client_request_id) DO NOTHING
      RETURNING id, session_id
    ), message AS (
      SELECT id, session_id FROM existing
      UNION ALL
      SELECT id, session_id FROM new_message
    ), touched AS (
      UPDATE sessions SET updated_at = NOW() WHERE id IN (SELECT session_id FROM message)
      RETURNING id
    ), ready AS (
      UPDATE message_media
      SET status = 'ready', message_id = (SELECT id FROM message LIMIT 1), thumb_key = ${thumbKey},
          staging_key = NULL, ready_at = NOW()
      WHERE id = ${input.id} AND status = 'pending' AND EXISTS (SELECT 1 FROM message)
      RETURNING id
    )
    SELECT (SELECT id FROM message LIMIT 1) AS message_id,
           (SELECT session_id FROM message LIMIT 1) AS session_id,
           (SELECT count(*) FROM ready) AS ready_count,
           (SELECT count(*) FROM touched) AS touched_count
  `;
  const messageId = finalized[0]?.message_id;
  if (messageId === null || messageId === undefined) {
    throw new MediaError("保存先の作業が見つかりません", 404);
  }

  const [message] = await sql`
    SELECT id, session_id, content, role, created_at FROM messages WHERE id = ${messageId}
  `;
  const [session] = await sql`
    SELECT id, title, created_at, updated_at, log_generated, log_type, slug FROM sessions WHERE id = ${message.session_id}
  `;
  const media = await listMessageMedia(Number(messageId));
  return { message: { ...message, media }, session };
}

/**
 * 投稿についている写真・動画を、添付した順に返す。
 *
 * 1. ready の行だけを、順番どおりに読む
 * 2. 画面で使う形にして返す
 *
 * @example
 * await listMessageMedia(1146); // => [{ id: 1, kind: "image", objectKey: "media/….jpg", … }]
 */
export async function listMessageMedia(messageId: number) {
  const rows = (await sql`
    SELECT * FROM message_media WHERE message_id = ${messageId} AND status = 'ready' ORDER BY position, id
  `) as MediaRow[];
  return rows.map(toItem);
}

/**
 * 写真・動画を1個消す（保存先のファイルを先に消す）。
 *
 * 1. 保存先の本体とサムネイルを消す（失敗したら一覧に残す）
 * 2. 行を消す
 * 3. 本文がなく、写真・動画がなくなった投稿は投稿ごと消す
 *
 * @example
 * await deleteMedia(5); // => { deleted: true, messageId: 1147, messageDeleted: true }
 */
export async function deleteMedia(id: number) {
  const rows = (await sql`SELECT * FROM message_media WHERE id = ${id} AND status = 'ready'`) as MediaRow[];
  const row = rows[0];
  if (!row) return { deleted: true, messageId: null, messageDeleted: false };

  // 記事に書いたもの、書く予定のもの（登録の途中）は消さない
  const used = await sql`
    SELECT 1 FROM log_registrations
    WHERE media_ids @> ${JSON.stringify([id])}::jsonb OR pending_media_ids @> ${JSON.stringify([id])}::jsonb
    LIMIT 1
  `;
  if (used.length > 0) throw new MediaError("記事に載せている写真・動画は削除できません。記事の選択から外して登録し直すと削除できます", 409);

  // 保存先のファイルを先に消す（失敗したら一覧に残す）。もともとないファイルも成功として扱われる
  try {
    await deleteR2Object("public", row.object_key);
    if (row.thumb_key) await deleteR2Object("public", row.thumb_key);
  } catch (error) {
    logMediaFailure("delete", "r2", error);
    throw new MediaError("保存先のファイルを削除できませんでした。もう一度削除してください", 502);
  }

  // 本文がなく、写真・動画がなくなった投稿は投稿ごと消す
  const result = await sql`
    WITH deleted AS (
      DELETE FROM message_media WHERE id = ${id} RETURNING message_id
    ), removed_message AS (
      DELETE FROM messages m
      WHERE m.id IN (SELECT message_id FROM deleted)
        AND btrim(m.content) = ''
        AND NOT EXISTS (SELECT 1 FROM message_media mm WHERE mm.message_id = m.id AND mm.id <> ${id})
      RETURNING m.id
    ), removed_from_drafts AS (
      -- 下書きの選択からも外す
      UPDATE log_drafts
      SET media_ids = (SELECT COALESCE(jsonb_agg(v), '[]'::jsonb) FROM jsonb_array_elements(media_ids) v WHERE v <> to_jsonb(${id}::bigint))
      WHERE media_ids @> ${JSON.stringify([id])}::jsonb
      RETURNING session_id
    )
    SELECT (SELECT message_id FROM deleted) AS message_id, (SELECT count(*) FROM removed_message) AS removed
  `;
  return {
    deleted: true,
    messageId: result[0]?.message_id === null || result[0]?.message_id === undefined ? null : Number(result[0].message_id),
    messageDeleted: Number(result[0]?.removed ?? 0) > 0,
  };
}
