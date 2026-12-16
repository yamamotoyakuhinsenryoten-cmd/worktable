// docs/design/data/ の YAML を読む。形の検証は validate.mjs が行う。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

/** トップのキーが keys だけで、どれも配列であることを確かめて返す */
function readTop(path, file, keys) {
  let doc;
  try {
    doc = parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${file}: 読めません: ${error.message}`);
  }
  const expected = keys.map((k) => `「${k}:」`).join("と");
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error(`${file}: トップは${expected}にしてください`);
  }
  const extra = Object.keys(doc).filter((k) => !keys.includes(k));
  if (extra.length > 0) throw new Error(`${file}: 知らないキー ${extra.join(", ")}（トップは${expected}だけ）`);
  for (const key of keys) {
    if (!Array.isArray(doc[key])) throw new Error(`${file}: ${key} が配列ではありません`);
  }
  return doc;
}

const readTopList = (dir, file, key) => readTop(join(dir, "data", file), file, [key])[key];

/** 方式設計の断片（pages/architecture.html）をそのまま読む */
function readPage(dir, file) {
  try {
    return readFileSync(join(dir, "pages", file), "utf8");
  } catch (error) {
    throw new Error(`${file}: 読めません: ${error.message}`);
  }
}

/** @returns {{tables: object[], glossary: object[], apis: object[], screens: object[], interfaces: object[], otherEnv: object[], architecture: string}} */
export function loadDesign(dir) {
  const interfaces = readTop(join(dir, "data", "interfaces.yaml"), "interfaces.yaml", ["interfaces", "other_env"]);
  return {
    tables: readTopList(dir, "tables.yaml", "tables"),
    glossary: readTopList(dir, "glossary.yaml", "terms"),
    apis: readTopList(dir, "apis.yaml", "apis"),
    screens: readTopList(dir, "screens.yaml", "screens"),
    interfaces: interfaces.interfaces,
    otherEnv: interfaces.other_env,
    architecture: readPage(dir, "architecture.html"),
  };
}
