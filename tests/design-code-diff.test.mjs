import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanApiRoutes, scanEnvNames } from "../scripts/design/lib/code-scan.mjs";
import { diffCode } from "../scripts/design/lib/code-diff.mjs";

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "design-code-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

test("scans dynamic routes and const exports", () => {
  const root = tree({
    "app/api/sessions/route.ts": "export async function GET() {}\nexport async function POST(req: Request) {}\n",
    "app/api/sessions/[id]/route.ts": "export const GET = async () => {};\nexport function PATCH() {}\n",
    "app/api/media/uploads/[id]/complete/route.ts": "export async function POST() {}\n",
    "app/api/helpers.ts": "export async function GET() {}\n",
    "app/api/x/route.ts": "// export async function DELETE() {}\nasync function PUT() {}\nexport const config = {};\n",
  });
  const routes = scanApiRoutes(join(root, "app"));
  assert.deepEqual(routes, [
    { path: "/api/media/uploads/[id]/complete", method: "POST" },
    { path: "/api/sessions", method: "GET" },
    { path: "/api/sessions", method: "POST" },
    { path: "/api/sessions/[id]", method: "GET" },
    { path: "/api/sessions/[id]", method: "PATCH" },
  ]);
});

test("scans env names once and skips NODE_ENV", () => {
  const root = tree({
    "lib/a.ts": "const a = process.env.OPENAI_API_KEY;\nconst b = process.env.OPENAI_API_KEY ?? '';\nif (process.env.NODE_ENV === 'production') {}\n",
    "app/b.tsx": "const url = process.env.NEXT_PUBLIC_MEDIA_BASE_URL;\n",
    "app/c.js": "process.env.NOT_SCANNED;\n",
    "lib/d.ts": "const r2 = process.env.R2_ACCOUNT_ID;\n",
  });
  assert.deepEqual(scanEnvNames([join(root, "app"), join(root, "lib")]), ["NEXT_PUBLIC_MEDIA_BASE_URL", "OPENAI_API_KEY", "R2_ACCOUNT_ID"]);
});

function design() {
  return {
    apis: [
      { path: "/api/sessions", method: "GET" },
      { path: "/api/sessions/[id]", method: "PATCH" },
    ],
    interfaces: [{ id: "openai", env: ["OPENAI_API_KEY"] }, { id: "drive" }],
    otherEnv: [{ name: "DATABASE_URL", purpose: "DB" }],
  };
}

const agreeing = {
  routes: [
    { path: "/api/sessions", method: "GET" },
    { path: "/api/sessions/[id]", method: "PATCH" },
  ],
  envNames: ["DATABASE_URL", "OPENAI_API_KEY"],
};

test("matches when code and yaml agree", () => {
  assert.deepEqual(diffCode(design(), agreeing), []);
});

test("reports api missing from yaml and yaml-only api", () => {
  const code = { ...agreeing, routes: [...agreeing.routes.slice(0, 1), { path: "/api/chat", method: "POST" }] };
  const lines = diffCode(design(), code);
  assert.ok(lines.some((l) => l.includes("POST /api/chat") && l.includes("apis.yaml にない")), lines.join("\n"));
  assert.ok(lines.some((l) => l.includes("PATCH /api/sessions/[id]") && l.includes("コードにない")), lines.join("\n"));
  assert.equal(lines.length, 2, lines.join("\n"));
});

test("reports env missing from yaml and yaml-only env", () => {
  const code = { ...agreeing, envNames: ["OPENAI_API_KEY", "R2_BUCKET_NAME"] };
  const lines = diffCode(design(), code);
  assert.ok(lines.some((l) => l.includes("R2_BUCKET_NAME") && l.includes("interfaces.yaml")), lines.join("\n"));
  assert.ok(lines.some((l) => l.includes("DATABASE_URL") && l.includes("コードで使われていない")), lines.join("\n"));
  assert.equal(lines.length, 2, lines.join("\n"));
});
