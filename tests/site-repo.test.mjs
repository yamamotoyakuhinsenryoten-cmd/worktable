import assert from "node:assert/strict";
import test from "node:test";
import { createSiteRepo, siteRepoFromEnv, SiteRepoConflictError, SiteRepoError } from "../lib/site-repo.ts";

const TOKEN = "github_pat_secret_value";

/** GitHub の API の偽物。呼ばれたものを記録し、routes の答えを返す */
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    const key = `${init?.method ?? "GET"} ${url.replace("https://api.github.com", "")}`;
    calls.push({ key, init, body: init?.body ? JSON.parse(init.body) : undefined });
    const route = routes.find(([pattern]) => key.startsWith(pattern));
    if (!route) return new Response("{}", { status: 404 });
    const [status, body] = route[1];
    return new Response(JSON.stringify(body), { status });
  };
  return { impl, calls };
}

test("NF-17: no branch or token in the environment is an error (main is not used instead)", () => {
  assert.throws(() => siteRepoFromEnv({ SITE_GITHUB_TOKEN: TOKEN }), /SITE_GITHUB_BRANCH/);
  assert.throws(() => siteRepoFromEnv({ SITE_GITHUB_BRANCH: "main" }), /SITE_GITHUB_TOKEN/);
  assert.equal(siteRepoFromEnv({ SITE_GITHUB_TOKEN: TOKEN, SITE_GITHUB_BRANCH: " test/x " }).branch, "test/x");
});

test("readLogs reads the files of the head commit of the branch", async () => {
  const { impl, calls } = fakeFetch([
    ["GET /repos/yamamotoyakuhinsenryoten-cmd/mountain-book-dyeshop/git/ref/heads/test/x", [200, { object: { sha: "abc" } }]],
    ["POST /graphql", [200, { data: { repository: {
      work: { entries: [{ name: "aroha-001.ts", object: { text: "a" } }, { name: "img", object: {} }] },
      experience: { entries: [] },
      development: null,
      index: { text: "index" },
    } } }]],
  ]);
  const repo = createSiteRepo({ token: TOKEN, branch: "test/x", fetch: impl });
  const snapshot = await repo.readLogs();
  assert.equal(snapshot.headSha, "abc");
  assert.deepEqual(snapshot.files, [{ path: "data/logs/work/aroha-001.ts", content: "a" }, { path: "data/logs/index.ts", content: "index" }]);
  assert.match(calls[1].body.query, /abc:data\/logs\/work/);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${TOKEN}`);
});

const commitRoutes = (refStatus) => [
  ["GET /repos/yamamotoyakuhinsenryoten-cmd/mountain-book-dyeshop/git/commits/base", [200, { tree: { sha: "tree0" } }]],
  ["POST /repos/yamamotoyakuhinsenryoten-cmd/mountain-book-dyeshop/git/trees", [201, { sha: "tree1" }]],
  ["POST /repos/yamamotoyakuhinsenryoten-cmd/mountain-book-dyeshop/git/commits", [201, { sha: "new" }]],
  ["PATCH /repos/yamamotoyakuhinsenryoten-cmd/mountain-book-dyeshop/git/refs/heads/test/x", [refStatus, refStatus === 200 ? { object: { sha: "new" } } : { message: "Update is not a fast forward" }]],
];

test("R-48: commitFiles writes all files in one commit and moves the branch without force", async () => {
  const { impl, calls } = fakeFetch(commitRoutes(200));
  const repo = createSiteRepo({ token: TOKEN, branch: "test/x", fetch: impl });
  const sha = await repo.commitFiles({ baseSha: "base", files: [{ path: "data/logs/work/a-001.ts", content: "a" }, { path: "data/logs/index.ts", content: "i" }], message: "m" });
  assert.equal(sha, "new");
  const tree = calls.find(call => call.key.includes("/git/trees"));
  assert.deepEqual(tree.body.tree.map(item => item.path), ["data/logs/work/a-001.ts", "data/logs/index.ts"]);
  assert.equal(tree.body.base_tree, "tree0");
  const commit = calls.find(call => call.key.startsWith("POST") && call.key.includes("/git/commits"));
  assert.deepEqual(commit.body.parents, ["base"]);
  const ref = calls.find(call => call.key.startsWith("PATCH"));
  assert.equal(ref.body.force, false);
});

test("R-49: a branch that moved is reported as a conflict", async () => {
  const { impl } = fakeFetch(commitRoutes(422));
  const repo = createSiteRepo({ token: TOKEN, branch: "test/x", fetch: impl });
  await assert.rejects(repo.commitFiles({ baseSha: "base", files: [], message: "m" }), SiteRepoConflictError);
});

test("NF-12/AC-63: errors never contain the token", async () => {
  const { impl } = fakeFetch([["GET", [401, { message: `Bad credentials ${TOKEN}` }]]]);
  const repo = createSiteRepo({ token: TOKEN, branch: "test/x", fetch: impl });
  const error = await repo.readLogs().catch(error => error);
  assert.ok(error instanceof SiteRepoError);
  assert.equal(error.status, 401);
  assert.ok(!error.message.includes(TOKEN));
  assert.ok(!JSON.stringify({ ...error, message: error.message }).includes(TOKEN));

  const offline = createSiteRepo({ token: TOKEN, branch: "test/x", fetch: async () => { throw new Error(`fetch failed ${TOKEN}`); } });
  const networkError = await offline.readLogs().catch(error => error);
  assert.ok(!networkError.message.includes(TOKEN));
});
