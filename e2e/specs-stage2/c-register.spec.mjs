// 登録（登録先ブランチへのコミット）と登録し直し、確認、削除の制限、重複の防止（ST-01・02、ST-12、ST-14〜ST-21、ST-34・35、ST-37〜ST-39、ST-47）
// 登録はテスト用の登録先ブランチにだけコミットする（support/stage2-setup.mjs で確かめる）。
// 「GitHub の画面で記事ファイルを直す」手順は、同じ登録先ブランチへの API のコミットで代える（support/site-branch.mjs）。
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test, expect, note } from "../support/fixtures.mjs";
import { closePanel, openFromPanel, deleteFromViewer, openPanel } from "../support/media-helpers.mjs";
import { env, ROOT_DIR } from "../support/env.mjs";
import {
  cancelDraft, chooseNewSeries, draftDialog, freshOpen, generate, headerSlug, headerType, newSession, openDraft, pickerOrders,
  register, registrationOf, requireCommit, RUN, selectedSlug, sendMedia, seriesName, sessionMedia, tapMedia, titleInput, waitCandidates,
} from "../support/stage2.mjs";
import { articleJson, commitFilesChanged, commitsSince, commitToTestBranch, legacyArticle, readFile, testHead } from "../support/site-branch.mjs";
import { mediaCountButton } from "../support/fixtures.mjs";

const mediaSrc = row => `/${row.object_key}`;
const workFile = slug => `data/logs/work/${slug}.ts`;

/** 新しい作業で、（写真・動画を送り）生成して、新しい系統の名前で slug を決めた下書き画面まで進める */
async function newDraft(page, request, caseId, { media = [], extra = "", label = caseId } = {}) {
  const session = await newSession(request, label);
  let rows = [];
  if (media.length) rows = await sendMedia(page, session, media);
  else await freshOpen(page, session);
  await generate(page);
  const dialog = draftDialog(page);
  await waitCandidates(dialog);
  const name = seriesName(caseId, extra);
  await chooseNewSeries(dialog, name);
  return { session, rows, dialog, slug: `${name}-001` };
}

/** 新しい作業で、画面上部の slug 欄に slug を入れて生成した下書き画面まで進める */
async function draftWithSlug(page, request, label, slug, { media = [] } = {}) {
  const session = await newSession(request, label);
  let rows = [];
  if (media.length) rows = await sendMedia(page, session, media);
  else await freshOpen(page, session);
  await headerSlug(page).fill(slug);
  await generate(page);
  const dialog = draftDialog(page);
  await expect(selectedSlug(dialog)).toHaveText(slug);
  return { session, rows, dialog };
}

const registerButton = dialog => dialog.getByRole("button", { name: "登録", exact: true });

// 第2段より前に登録した記事の代わり（登録履歴のない記事。カテゴリは「テスト」）
const LEGACY = {
  st19: `e2elegacy19${RUN}-001`,
  st20: `e2elegacy20${RUN}-001`,
  st38: `e2elegacy38${RUN}-001`,
  st47: `e2elegacy47${RUN}-001`,
};

test.describe("登録", () => {
  test.beforeAll(async () => {
    const { headsBefore } = await import("../support/stage2.mjs");
    if (!headsBefore()?.canCommit?.ok) return;
    await commitToTestBranch([
      { path: workFile(LEGACY.st19), content: legacyArticle(LEGACY.st19, { media: false }) },
      { path: workFile(LEGACY.st20), content: legacyArticle(LEGACY.st20) },
      { path: workFile(LEGACY.st38), content: legacyArticle(LEGACY.st38, { media: false }) },
      { path: workFile(LEGACY.st47), content: legacyArticle(LEGACY.st47) },
    ], "第2段より前に登録した記事の代わりの記事ファイル（テスト用）");
  });

  test.describe.serial("削除の制限", () => {
    let ctx;
    test("ST-01 記事に書いた画像・動画は削除できず、選択から外して登録し直すと削除できる", async ({ page, request }) => {
      requireCommit(test);
      const { session, rows, dialog, slug } = await newDraft(page, request, "ST-01", { media: ["photo-12.jpg", "photo-13.jpg", "video-3.mp4"] });
      const [a, b, v] = rows;
      await tapMedia(dialog, [0, 2, 1]); // A、V、B
      let r = await register(page);
      expect(r.closed, r.message).toBe(true);
      expect((await registrationOf(session.id)).media_ids.map(Number)).toEqual([a.id, v.id, b.id]);

      // 2. 拡大表示で A と V の「削除」
      for (const index of [0, 2]) {
        const viewer = await openFromPanel(page, index);
        await deleteFromViewer(page, viewer, true);
        await expect(viewer.getByText("記事に載せている写真・動画は削除できません")).toBeVisible();
        await viewer.getByRole("button", { name: "閉じる" }).click();
      }
      await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（3件）");
      expect((await sessionMedia(session.id)).map(m => m.id)).toEqual([a.id, b.id, v.id]);

      // 3. A と V の選択を外して登録し直す（写真・動画の一覧を閉じてから）
      await closePanel(page);
      await openDraft(page);
      const d2 = draftDialog(page);
      await tapMedia(d2, [0, 2]);
      expect(await pickerOrders(d2)).toEqual([null, 1, null]);
      r = await register(page, { answers: [true] });
      expect(r.closed, r.message).toBe(true);
      expect((await registrationOf(session.id)).media_ids.map(Number)).toEqual([b.id]);

      // 4. もう一度 A と V を削除
      let viewer = await openFromPanel(page, 0);
      await deleteFromViewer(page, viewer, true);
      await expect(viewer).toBeHidden();
      viewer = await openFromPanel(page, 1);
      await deleteFromViewer(page, viewer, true);
      await expect(viewer).toBeHidden();
      await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（1件）");
      expect((await sessionMedia(session.id)).map(m => m.id)).toEqual([b.id]);
      ctx = { session, b, slug };
    });

    test("ST-02 選択を全部外して登録し直すと、残りの画像も削除できる", async ({ page }) => {
      requireCommit(test);
      test.skip(!ctx, "ST-01 が通っていないため");
      await freshOpen(page, ctx.session);
      await openDraft(page);
      const dialog = draftDialog(page);
      await tapMedia(dialog, [0]);
      expect(await pickerOrders(dialog)).toEqual([null]);
      const r = await register(page, { answers: [true] });
      expect(r.closed, r.message).toBe(true);
      expect(r.confirms.join("\n")).toContain("空にします");
      expect((await registrationOf(ctx.session.id)).media_ids).toEqual([]);
      const viewer = await openFromPanel(page, 0);
      await deleteFromViewer(page, viewer, true);
      await expect(viewer).toBeHidden();
      await expect(mediaCountButton(page)).toHaveAccessibleName("写真・動画の一覧（0件）");
      expect(await sessionMedia(ctx.session.id)).toEqual([]);
    });
  });

  test("ST-12 登録の後は、下書き画面でも画面上部の欄でも、再読み込みの後も slug とログ種別を変えられず、セッションの値が記事と同じ", async ({ page, request }) => {
    requireCommit(test);
    const { session, slug } = await newDraft(page, request, "ST-12");
    const r = await register(page);
    expect(r.closed, r.message).toBe(true);
    for (const round of [1, 2]) {
      if (round === 2) { await page.reload(); await freshOpen(page, session); }
      // 1. 下書き画面
      await openDraft(page);
      const dialog = draftDialog(page);
      await expect(dialog.getByText("登録済みのため変えられません")).toBeVisible();
      await expect(dialog.getByText("登録済みのため変えられません").locator("..")).toContainText(slug);
      await expect(dialog.locator('input[name="series-candidate"]')).toHaveCount(0);
      await expect(dialog.getByRole("textbox", { name: "新しい系統の名前" })).toHaveCount(0);
      await expect(dialog.getByLabel("ログ種別")).toBeDisabled();
      await cancelDraft(page);
      // 2. 画面上部の欄（1280px）
      await expect(headerType(page)).toBeDisabled();
      await expect(headerSlug(page)).not.toBeEditable();
      await headerSlug(page).click();
      await page.keyboard.type("x");
      await expect(headerSlug(page)).toHaveValue(slug);
      await expect(headerType(page)).toHaveValue("work");
    }
    // 4. セッションの一覧の API
    const list = await (await request.get("/api/sessions")).json();
    const row = list.sessions.find(s => Number(s.id) === session.id);
    expect({ slug: row.slug, logType: row.log_type }).toEqual({ slug, logType: "work" });
    expect(await readFile(workFile(slug))).not.toBeNull();
  });

  test("ST-14 新しい記事を画像・動画を選ばずに登録でき、記事ファイルの media は空の配列", async ({ page, request }) => {
    requireCommit(test);
    const { slug } = await newDraft(page, request, "ST-14", { media: ["photo-14.jpg"] });
    const r = await register(page);
    expect(r.closed, r.message).toBe(true);
    expect(articleJson(await readFile(workFile(slug))).media).toEqual([]);
  });

  test.describe.serial("media の書き込みとコミットの中身", () => {
    let committed;
    test("ST-15 動画、画像、画像の順に選んで登録すると、記事ファイルの media がその順・種類で書かれ、caption は空", async ({ page, request }, testInfo) => {
      requireCommit(test);
      const { rows, dialog, slug } = await newDraft(page, request, "ST-15", { media: ["photo-15.jpg", "photo-16.jpg", "video-4.mp4"] });
      const [i1, i2, v] = rows;
      await tapMedia(dialog, [2, 0, 1]);
      const head = await testHead();
      const r = await register(page);
      expect(r.closed, r.message).toBe(true);
      const media = articleJson(await readFile(workFile(slug))).media;
      expect(media).toEqual([
        { type: "video", src: mediaSrc(v), caption: "" },
        { type: "image", src: mediaSrc(i1), caption: "" },
        { type: "image", src: mediaSrc(i2), caption: "" },
      ]);
      const commits = await commitsSince(head);
      expect(commits).toHaveLength(1);
      committed = { sha: commits[0].sha, slug, media };
      testInfo.annotations.push({ type: "partial", description: `手順1・2を確かめた（コミット ${commits[0].sha.slice(0, 7)}、${workFile(slug)}）。手順3（テスト用のブランチのサイトのプレビューで画像と動画が表示されること）は人が実施。` });
    });

    test("ST-37 ST-15 の登録のコミットで変わったファイルは記事ファイルと index.ts だけで1つのコミットに入り、media の URL は R2 の公開ドメインで開ける", async ({ request }, testInfo) => {
      requireCommit(test);
      test.skip(!committed, "ST-15 が通っていないため");
      const { files, parents } = await commitFilesChanged(committed.sha);
      expect(parents).toHaveLength(1);
      expect(files.map(f => f.filename).sort()).toEqual(["data/logs/index.ts", workFile(committed.slug)].sort());
      const base = env().NEXT_PUBLIC_MEDIA_BASE_URL.replace(/\/+$/, "");
      for (const item of committed.media) {
        expect(item.src).toMatch(/^\/media\/[0-9a-f-]{36}\.(jpg|mp4)$/);
        const response = await request.head(`${base}${item.src}`);
        expect(response.status(), item.src).toBe(200);
      }
      note(testInfo, `コミット ${committed.sha.slice(0, 7)}。記事ファイルの media の src はドメインを含まない（/media/<UUID>.<拡張子>。推測で決めたこと A-05）ため、サイトが前に付ける R2 の公開ドメイン（NEXT_PUBLIC_MEDIA_BASE_URL）と合わせて開けることを確かめた。`);
    });
  });

  test("ST-16 メイン画面に「メディアを追加」ボタンがなく、Drive を操作せずに画像つきの記事を登録できる", async ({ page, request }) => {
    requireCommit(test);
    const { rows, dialog, slug } = await newDraft(page, request, "ST-16", { media: ["photo-17.jpg"] });
    await expect(page.getByRole("button", { name: /メディアを追加/ })).toHaveCount(0);
    await expect(page.getByText("メディアを追加")).toHaveCount(0);
    await tapMedia(dialog, [0]);
    const r = await register(page);
    expect(r.closed, r.message).toBe(true);
    await expect(page.getByRole("button", { name: /メディアを追加/ })).toHaveCount(0);
    expect(articleJson(await readFile(workFile(slug))).media).toEqual([{ type: "image", src: mediaSrc(rows[0]), caption: "" }]);
  });

  test("ST-17 登録の後に下書きのタイトルと選択を直して登録し直すと、上書きの確認が出て、新しいコミットで記事に反映される", async ({ page, request }) => {
    requireCommit(test);
    const { rows, dialog, slug } = await newDraft(page, request, "ST-17", { media: ["photo-18.jpg", "photo-19.jpg"] });
    await tapMedia(dialog, [0]);
    let r = await register(page);
    expect(r.closed, r.message).toBe(true);
    await openDraft(page);
    const d2 = draftDialog(page);
    await titleInput(d2).fill("[E2E-PW] ST-17 直したタイトル");
    await tapMedia(d2, [0, 1]);
    const head = await testHead();
    r = await register(page, { answers: [true] });
    expect(r.confirms).toHaveLength(1);
    expect(r.confirms[0]).toContain(`${slug} の記事は登録先ブランチにすでにあります。上書きします。`);
    expect(r.closed, r.message).toBe(true);
    expect(await commitsSince(head)).toHaveLength(1);
    const article = articleJson(await readFile(workFile(slug)));
    expect(article.title).toBe("[E2E-PW] ST-17 直したタイトル");
    expect(article.media).toEqual([{ type: "image", src: mediaSrc(rows[1]), caption: "" }]);
  });

  test("ST-18 登録先ブランチで手で直した記事を登録し直すと、手直しが消える旨の確認が出て、キャンセルではコミットされず、実行すると下書きの内容になる", async ({ page, request }, testInfo) => {
    requireCommit(test);
    const { slug } = await newDraft(page, request, "ST-18");
    let r = await register(page);
    expect(r.closed, r.message).toBe(true);
    // 1. 登録先ブランチの記事ファイルを手で直す（GitHub の画面の代わりに API でコミット）
    const registered = await readFile(workFile(slug));
    await commitToTestBranch([{ path: workFile(slug), content: registered.replace('"title": ""', '"title": "[E2E-PW] GitHub で手直し"') }], `${slug} を手で直す（ST-18）`);
    note(testInfo, "手順1の手直しは、GitHub の画面の代わりに、同じ登録先ブランチへの API のコミットで行った。");
    // 2・3. 登録し直し → 確認でキャンセル
    await openDraft(page);
    let head = await testHead();
    r = await register(page, { answers: [false] });
    expect(r.confirms).toHaveLength(1);
    expect(r.confirms[0]).toContain("前回の登録の後に手で直されています。上書きすると、その直しは消えます。");
    expect(r.closed).toBe(false);
    expect(await testHead()).toBe(head);
    // 4. もう一度登録し、実行
    r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(await commitsSince(head)).toHaveLength(1);
    const after = await readFile(workFile(slug));
    expect(after).not.toContain("GitHub で手直し");
    expect(articleJson(after).title).toBe("");
  });

  test("ST-19 手で直していない記事と、Worktable で一度も登録していない記事では手直しの文言は出ず、後者は上書きの確認だけが出る", async ({ page, request }) => {
    requireCommit(test);
    // 1. Worktable で登録した、手で直していない記事
    const { slug } = await newDraft(page, request, "ST-19");
    let r = await register(page);
    expect(r.closed, r.message).toBe(true);
    await openDraft(page);
    r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(r.confirms).toHaveLength(1);
    expect(r.confirms[0]).not.toContain("手で直されています");
    // 2. Worktable で一度も登録していない記事と同じ slug
    await draftWithSlug(page, request, "ST-19-2", LEGACY.st19);
    r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(r.confirms).toEqual([`${LEGACY.st19} の記事は登録先ブランチにすでにあります。上書きします。\n\nよろしいですか？`]);
  });

  test("ST-20 Worktable から画像つきで登録したことのない記事は、画像を選ばなければ media が残り、選ぶと置き換えの確認のうえ置き換わる", async ({ page, request }) => {
    requireCommit(test);
    const legacyMedia = "/logs/test-001/img/IMG_1847.HEIC のコピー.jpg";
    const { rows } = await draftWithSlug(page, request, "ST-20", LEGACY.st20, { media: ["photo-20.jpg"] });
    let r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(r.confirms).toHaveLength(1);
    expect(r.confirms[0]).not.toContain("置き換えます");
    let content = await readFile(workFile(LEGACY.st20));
    expect(content).toContain(legacyMedia);
    // 2. 画像を選んで登録し直す
    await openDraft(page);
    await tapMedia(draftDialog(page), [0]);
    r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(r.confirms[0]).toContain("記事の今の写真・動画を、選んだものに置き換えます。");
    content = await readFile(workFile(LEGACY.st20));
    expect(content).not.toContain(legacyMedia);
    expect(articleJson(content).media).toEqual([{ type: "image", src: mediaSrc(rows[0]), caption: "" }]);
  });

  test("ST-21 Worktable から画像つきで登録した記事で選択を全部外して登録し直すと、確認のうえ media が空になる", async ({ page, request }) => {
    requireCommit(test);
    const { dialog, slug } = await newDraft(page, request, "ST-21", { media: ["photo-21.jpg"] });
    await tapMedia(dialog, [0]);
    let r = await register(page);
    expect(r.closed, r.message).toBe(true);
    expect(articleJson(await readFile(workFile(slug))).media).toHaveLength(1);
    await openDraft(page);
    await tapMedia(draftDialog(page), [0]);
    r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(r.confirms[0]).toContain("写真・動画の選択を全部外したので、記事の写真・動画を空にします。");
    expect(articleJson(await readFile(workFile(slug))).media).toEqual([]);
  });

  test.describe.serial("slug の重複", () => {
    let ctx;
    test("ST-34 別のセッションが登録した work の slug で、同じ work のまま登録しようとすると断られ、コミットされない", async ({ page, request }, testInfo) => {
      requireCommit(test);
      const free = (await readFile(workFile("stage2-dup-001"))) === null && (await readFile("data/logs/experience/stage2-dup-001.ts")) === null;
      const slug = free ? "stage2-dup-001" : `stage2dup${RUN}-001`;
      if (!free) note(testInfo, `登録先ブランチに前の実行の stage2-dup-001 があるため、slug は ${slug} にした`);
      const a = await draftWithSlug(page, request, "ST-34-A", slug);
      let r = await register(page);
      expect(r.closed, r.message).toBe(true);
      const b = await draftWithSlug(page, request, "ST-34-B", slug);
      const head = await testHead();
      r = await register(page);
      expect(r.closed).toBe(false);
      expect(r.message).toContain("この slug は別のセッションが登録しています");
      expect(await testHead()).toBe(head);
      expect(await registrationOf(b.session.id)).toBeNull();
      ctx = { a: a.session, b: b.session, slug };
    });

    test("ST-35 ログ種別を experience にしても断られてコミットされず、登録したセッション A は登録し直せる", async ({ page }) => {
      requireCommit(test);
      test.skip(!ctx, "ST-34 が通っていないため");
      await freshOpen(page, ctx.b);
      await openDraft(page);
      let dialog = draftDialog(page);
      await dialog.getByLabel("ログ種別").selectOption("experience");
      await expect(selectedSlug(dialog)).toHaveText(ctx.slug);
      let head = await testHead();
      let r = await register(page);
      expect(r.closed).toBe(false);
      expect(r.message).toContain("この slug は別のセッションが登録しています");
      expect(await testHead()).toBe(head);
      // 2. セッション A は登録し直せる
      await freshOpen(page, ctx.a);
      await openDraft(page);
      dialog = draftDialog(page);
      await titleInput(dialog).fill("[E2E-PW] ST-35 A の直し");
      head = await testHead();
      r = await register(page, { answers: [true] });
      expect(r.closed, r.message).toBe(true);
      expect(await commitsSince(head)).toHaveLength(1);
    });
  });

  test("ST-38 既存の記事と同じ slug で、直してから登録し上書きの確認でキャンセルすると、下書き画面は開いたままコミットされず、直しは保存されている", async ({ page, request }) => {
    requireCommit(test);
    const { session, dialog } = await draftWithSlug(page, request, "ST-38", LEGACY.st38);
    await titleInput(dialog).fill("[E2E-PW] ST-38 直したタイトル");
    const head = await testHead();
    const r = await register(page, { answers: [false] });
    expect(r.confirms).toHaveLength(1);
    expect(r.closed).toBe(false);
    await expect(dialog).toBeVisible();
    expect(await testHead()).toBe(head);
    expect(await cancelDraft(page)).toBeNull();
    await page.reload();
    await freshOpen(page, session);
    await openDraft(page);
    await expect(titleInput(draftDialog(page))).toHaveValue("[E2E-PW] ST-38 直したタイトル");
  });

  test("ST-39 ローカル版から登録すると登録先ブランチにコミットができ、PC のサイトのリポジトリのファイルは変わらない", async ({ page, request }, testInfo) => {
    requireCommit(test);
    const site = path.resolve(ROOT_DIR, "..", "mountain-book-dyeshop");
    const snapshot = () => {
      const git = args => spawnSync("git", ["-C", site, ...args], { encoding: "utf8" }).stdout;
      return { head: git(["rev-parse", "HEAD"]).trim(), status: git(["status", "--porcelain", "--untracked-files=all"]), logs: git(["ls-files", "-s", "data/logs"]) };
    };
    const before = snapshot();
    expect(before.head).toMatch(/^[0-9a-f]{40}$/);
    const { slug } = await newDraft(page, request, "ST-39");
    const head = await testHead();
    const r = await register(page);
    expect(r.closed, r.message).toBe(true);
    expect(await commitsSince(head)).toHaveLength(1);
    expect(snapshot()).toEqual(before);
    note(testInfo, `PC の ../mountain-book-dyeshop の HEAD・git status・data/logs のファイル一覧が登録の前後で同じ（${slug}）。`);
  });

  test("ST-47 第2段より前に登録した記事は、画像を選ばずに登録し直すと上書きの確認だけで media が残り、登録履歴ができ、手で直すと次は手直しの確認が出る", async ({ page, request }) => {
    requireCommit(test);
    const legacyMedia = "/logs/test-001/img/IMG_1847.HEIC のコピー.jpg";
    const { session } = await draftWithSlug(page, request, "ST-47", LEGACY.st47);
    let r = await register(page, { answers: [true] });
    expect(r.closed, r.message).toBe(true);
    expect(r.confirms).toEqual([`${LEGACY.st47} の記事は登録先ブランチにすでにあります。上書きします。\n\nよろしいですか？`]);
    const content = await readFile(workFile(LEGACY.st47));
    expect(content).toContain(legacyMedia);
    // 2. 登録履歴
    const reg = await registrationOf(session.id);
    expect(reg).toMatchObject({ slug: LEGACY.st47, log_type: "work", status: "done" });
    // 3. 手で直してから登録し直す
    await commitToTestBranch([{ path: workFile(LEGACY.st47), content: content.replace('"title": ""', '"title": "[E2E-PW] GitHub で手直し"') }], `${LEGACY.st47} を手で直す（ST-47）`);
    await openDraft(page);
    const head = await testHead();
    r = await register(page, { answers: [false] });
    expect(r.confirms[0]).toContain("前回の登録の後に手で直されています。");
    expect(await testHead()).toBe(head);
  });
});
