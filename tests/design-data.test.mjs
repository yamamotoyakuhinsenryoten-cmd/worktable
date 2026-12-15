import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDesign } from "../scripts/design/lib/load.mjs";
import { validateDesign } from "../scripts/design/lib/validate.mjs";
import { loadDbSchema } from "../scripts/design/lib/source.mjs";
import { diffSchema } from "../scripts/design/lib/schema-diff.mjs";
import { scanApiRoutes, scanEnvNames } from "../scripts/design/lib/code-scan.mjs";
import { diffCode } from "../scripts/design/lib/code-diff.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const designDir = join(root, "docs", "design");

test("real design is valid", () => {
  assert.deepEqual(validateDesign(loadDesign(designDir)), []);
});

test("table labels are glossary terms", () => {
  const design = loadDesign(designDir);
  const terms = new Set(design.glossary.map((t) => t.term));
  assert.deepEqual(
    design.tables.map((t) => t.label).filter((label) => !terms.has(label)),
    [],
  );
});

test("real design matches db schema", () => {
  const design = loadDesign(designDir);
  assert.deepEqual(diffSchema(design.tables, loadDbSchema(join(designDir, "source"))), []);
});

test("real design matches code", () => {
  const code = { routes: scanApiRoutes(join(root, "app")), envNames: scanEnvNames([join(root, "app"), join(root, "lib")]) };
  assert.deepEqual(diffCode(loadDesign(designDir), code), []);
});
