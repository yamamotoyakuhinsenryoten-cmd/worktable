// ST-36、ST-33（DB で作った途中の登録）
// ST-36: 同じ slug の登録履歴を、別のセッションで2つ入れると DB が断る（一意の制約）
// テスト用の作業2つを作り、その登録履歴の行を SQL で入れる（後始末で作業の ID の完全一致から消す）。
import { test, expect } from "../support/fixtures.mjs";
import { sql } from "../support/db.mjs";
import { newSession, RUN, sendMedia, sessionMedia } from "../support/stage2.mjs";
import { GOOD_URL } from "../support/env.mjs";

test("ST-36 同じ slug の登録履歴を別のセッションで2つ入れると、2つ目を DB が一意の制約の違反で断る", async ({ request }, testInfo) => {
  const a = await newSession(request, "ST-36-A");
  const b = await newSession(request, "ST-36-B");
  const slug = `e2edup36${RUN}-001`;
  await sql`INSERT INTO log_registrations (session_id, log_type, slug, status) VALUES (${a.id}, 'work', ${slug}, 'pending')`;
  let error = null;
  try {
    await sql`INSERT INTO log_registrations (session_id, log_type, slug, status) VALUES (${b.id}, 'experience', ${slug}, 'pending')`;
  } catch (e) {
    error = e;
  }
  expect(error).not.toBeNull();
  expect(error.code).toBe("23505");
  expect(error.constraint).toBe("log_registrations_slug_key");
  const rows = await sql`SELECT session_id FROM log_registrations WHERE slug = ${slug}`;
  expect(rows.map(r => Number(r.session_id))).toEqual([a.id]);
  testInfo.annotations.push({ type: "note", description: "テスト用の SQL（INSERT）で確かめた。2つ目はログ種別を変えても断られた（23505、log_registrations_slug_key）。" });
});

// ST-33 手順2: コミットの後で仕上げに失敗した途中の登録（status='pending'、pending_media_ids あり）の間は、
// 書いた画像を消せず、slug を変えられない。途中の状態は、テスト用の SQL で登録履歴の行を入れて作る
// （仕上げだけを失敗させることはアプリのコードを変えずに画面からは起こせないため）。後始末は台帳の作業の ID の完全一致で消す。
test("ST-33 途中の登録（pending、書く予定の画像あり）の間は、その画像の削除と、別の slug への変更（セッションの更新・下書きの保存）が 409 で断られる", async ({ page, request }, testInfo) => {
  const session = await newSession(request, "ST-33");
  const rows = await sendMedia(page, session, ["photo-14.jpg"]);
  const image = rows[0];
  const slug = `e2epend33${RUN}-001`;
  const other = `e2eother33${RUN}-001`;
  // セッションの slug を、途中の登録の slug にしておく（登録履歴を入れる前）
  const set = await request.patch(`${GOOD_URL}/api/sessions/${session.id}`, { data: { slug, logType: "work" } });
  expect(set.ok()).toBe(true);
  await sql`INSERT INTO log_registrations (session_id, log_type, slug, status, pending_media_ids)
            VALUES (${session.id}, 'work', ${slug}, 'pending', ${JSON.stringify([image.id])}::jsonb)`;

  // (a) 書く予定の画像は消せない
  const del = await request.delete(`${GOOD_URL}/api/media/${image.id}`);
  expect(del.status()).toBe(409);
  expect((await del.json()).error).toContain("記事に載せている写真・動画は削除できません");
  expect((await sessionMedia(session.id)).map(m => m.id)).toEqual([image.id]);

  // (b) セッションの slug を別の値にする更新は断られる（ログ種別の変更も）
  const patch = await request.patch(`${GOOD_URL}/api/sessions/${session.id}`, { data: { slug: other } });
  expect(patch.status()).toBe(409);
  expect((await patch.json()).error).toContain("slug とログ種別を変えられません");
  const patchType = await request.patch(`${GOOD_URL}/api/sessions/${session.id}`, { data: { logType: "experience" } });
  expect(patchType.status()).toBe(409);

  // (b) 下書きの保存で別の slug にするのも断られる
  const empty = await (await request.post(`${GOOD_URL}/api/log`, { data: { messages: [], logType: "work", slug: "" } })).json();
  const { source, media, ...draft } = empty.draft;
  const put = await request.put(`${GOOD_URL}/api/sessions/${session.id}/draft`, { data: { draft: { ...draft, title: "[E2E-PW] ST-33", slug: other }, mediaIds: [image.id], seriesKind: "new" } });
  expect(put.status()).toBe(409);
  expect((await put.json()).error).toContain("slug とログ種別を変えられません");

  // 断られた後も、セッションの slug・ログ種別と登録履歴は変わらず、下書きは保存されていない
  const [s] = await sql`SELECT slug, log_type FROM sessions WHERE id = ${session.id}`;
  expect([s.slug, s.log_type]).toEqual([slug, "work"]);
  const [reg] = await sql`SELECT status, slug, pending_media_ids FROM log_registrations WHERE session_id = ${session.id}`;
  expect([reg.status, reg.slug, reg.pending_media_ids.map(Number)]).toEqual(["pending", slug, [image.id]]);
  expect(await sql`SELECT 1 FROM log_drafts WHERE session_id = ${session.id}`).toHaveLength(0);
  testInfo.annotations.push({ type: "note", description: "途中の登録は、テスト用の SQL（INSERT、status='pending'、pending_media_ids にそのセッションの画像の id）で作った。DELETE /api/media、PATCH /api/sessions/[id]（slug・ログ種別）、PUT /api/sessions/[id]/draft（別の slug）がどれも 409 で断られた。" });
});
