// ST-41〜ST-43（AC-62、R-49）: 登録のやり直しを、GitHub の API の応答を模した fetch で確かめる単体テスト。
// 登録の流れ（registerLog）と、GitHub の読み書き（createSiteRepo）は本物を使い、GitHub と DB（登録履歴）だけを偽物にする。
// トークンは架空の値。
import assert from "node:assert/strict";
import test from "node:test";
import { registerLog, RegistrationError, SlugTakenError } from "../../lib/log-registration.ts";
import { createSiteRepo } from "../../lib/site-repo.ts";

const BRANCH = "test/worktable-stage2";
const INDEX = 'import { aroha001 } from "./work/aroha-001";\n\nimport { Log } from "./types";\n\nexport const logs: Log[] = [\n  aroha001,\n];\n';
const PATH = "data/logs/work/e2eunit-001.ts";
const draft = {
  slug: "e2eunit-001", type: "work", createdAt: "2026-12-19", title: "[E2E] 単体テスト", category: "縫物",
  approach: "", result: "", details: [], insights: [], next: [], related: [],
};

/**
 * GitHub の API の偽物。ブランチの先頭とファイルを持ち、ref の更新（PATCH）を数える。
 * beforeUpdate(n) が "conflict" を返すと、その回の ref の更新を 422（fast-forward でない）で断る。
 */
function fakeGitHub({ files = {}, beforeUpdate = () => "ok" } = {}) {
  const state = { head: "c0", commits: { c0: { files: { "data/logs/index.ts": INDEX, ...files } } }, trees: {}, updates: 0, commitPosts: 0, n: 0 };
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const filesAt = sha => state.commits[sha].files;
  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : null;
    if (method === "GET" && u.pathname.endsWith(`/git/ref/heads/${encodeURI(BRANCH)}`)) return json(200, { object: { sha: state.head } });
    if (method === "POST" && u.pathname === "/graphql") {
      const sha = /object\(expression: "([^:]+):/.exec(body.query)[1];
      const all = filesAt(sha);
      const dir = d => ({ entries: Object.entries(all).filter(([p]) => p.startsWith(`data/logs/${d}/`)).map(([p, text]) => ({ name: p.split("/").pop(), object: { text } })) });
      return json(200, { data: { repository: { work: dir("work"), experience: dir("experience"), development: dir("development"), index: { text: all["data/logs/index.ts"] } } } });
    }
    const commitGet = /\/git\/commits\/([^/]+)$/.exec(u.pathname);
    if (method === "GET" && commitGet) return json(200, { sha: commitGet[1], tree: { sha: `tree-of-${commitGet[1]}` } });
    if (method === "POST" && u.pathname.endsWith("/git/trees")) {
      const sha = `t${++state.n}`;
      const base = body.base_tree.replace("tree-of-", "");
      state.trees[sha] = { ...filesAt(base) };
      for (const f of body.tree) state.trees[sha][f.path] = f.content;
      return json(201, { sha });
    }
    if (method === "POST" && u.pathname.endsWith("/git/commits")) {
      state.commitPosts++;
      const sha = `c${++state.n}`;
      state.commits[sha] = { files: state.trees[body.tree], parent: body.parents[0] };
      return json(201, { sha });
    }
    if (method === "PATCH" && u.pathname.endsWith(`/git/refs/heads/${encodeURI(BRANCH)}`)) {
      state.updates++;
      if (beforeUpdate(state.updates, state) === "conflict" || state.commits[body.sha].parent !== state.head) {
        return json(422, { message: "Update is not a fast forward" });
      }
      state.head = body.sha;
      return json(200, { object: { sha: body.sha } });
    }
    return json(404, { message: "Not Found" });
  }
  /** 別のコミットでブランチを進める（間に入った変更） */
  function pushOther(changes) {
    const sha = `c${++state.n}`;
    state.commits[sha] = { files: { ...filesAt(state.head), ...changes }, parent: state.head };
    state.head = sha;
  }
  return { state, fetchImpl, pushOther, files: () => filesAt(state.head) };
}

/** 登録履歴の偽物（slug の一意の制約も真似る） */
function fakeStore() {
  const table = new Map();
  return {
    table,
    async getRegistration(id) { return table.has(id) ? { ...table.get(id) } : null; },
    async findSessionBySlug(slug) { return [...table.values()].find(r => r.slug === slug)?.sessionId ?? null; },
    async beginPending({ sessionId, logType, slug, pendingFile, pendingMediaIds }) {
      if ([...table.values()].some(r => r.slug === slug && r.sessionId !== sessionId)) throw new SlugTakenError("taken");
      const row = table.get(sessionId) ?? { sessionId, fileContent: null, mediaIds: [], hasRegisteredMedia: false };
      table.set(sessionId, { ...row, logType, slug, status: "pending", pendingFile, pendingMediaIds });
    },
    async restore(id, previous) { if (previous) table.set(id, { ...previous }); else table.delete(id); },
    async finish({ sessionId, fileContent, mediaIds, commitSha }) {
      const row = table.get(sessionId);
      table.set(sessionId, { ...row, status: "done", pendingFile: null, pendingMediaIds: null, fileContent, mediaIds, hasRegisteredMedia: row.hasRegisteredMedia || mediaIds.length > 0, commitSha });
    },
  };
}

const repoOf = gh => createSiteRepo({ token: "e2e-fake-token", branch: BRANCH, fetch: gh.fetchImpl });

test("ST-41: 1回目のコミットで登録先ブランチが進んでいたら、最新を読み直して1回だけやり直す（間に入った変更も残る）", async () => {
  const gh = fakeGitHub({ beforeUpdate: (n, state) => { if (n === 1) { gh.pushOther({ "data/logs/work/other-001.ts": "other" }); } return "ok"; } });
  const store = fakeStore();
  const result = await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo: repoOf(gh), store });
  assert.equal(result.status, "done");
  assert.equal(gh.state.updates, 2);
  assert.equal(gh.files()["data/logs/work/other-001.ts"], "other");
  assert.ok(gh.files()[PATH]);
  assert.equal(store.table.get(1).status, "done");
});

test("ST-41/ST-42: 2回目も失敗すると失敗を返し（3回目は試さない）、コミットはなく、その後の登録でコミットと登録履歴ができる", async () => {
  let moves = 2;
  const gh = fakeGitHub({ beforeUpdate: () => { if (moves > 0) { moves--; gh.pushOther({}); } return "ok"; } });
  const store = fakeStore();
  const before = gh.state.head;
  await assert.rejects(
    registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo: repoOf(gh), store }),
    error => error instanceof RegistrationError && error.code === "conflict" && error.status === 409
      && error.message === "登録先ブランチが続けて変わったため、登録できませんでした。もう一度「登録」を押してください",
  );
  assert.equal(gh.state.updates, 2, "ref の更新は2回だけ（3回目は試さない）");
  assert.equal(gh.files()[PATH], undefined, "記事ファイルはコミットされていない");
  assert.notEqual(gh.state.head, before); // 間に入った2つのコミットだけ
  assert.equal(store.table.size, 0, "登録履歴は登録前のまま");

  const result = await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo: repoOf(gh), store });
  assert.equal(result.status, "done");
  assert.equal(result.committed, true);
  assert.ok(gh.files()[PATH]);
  assert.equal(store.table.get(1).status, "done");
});

test("ST-43: 読み直した登録先ブランチで、記事ファイルが前回の登録と違う（手直しされた）ときは、2回目のコミットをせずに失敗を返す", async () => {
  const gh = fakeGitHub();
  const store = fakeStore();
  await registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo: repoOf(gh), store });
  const registered = gh.files()[PATH];
  let first = true;
  gh.state.updates = 0;
  const posts = gh.state.commitPosts;
  // 登録し直しの1回目のコミットの最中に、記事ファイルが手で直された
  const gh2 = gh;
  const original = gh2.fetchImpl;
  gh2.fetchImpl = async (url, init = {}) => {
    if ((init.method ?? "GET") === "PATCH" && first) { first = false; gh2.pushOther({ [PATH]: registered.replace("単体テスト", "単体テスト（手直し）") }); }
    return original(url, init);
  };
  await assert.rejects(
    registerLog({ sessionId: 1, draft: { ...draft, title: "[E2E] 単体テスト2" }, selected: [], confirmed: ["overwrite"] }, { repo: repoOf(gh2), store }),
    error => error instanceof RegistrationError && error.code === "changed",
  );
  assert.equal(gh.state.updates, 1, "ref の更新は1回だけ");
  assert.equal(gh.state.commitPosts - posts, 1, "2回目のコミットは作っていない");
  assert.match(gh.files()[PATH], /手直し/);
  assert.equal(store.table.get(1).status, "done", "登録履歴は前の登録のまま");
});

test("ST-43: 読み直したとき、別のセッションの登録履歴が同じ slug で入っていたら、2回目のコミットをせずに失敗を返す", async () => {
  const store = fakeStore();
  const gh = fakeGitHub({ beforeUpdate: n => {
    if (n === 1) {
      gh.pushOther({});
      store.table.set(2, { sessionId: 2, logType: "work", slug: draft.slug, status: "pending", pendingFile: "x", pendingMediaIds: [], fileContent: null, mediaIds: [], hasRegisteredMedia: false });
    }
    return "ok";
  } });
  // 1回目の確かめのときは、まだ別のセッションの登録はない
  await assert.rejects(
    registerLog({ sessionId: 1, draft, selected: [], confirmed: [] }, { repo: repoOf(gh), store }),
    error => error instanceof RegistrationError && error.code === "slug_taken",
  );
  assert.equal(gh.state.updates, 1, "ref の更新は1回だけ");
  assert.equal(gh.state.commitPosts, 1, "2回目のコミットは作っていない");
  assert.equal(gh.files()[PATH], undefined);
  assert.equal(store.table.has(1), false, "このセッションの登録履歴は登録前のまま");
});
