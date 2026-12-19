// 台帳に記録したものだけを、完全一致の ID とキーで消す後始末。
//   node scripts/cleanup.mjs        … 消す対象を一覧にするだけ（何も消さない）
//   node scripts/cleanup.mjs --yes  … 一覧のとおりに消す（初回の了承もここで記録する）
// 台帳にないものは、タイトルが [E2E-PW] でも消さず、報告だけする。
// ST-12 で画面が作った日時のタイトルの作業（台帳の印 origin: "auto-title"）は、
// 台帳の ID とタイトルの完全一致、中の投稿がすべて台帳にあることがそろったときだけ消す。初回は別に了承を待つ。
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STATE_DIR, TITLE_PREFIX } from "../support/env.mjs";
import { sql } from "../support/db.mjs";
import { head, removeExact } from "../support/r2.mjs";
import { LEDGER_FILE, readLedger, record } from "../support/ledger.mjs";

export const APPROVED_FILE = path.join(STATE_DIR, "cleanup-approved");
export const APPROVED_AUTO_FILE = path.join(STATE_DIR, "cleanup-approved-auto-title");
const PLAN_FILE = path.join(STATE_DIR, "cleanup-plan.txt");

/** 台帳と DB・R2 を照らし合わせて、消す対象と、消さずに報告するものを作る */
export async function buildPlan() {
  const entries = readLedger();
  const sessions = new Map(); // id -> { title, autoTitle }
  const messageIds = new Set();
  const requestIds = new Set();
  const mediaIntents = new Map(); // clientMediaId -> clientRequestId
  const mediaKeys = new Map(); // clientMediaId -> {objectKey, thumbKey, stagingKey}

  for (const e of entries) {
    if (e.t === "session") {
      const prev = sessions.get(Number(e.id));
      sessions.set(Number(e.id), { title: e.title, autoTitle: e.origin === "auto-title" || (prev?.autoTitle && prev.title === e.title) });
    }
    if (e.t === "message") messageIds.add(Number(e.id));
    if (e.t === "media-intent" || e.t === "media") {
      requestIds.add(e.clientRequestId);
      mediaIntents.set(e.clientMediaId, e.clientRequestId);
    }
    if (e.t === "media") {
      const prev = mediaKeys.get(e.clientMediaId) ?? {};
      mediaKeys.set(e.clientMediaId, {
        objectKey: e.objectKey ?? prev.objectKey ?? null,
        thumbKey: e.thumbKey ?? prev.thumbKey ?? null,
        stagingKey: e.stagingKey ?? prev.stagingKey ?? null,
      });
    }
  }

  const plan = { mediaRows: [], r2: [], messages: [], sessions: [], autoSessions: [], drafts: [], registrations: [], skipped: [], unlisted: [] };
  const r2Seen = new Set();
  const addR2 = async (bucket, key, why) => {
    if (!key || r2Seen.has(`${bucket}:${key}`)) return;
    r2Seen.add(`${bucket}:${key}`);
    if (await head(bucket, key)) plan.r2.push({ bucket, key, why });
  };

  // 写真・動画の行（clientMediaId の完全一致で引き、clientRequestId とキーも一致を確かめる）
  const plannedMediaIds = new Set();
  for (const [clientMediaId, clientRequestId] of mediaIntents) {
    const rows = await sql`SELECT id, client_media_id, client_request_id, message_id, status, object_key, thumb_key, staging_key
      FROM message_media WHERE client_media_id = ${clientMediaId}`;
    const known = mediaKeys.get(clientMediaId);
    const row = rows[0];
    if (!row) {
      // 行はもうない（アプリで削除済みなど）。台帳のキーにファイルが残っていれば消す
      if (known) {
        await addR2("public", known.objectKey, `media(${clientMediaId}) 行なし`);
        await addR2("public", known.thumbKey, `media(${clientMediaId}) 行なし・サムネイル`);
        await addR2("staging", known.stagingKey, `media(${clientMediaId}) 行なし・仮置き`);
      }
      continue;
    }
    const mismatch = row.client_request_id !== clientRequestId
      || (known?.objectKey && known.objectKey !== row.object_key)
      || (known?.thumbKey && row.thumb_key && known.thumbKey !== row.thumb_key);
    if (mismatch) {
      plan.skipped.push(`message_media id=${row.id}: 台帳と DB の値が一致しないため消さない`);
      continue;
    }
    // DB で分かったキーも台帳に書き足す（次に止まっても同じキーで消せるように）
    if (!known || !known.objectKey) {
      record({ t: "media", id: Number(row.id), clientMediaId, clientRequestId, objectKey: row.object_key, thumbKey: row.thumb_key, stagingKey: row.staging_key, source: "cleanup" });
    }
    plan.mediaRows.push({ id: Number(row.id), clientMediaId, status: row.status, messageId: row.message_id === null ? null : Number(row.message_id) });
    plannedMediaIds.add(Number(row.id));
    await addR2("public", row.object_key, `media id=${row.id}`);
    await addR2("public", row.thumb_key, `media id=${row.id} サムネイル`);
    await addR2("staging", row.staging_key ?? known?.stagingKey, `media id=${row.id} 仮置き`);
  }

  // 投稿（台帳の ID、または台帳の clientRequestId の完全一致）
  const candidates = new Map();
  for (const id of messageIds) {
    const rows = await sql`SELECT id, session_id, client_request_id FROM messages WHERE id = ${id}`;
    if (rows[0]) candidates.set(Number(rows[0].id), rows[0]);
  }
  for (const requestId of requestIds) {
    const rows = await sql`SELECT id, session_id, client_request_id FROM messages WHERE client_request_id = ${requestId}`;
    if (rows[0]) candidates.set(Number(rows[0].id), rows[0]);
  }
  const plannedMessageIds = new Set();
  for (const row of candidates.values()) {
    if (!sessions.has(Number(row.session_id))) {
      plan.skipped.push(`messages id=${row.id}: 台帳にない作業（id=${row.session_id}）の投稿なので消さない`);
      continue;
    }
    const others = await sql`SELECT id FROM message_media WHERE message_id = ${row.id}`;
    const foreign = others.filter(m => !plannedMediaIds.has(Number(m.id)));
    if (foreign.length > 0) {
      plan.skipped.push(`messages id=${row.id}: 台帳にない写真・動画（${foreign.map(m => m.id).join(",")}）がついているので消さない`);
      continue;
    }
    plan.messages.push({ id: Number(row.id), sessionId: Number(row.session_id) });
    plannedMessageIds.add(Number(row.id));
  }

  // 作業（台帳の ID とタイトルが完全一致し、中の投稿がすべて消す対象のもの）
  //   ふつうの作業: タイトルが [E2E-PW] で始まること
  //   印のある作業（ST-12 で画面が作った日時のタイトル）: タイトルの形は問わず、台帳のタイトルとの完全一致だけを見る
  for (const [id, { title: ledgerTitle, autoTitle }] of sessions) {
    const rows = await sql`SELECT id, title FROM sessions WHERE id = ${id}`;
    const row = rows[0];
    if (!row) continue;
    if (row.title !== ledgerTitle) {
      plan.skipped.push(`sessions id=${id}: タイトルが台帳と違うので消さない（「${row.title}」）`);
      continue;
    }
    if (!autoTitle && !row.title.startsWith(TITLE_PREFIX)) {
      plan.skipped.push(`sessions id=${id}: [E2E-PW] で始まらず、ST-12 の印もないので消さない（「${row.title}」）`);
      continue;
    }
    const inside = await sql`SELECT id FROM messages WHERE session_id = ${id}`;
    const foreign = inside.filter(m => !plannedMessageIds.has(Number(m.id)));
    if (foreign.length > 0) {
      plan.skipped.push(`sessions id=${id}: 台帳にない投稿（${foreign.map(m => m.id).join(",")}）があるので消さない`);
      continue;
    }
    (autoTitle ? plan.autoSessions : plan.sessions).push({ id, title: row.title });
    // 第2段: その作業の下書き（log_drafts）と登録履歴（log_registrations）は、作業の ID の完全一致で消す
    const drafts = await sql`SELECT session_id FROM log_drafts WHERE session_id = ${id}`;
    if (drafts.length) plan.drafts.push({ sessionId: id });
    const regs = await sql`SELECT session_id, slug, status FROM log_registrations WHERE session_id = ${id}`;
    for (const r of regs) plan.registrations.push({ sessionId: id, slug: r.slug, status: r.status });
  }

  // 報告だけ: 台帳にない [E2E-PW] の作業（ここで見るだけで、消さない）
  const marked = await sql`SELECT id, title FROM sessions WHERE starts_with(title, ${TITLE_PREFIX}) ORDER BY id`;
  for (const row of marked) if (!sessions.has(Number(row.id))) plan.unlisted.push({ id: Number(row.id), title: row.title });

  return plan;
}

export function formatPlan(plan) {
  const lines = [];
  lines.push(`R2 のファイル（${plan.r2.length}）`);
  for (const r of plan.r2) lines.push(`  ${r.bucket === "staging" ? "仮置き" : "保存先"} ${r.key}  ← ${r.why}`);
  lines.push(`message_media の行（${plan.mediaRows.length}）`);
  for (const m of plan.mediaRows) lines.push(`  id=${m.id} status=${m.status} message_id=${m.messageId ?? "-"}`);
  lines.push(`messages の行（${plan.messages.length}）`);
  for (const m of plan.messages) lines.push(`  id=${m.id} session_id=${m.sessionId}`);
  lines.push(`log_drafts の行（${(plan.drafts ?? []).length}）`);
  for (const d of plan.drafts ?? []) lines.push(`  session_id=${d.sessionId}`);
  lines.push(`log_registrations の行（${(plan.registrations ?? []).length}）`);
  for (const r of plan.registrations ?? []) lines.push(`  session_id=${r.sessionId} slug=${r.slug} status=${r.status}`);
  lines.push(`sessions の行（${plan.sessions.length}）`);
  for (const s of plan.sessions) lines.push(`  id=${s.id} ${s.title}`);
  if (plan.autoSessions.length) {
    lines.push(`日時のタイトルの作業（ST-12 で画面が作ったもの。台帳の ID・タイトルの完全一致、中の投稿がすべて台帳にある）（${plan.autoSessions.length}）`);
    for (const s of plan.autoSessions) lines.push(`  id=${s.id} ${s.title}`);
  }
  if (plan.skipped.length) {
    lines.push(`消さないもの（${plan.skipped.length}）`);
    for (const s of plan.skipped) lines.push(`  ${s}`);
  }
  if (plan.unlisted.length) {
    lines.push(`台帳にない [E2E-PW] の作業（報告のみ・消さない）（${plan.unlisted.length}）`);
    for (const s of plan.unlisted) lines.push(`  id=${s.id} ${s.title}`);
  }
  return lines.join("\n");
}

/** 一覧のとおりに消す。消せなかったものは残して報告する */
export async function executePlan(plan) {
  const errors = [];
  for (const r of plan.r2) {
    try { await removeExact(r.bucket, r.key); } catch (error) { errors.push(`R2 ${r.key}: ${error.name}`); }
  }
  for (const m of plan.mediaRows) {
    try { await sql`DELETE FROM message_media WHERE id = ${m.id} AND client_media_id = ${m.clientMediaId}`; } catch (error) { errors.push(`message_media ${m.id}: ${error.message}`); }
  }
  for (const m of plan.messages) {
    try { await sql`DELETE FROM messages WHERE id = ${m.id} AND session_id = ${m.sessionId}`; } catch (error) { errors.push(`messages ${m.id}: ${error.message}`); }
  }
  // 下書きと登録履歴は作業を参照しているので、作業より先に消す（作業の ID の完全一致）
  for (const d of plan.drafts ?? []) {
    try { await sql`DELETE FROM log_drafts WHERE session_id = ${d.sessionId}`; } catch (error) { errors.push(`log_drafts ${d.sessionId}: ${error.message}`); }
  }
  for (const r of plan.registrations ?? []) {
    try { await sql`DELETE FROM log_registrations WHERE session_id = ${r.sessionId} AND slug = ${r.slug}`; } catch (error) { errors.push(`log_registrations ${r.sessionId}: ${error.message}`); }
  }
  for (const s of [...plan.sessions, ...(plan.autoSessions ?? [])]) {
    try { await sql`DELETE FROM sessions WHERE id = ${s.id} AND title = ${s.title}`; } catch (error) { errors.push(`sessions ${s.id}: ${error.message}`); }
  }
  return errors;
}

/**
 * 後始末を行う。了承前（初回）は一覧を出すだけ。
 * 日時のタイトルの作業は、別の了承（初回）があるまで消さずに残し、waiting に数える。
 * @returns {Promise<{executed: boolean, errors: string[], waiting: number}>}
 */
export async function cleanup({ yes = false, quiet = false } = {}) {
  if (!existsSync(LEDGER_FILE)) {
    if (!quiet) console.log("台帳がありません。後始末するものはありません。");
    return { executed: false, errors: [], waiting: 0 };
  }
  const plan = await buildPlan();
  const text = formatPlan(plan);
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(PLAN_FILE, `${text}\n`);
  console.log("── 後始末の対象 ──");
  console.log(text);

  const approved = yes || existsSync(APPROVED_FILE);
  if (!approved) {
    console.log("\n初回のため、まだ何も消していません。一覧を確認して、よければ次を実行してください:");
    console.log("  npm --prefix e2e run cleanup -- --yes");
    return { executed: false, errors: [], waiting: plan.autoSessions.length };
  }

  const autoApproved = yes || existsSync(APPROVED_AUTO_FILE);
  const waiting = autoApproved ? 0 : plan.autoSessions.length;
  const errors = await executePlan(autoApproved ? plan : { ...plan, autoSessions: [] });
  if (yes && !existsSync(APPROVED_FILE)) writeFileSync(APPROVED_FILE, `approved ${new Date().toISOString()}\n`);
  if (yes && plan.autoSessions.length && !existsSync(APPROVED_AUTO_FILE)) writeFileSync(APPROVED_AUTO_FILE, `approved ${new Date().toISOString()}\n`);
  if (waiting) {
    console.log(`\n日時のタイトルの作業（${waiting}）は、初回のため消していません。一覧を確認して、よければ次を実行してください:`);
    console.log("  npm --prefix e2e run cleanup -- --yes");
  }

  // 消し終わったか確かめ、残りがなければ台帳を保管に回す
  const after = await buildPlan();
  const remaining = after.r2.length + after.mediaRows.length + after.messages.length + after.sessions.length + after.autoSessions.length + after.drafts.length + after.registrations.length;
  if (errors.length === 0 && remaining === 0) {
    renameSync(LEDGER_FILE, path.join(STATE_DIR, `ledger-done-${Date.now()}.jsonl`));
    console.log("\n後始末が終わりました（台帳は保管に回しました）。");
  } else {
    console.log(`\n消せなかったもの: ${errors.length} 件、残り: ${remaining} 件。台帳は残しています。`);
    for (const e of errors) console.log(`  ${e}`);
  }
  if (after.skipped.length || after.unlisted.length) console.log(formatPlan({ ...after, r2: [], mediaRows: [], messages: [], sessions: [], autoSessions: [], drafts: [], registrations: [] }));
  return { executed: true, errors, waiting };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cleanup({ yes: process.argv.includes("--yes") })
    .then(({ errors }) => { process.exitCode = errors.length ? 1 : 0; })
    .catch(error => { console.error("後始末に失敗しました:", error.message); process.exitCode = 1; });
}
