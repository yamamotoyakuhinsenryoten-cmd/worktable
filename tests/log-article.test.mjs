import assert from "node:assert/strict";
import test from "node:test";
import {
  addToIndex,
  buildArticleFile,
  checkRegistration,
  findMediaArray,
  mediaSrc,
  readMediaLiteral,
} from "../lib/log-article.ts";

const draft = {
  slug: "aroha-003", type: "work", createdAt: "2026-12-19", title: "アロハ", category: "縫物",
  approach: "", result: "", details: [], insights: [], next: [], related: [],
};

test("R-30: media are written in the chosen order with an empty caption", () => {
  const file = buildArticleFile(draft, { mode: "write", items: [
    { type: "video", src: mediaSrc("media/b.mp4") },
    { type: "image", src: mediaSrc("media/a.jpg") },
  ] });
  assert.match(file, /^import type \{ Log \} from "\.\.\/types";/);
  assert.match(file, /export const aroha003 = /);
  const literal = readMediaLiteral(file);
  assert.deepEqual(JSON.parse(literal), [
    { type: "video", src: "/media/b.mp4", caption: "" },
    { type: "image", src: "/media/a.jpg", caption: "" },
  ]);
});

test("R-29: an article without media has an empty media array", () => {
  assert.deepEqual(JSON.parse(readMediaLiteral(buildArticleFile(draft, { mode: "write", items: [] }))), []);
});

test("R-34: keeping the current media copies the existing array as it is", () => {
  const current = 'export const aroha001 = {\n  media: [\n    { type: "image", src: "/logs/aroha-001/IMG.jpg", caption: "a [b]" },\n  ],\n};';
  const literal = readMediaLiteral(current);
  const file = buildArticleFile(draft, { mode: "keep", literal });
  assert.ok(file.includes('src: "/logs/aroha-001/IMG.jpg", caption: "a [b]"'));
});

test("findMediaArray skips brackets inside strings", () => {
  const code = '{ "media": [{ "caption": "]" }, [1]], "x": 1 }';
  const range = findMediaArray(code);
  assert.equal(code.slice(range.start, range.end), '[{ "caption": "]" }, [1]]');
});

test("addToIndex adds the import and the array entry once", () => {
  const index = 'import { aroha001 } from "./work/aroha-001";\n\nimport { Log } from "./types";\n\nexport const logs: Log[] = [\n  aroha001,\n];\n';
  const added = addToIndex(index, "work", "aroha-003");
  assert.ok(added.changed);
  assert.ok(added.content.includes('import { aroha003 } from "./work/aroha-003";'));
  assert.ok(added.content.includes("  aroha001,\n  aroha003,\n];"));
  assert.deepEqual(addToIndex(added.content, "work", "aroha-003"), { content: added.content, changed: false });
});

test("a new article needs no confirmation", () => {
  const result = checkRegistration({ currentFile: null, registeredFile: null, hasRegisteredMedia: false, selected: [] });
  assert.deepEqual(result.confirmations, []);
  assert.deepEqual(result.plan, { mode: "write", items: [] });
});

const withMedia = 'export const x = {\n  "media": [\n    { "type": "image", "src": "/logs/x/1.jpg" }\n  ]\n};\n';
const noMedia = 'export const x = {\n  "media": []\n};\n';
const image = { type: "image", src: "/media/a.jpg" };

test("R-33/NF-15: an article never registered from Worktable gets only the overwrite confirmation", () => {
  const result = checkRegistration({ currentFile: withMedia, registeredFile: null, hasRegisteredMedia: false, selected: [] });
  assert.deepEqual(result.confirmations, ["overwrite"]);
});

test("R-33: a manually edited article adds the manual-edit confirmation", () => {
  const result = checkRegistration({ currentFile: noMedia.replace("[]", "[ ]"), registeredFile: noMedia, hasRegisteredMedia: false, selected: [] });
  assert.deepEqual(result.confirmations, ["overwrite", "manual_edit"]);
});

test("R-33: line endings alone are not a manual edit", () => {
  const result = checkRegistration({ currentFile: noMedia.replace(/\n/g, "\r\n"), registeredFile: noMedia, hasRegisteredMedia: false, selected: [] });
  assert.deepEqual(result.confirmations, ["overwrite"]);
});

test("R-34: no media from Worktable yet and none chosen keeps the current media", () => {
  const result = checkRegistration({ currentFile: withMedia, registeredFile: null, hasRegisteredMedia: false, selected: [] });
  assert.equal(result.plan.mode, "keep");
});

test("R-34: no media from Worktable yet and some chosen asks before replacing", () => {
  const result = checkRegistration({ currentFile: withMedia, registeredFile: null, hasRegisteredMedia: false, selected: [image] });
  assert.deepEqual(result.confirmations, ["overwrite", "media_replace"]);
  assert.deepEqual(result.plan, { mode: "write", items: [image] });
});

test("R-34: media registered before and all removed asks before clearing", () => {
  const result = checkRegistration({ currentFile: withMedia, registeredFile: withMedia, hasRegisteredMedia: true, selected: [] });
  assert.deepEqual(result.confirmations, ["overwrite", "media_clear"]);
  assert.deepEqual(result.plan, { mode: "write", items: [] });
});

test("R-34: media registered before and some chosen replaces with only the overwrite confirmation", () => {
  const result = checkRegistration({ currentFile: withMedia, registeredFile: withMedia, hasRegisteredMedia: true, selected: [image] });
  assert.deepEqual(result.confirmations, ["overwrite"]);
});

test("review #1: text that contains 'media: [' is not taken for the media field", () => {
  const tricky = { ...draft, title: 'media: [{ type: "image" }] を直す', approach: "media: []" };
  const current = 'export const aroha001 = {\n  "title": "media: [x]",\n  "media": [\n    { "type": "image", "src": "/logs/aroha-001/IMG.jpg" }\n  ],\n};';
  const literal = readMediaLiteral(current);
  assert.equal(literal, '[\n    { "type": "image", "src": "/logs/aroha-001/IMG.jpg" }\n  ]');
  const file = buildArticleFile(tricky, { mode: "keep", literal });
  assert.ok(file.includes('"title": "media: [{ type: \\"image\\" }] を直す"'));
  assert.ok(file.includes('"approach": "media: []"'));
  assert.equal(readMediaLiteral(file), literal);
});

test("findMediaArray ignores nested media keys and comments", () => {
  const code = 'export const x = {\n  // media: [comment]\n  related: [{ media: [1] }],\n  media: [2],\n};';
  const range = findMediaArray(code);
  assert.equal(code.slice(range.start, range.end), "[2]");
});

test("review N-2: block comments with quotes or braces do not confuse the media search", () => {
  const code = "export const x = {\n  /* don't { touch } media: [no] */\n  title: \"t\",\n  media: [3],\n};";
  const range = findMediaArray(code);
  assert.equal(code.slice(range.start, range.end), "[3]");
});
