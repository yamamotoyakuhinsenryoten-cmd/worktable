import assert from "node:assert/strict";
import test from "node:test";
import { registerLog, RegistrationError, SlugTakenError } from "../lib/log-registration.ts";
import { SiteRepoConflictError, SiteRepoError } from "../lib/site-repo.ts";

const INDEX = 'import { aroha001 } from "./work/aroha-001";\n\nimport { Log } from "./types";\n\nexport const logs: Log[] = [\n  aroha001,\n];\n';
const draft = {
  slug: "aroha-003", type: "work", createdAt: "2026-12-19", title: "アロハ", category: "縫物",
  approach: "", result: "", details: [], insights: [], next: [], related: [],
};
const PATH = "data/logs/work/aroha-003.ts";

/** 登録先ブランチの偽物。conflicts の回数だけ、コミットを「途中で進んだ」として断る */
function fakeRepo({ files = {}, conflicts = 0, onConflict } = {}) {
  const state = { head: "h0", files: { "data/logs/index.ts": INDEX, ...files }, commits: [], conflicts };
  return {
    state,
    branch: "test/worktable-stage2",
    async readLogs() {
      return { headSha: state.head, files: Object.entries(state.files).map(([path, content]) => ({ path, content })) };
    },
    async commitFiles({ baseSha, files, message }) {
      if (state.conflicts > 0) {
        state.conflicts--;
        onConflict?.(state);
        throw new SiteRepoConflictError("moved", "update_ref", 422);
      }
      assert.equal(baseSha, state.head);
      for (const file of files) state.files[file.path] = file.content;
      state.head = `h${state.commits.length + 1}`;
      state.commits.push({ message, paths: files.map(file => file.path) });
      return state.head;
    },
  };
}

/** 登録履歴の偽物。slug の一意の制約も真似る */
function fakeStore({ rows = [], failFinish = false, failBegin = false } = {}) {
  const table = new Map(rows.map(row => [row.sessionId, { ...row }]));
  return {
    table,
    async getRegistration(sessionId) { return table.has(sessionId) ? { ...table.get(sessionId) } : null; },
    async findSessionBySlug(slug) { return [...table.values()].find(row => row.slug === slug)?.sessionId ?? null; },
    async beginPending({ sessionId, logType, slug, pendingFile, pendingMediaIds }) {
      if (failBegin) throw new Error("db down");
      if ([...table.values()].some(row => row.slug === slug && row.sessionId !== sessionId)) throw new SlugTakenError("taken");
      const row = table.get(sessionId) ?? { sessionId, fileContent: null, mediaIds: [], hasRegisteredMedia: false };
      table.set(sessionId, { ...row, logType, slug, status: "pending", pendingFile, pendingMediaIds });
    },
    async restore(sessionId, previous) {
      if (previous) table.set(sessionId, { ...previous }); else table.delete(sessionId);
    },
    async finish({ sessionId, fileContent, mediaIds, commitSha }) {
      if (failFinish) throw new Error("db down");
      const row = table.get(sessionId);
      table.set(sessionId, { ...row, status: "done", pendingFile: null, pendingMediaIds: null, fileContent, mediaIds, hasRegisteredMedia: row.hasRegisteredMedia || mediaIds.length > 0, commitSha });
    },
  };
}

const image = { id: 7, kind: "image", objectKey: "media/a.jpg" };

test("R-48/AC-42: a new article and index.ts go into one commit under data/logs only", async () => {
  const repo = fakeRepo();
  const store = fakeStore();
  const result = await registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store });
  assert.equal(result.status, "done");
  assert.equal(repo.state.commits.length, 1);
  assert.deepEqual(repo.state.commits[0].paths.sort(), ["data/logs/index.ts", PATH]);
  assert.ok(repo.state.files[PATH].includes('"src": "/media/a.jpg"'));
  assert.equal(store.table.get(1).status, "done");
  assert.deepEqual(store.table.get(1).mediaIds, [7]);
});

test("R-50: an existing article returns the confirmation and makes no commit", async () => {
  const repo = fakeRepo({ files: { [PATH]: "export const aroha003 = { media: [] };\n" } });
  const store = fakeStore();
  const result = await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store });
  assert.deepEqual(result, { status: "needs_confirmation", confirmations: ["overwrite"] });
  assert.equal(repo.state.commits.length, 0);
  assert.equal(store.table.size, 0);
});

test("AC-52: another session's slug is refused (same or different log type) and makes no commit", async () => {
  for (const logType of ["work", "experience"]) {
    const repo = fakeRepo();
    const store = fakeStore({ rows: [{ sessionId: 2, logType, slug: "aroha-003", status: "done", pendingFile: null, pendingMediaIds: null, fileContent: "x", mediaIds: [], hasRegisteredMedia: false }] });
    await assert.rejects(registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store }), error => error instanceof RegistrationError && error.code === "slug_taken");
    assert.equal(repo.state.commits.length, 0);
  }
});

test("AC-52: when the DB refuses the slug at the last moment, nothing is committed", async () => {
  const repo = fakeRepo();
  const store = fakeStore();
  store.beginPending = async () => { throw new SlugTakenError("taken"); };
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store }), error => error.code === "slug_taken");
  assert.equal(repo.state.commits.length, 0);
});

test("R-27: a registered session cannot change its slug or log type", async () => {
  const repo = fakeRepo();
  const store = fakeStore({ rows: [{ sessionId: 1, logType: "work", slug: "aroha-002", status: "done", pendingFile: null, pendingMediaIds: null, fileContent: "x", mediaIds: [], hasRegisteredMedia: false }] });
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store }), error => error.code === "locked");
});

test("AC-51: a failure before the commit leaves the branch and the registration as they were", async () => {
  const repo = fakeRepo();
  repo.commitFiles = async () => { throw new SiteRepoError("GitHub のトークンが無効です", "create_commit", 401); };
  const store = fakeStore();
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.status === 502);
  assert.equal(store.table.size, 0);
  assert.equal(repo.state.files[PATH], undefined);
});

test("AC-51: a failure saving the planned media stops before the commit", async () => {
  const repo = fakeRepo();
  const store = fakeStore({ failBegin: true });
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.stage === "begin_pending");
  assert.equal(repo.state.commits.length, 0);
});

test("AC-51: a failure after the commit keeps the commit and pending media, and pressing again finishes without a new commit", async () => {
  const repo = fakeRepo();
  const store = fakeStore({ failFinish: true });
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.code === "finish_failed");
  assert.equal(repo.state.commits.length, 1);
  assert.equal(store.table.get(1).status, "pending");
  assert.deepEqual(store.table.get(1).pendingMediaIds, [7]);

  // DB が直った後に、もう一度「登録」を押す
  const retryStore = fakeStore({ rows: [...store.table.values()] });
  const result = await registerLog({ sessionId: 1, draft, selected: [image], confirmed: ["overwrite"] }, { repo, store: retryStore });
  assert.equal(result.status, "done");
  assert.equal(result.committed, false);
  assert.equal(repo.state.commits.length, 1);
  assert.equal(retryStore.table.get(1).status, "done");
  assert.deepEqual(retryStore.table.get(1).mediaIds, [7]);
});

test("AC-62: when the branch moves, it re-reads and retries once, keeping the other change", async () => {
  const repo = fakeRepo({
    conflicts: 1,
    onConflict: state => { state.files["data/logs/work/other-001.ts"] = "other"; state.head = "h-other"; },
  });
  const store = fakeStore();
  const result = await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store });
  assert.equal(result.status, "done");
  assert.equal(repo.state.commits.length, 1);
  assert.equal(repo.state.files["data/logs/work/other-001.ts"], "other");
  assert.ok(repo.state.files[PATH]);
});

test("AC-62: when the retry would need a new confirmation, it stops without a commit", async () => {
  const repo = fakeRepo({
    conflicts: 1,
    // 間に、同じ記事ファイルが別のコミットで作られた
    onConflict: state => { state.files[PATH] = "export const aroha003 = { media: [] };\n"; state.head = "h-other"; },
  });
  const store = fakeStore();
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store }), error => error.code === "changed");
  assert.equal(repo.state.commits.length, 0);
  assert.equal(store.table.size, 0);
});

test("AC-62: when the retry also fails, it reports a failure and a later press succeeds", async () => {
  const repo = fakeRepo({ conflicts: 2, onConflict: state => { state.head = `${state.head}x`; } });
  const store = fakeStore();
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store }), error => error.code === "conflict");
  assert.equal(repo.state.commits.length, 0);
  assert.equal(store.table.size, 0);
  const result = await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store });
  assert.equal(result.status, "done");
});

test("R-33: re-registering after a manual edit on the branch asks for the manual-edit confirmation", async () => {
  const repo = fakeRepo();
  const store = fakeStore();
  await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store });
  repo.state.files[PATH] = repo.state.files[PATH].replace("アロハ", "アロハ（手直し）");
  const result = await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo, store });
  assert.deepEqual(result, { status: "needs_confirmation", confirmations: ["overwrite", "manual_edit"] });
  const done = await registerLog({ sessionId: 1, draft, selected: [], confirmed: ["overwrite", "manual_edit"] }, { repo, store });
  assert.equal(done.status, "done");
  assert.equal(repo.state.commits.length, 2);
});

test("review #2: when the branch update gives no answer, the pending row is kept and pressing again finishes", async () => {
  for (const committed of [true, false]) {
    const repo = fakeRepo();
    const commit = repo.commitFiles;
    repo.commitFiles = async input => {
      if (committed) await commit(input); // GitHub 側では進んだ
      throw new SiteRepoError("GitHub に接続できませんでした", "update_ref", undefined, true);
    };
    const store = fakeStore();
    await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.code === "uncertain");
    assert.equal(store.table.get(1).status, "pending", "the slug and media stay locked");

    repo.commitFiles = commit;
    const result = await registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store });
    assert.equal(result.status, "done");
    assert.equal(result.committed, !committed);
    assert.equal(repo.state.commits.length, 1);
    assert.equal(store.table.get(1).status, "done");
  }
});

test("review #2: a definite 4xx at the branch update still restores the registration", async () => {
  const repo = fakeRepo();
  repo.commitFiles = async () => { throw new SiteRepoError("GitHub に断られました（権限か回数の上限）", "update_ref", 403); };
  const store = fakeStore();
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.status === 502);
  assert.equal(store.table.size, 0);
});

test("review #3: after finishing a stopped registration, a changed draft goes on to a normal registration", async () => {
  const repo = fakeRepo();
  const store = fakeStore({ failFinish: true });
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.code === "finish_failed");

  const retryStore = fakeStore({ rows: [...store.table.values()] });
  const edited = { ...draft, title: "直したタイトル" };
  const first = await registerLog({ sessionId: 1, draft: edited, selected: [], confirmed: [] }, { repo, store: retryStore });
  assert.deepEqual(first, { status: "needs_confirmation", confirmations: ["overwrite", "media_clear"] });
  assert.equal(retryStore.table.get(1).status, "done", "the stopped registration is finished first");
  assert.equal(repo.state.commits.length, 1);

  const result = await registerLog({ sessionId: 1, draft: edited, selected: [], confirmed: ["overwrite", "media_clear"] }, { repo, store: retryStore });
  assert.equal(result.committed, true);
  assert.equal(repo.state.commits.length, 2);
  assert.ok(repo.state.files[PATH].includes("直したタイトル"));
});

test("review #9: failures carry the GitHub HTTP status and the DB error code for the server log", async () => {
  const { dbErrorCode } = await import("../lib/log-registration.ts");
  const repo = fakeRepo();
  repo.commitFiles = async () => { throw new SiteRepoError("GitHub のトークンが無効です", "create_commit", 401); };
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store: fakeStore() }), error => error.githubStatus === 401 && error.dbCode === undefined);

  const store = fakeStore();
  store.beginPending = async () => { throw Object.assign(new Error("permission denied for table log_registrations"), { code: "42501" }); };
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo: fakeRepo(), store }), error => error.dbCode === "42501" && !error.message.includes("permission"));

  assert.equal(dbErrorCode({ code: "secret value" }), undefined);
  assert.equal(dbErrorCode(null), undefined);
});

test("ST-32/AC-51: a failure saving the planned media shows a message, leaves branch and registration as before, and a later press registers", async () => {
  const repo = fakeRepo();
  const store = fakeStore({ failBegin: true });
  await assert.rejects(
    registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }),
    error => error.stage === "begin_pending" && error.status === 500 && error.message.includes("登録履歴を保存できませんでした"),
  );
  assert.equal(repo.state.commits.length, 0);
  assert.equal(repo.state.files[PATH], undefined);
  assert.equal(store.table.size, 0, "the registration stays as before (none)");

  // 復旧してもう一度「登録」
  const result = await registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store: fakeStore() });
  assert.equal(result.status, "done");
  assert.equal(result.committed, true);
  assert.equal(repo.state.commits.length, 1);
});

test("ST-33/AC-51: while the registration is pending after a finish failure, the slug and log type cannot change", async () => {
  const repo = fakeRepo();
  const store = fakeStore({ failFinish: true });
  await assert.rejects(registerLog({ sessionId: 1, draft, selected: [image], confirmed: [] }, { repo, store }), error => error.code === "finish_failed" && error.message.includes("もう一度「登録」を押すと仕上げます"));
  const pending = store.table.get(1);
  assert.equal(pending.status, "pending");
  assert.deepEqual(pending.pendingMediaIds, [7], "the written media stay locked against deletion");

  const retryStore = fakeStore({ rows: [pending] });
  for (const changed of [{ ...draft, slug: "aroha-004" }, { ...draft, type: "experience", category: "コーヒー店" }]) {
    await assert.rejects(registerLog({ sessionId: 1, draft: changed, selected: [image], confirmed: ["overwrite"] }, { repo, store: retryStore }), error => error.code === "locked" && error.status === 409);
  }
  assert.equal(repo.state.commits.length, 1);
  assert.equal(retryStore.table.get(1).status, "pending");
});
