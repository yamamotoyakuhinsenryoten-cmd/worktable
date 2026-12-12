// docs/design/data/ の YAML を読む。形の検証は validate.mjs が行う。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

function readTopList(path, file, key) {
  let doc;
  try {
    doc = parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${file}: 読めません: ${error.message}`);
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error(`${file}: トップは「${key}:」の1つのキーにしてください`);
  }
  const extra = Object.keys(doc).filter((k) => k !== key);
  if (extra.length > 0) throw new Error(`${file}: 知らないキー ${extra.join(", ")}（トップは「${key}:」だけ）`);
  if (!Array.isArray(doc[key])) throw new Error(`${file}: ${key} が配列ではありません`);
  return doc[key];
}

/** @returns {{tables: object[], glossary: object[]}} */
export function loadDesign(dir) {
  return {
    tables: readTopList(join(dir, "data", "tables.yaml"), "tables.yaml", "tables"),
    glossary: readTopList(join(dir, "data", "glossary.yaml"), "glossary.yaml", "terms"),
  };
}
