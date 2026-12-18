// ST-36: 同じ slug の登録履歴を、別のセッションで2つ入れると DB が断る（一意の制約）
// テスト用の作業2つを作り、その登録履歴の行を SQL で入れる（後始末で作業の ID の完全一致から消す）。
import { test, expect } from "../support/fixtures.mjs";
import { sql } from "../support/db.mjs";
import { newSession, RUN } from "../support/stage2.mjs";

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
