// DB 構造の正（docs/design/source/ の JSON 3つ）を読む。
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const SOURCE_FILES = {
  columns: "db-columns.json",
  constraints: "db-constraints.json",
  indexes: "db-indexes.json",
};

function readJsonArray(path) {
  let data;
  try {
    data = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path}: 読めません: ${error.message}`);
  }
  if (!Array.isArray(data)) throw new Error(`${path}: 配列ではありません`);
  return data;
}

/** @returns {{columns: object[], constraints: object[], indexes: object[]}} */
export function loadDbSchema(dir) {
  return {
    columns: readJsonArray(join(dir, SOURCE_FILES.columns)),
    constraints: readJsonArray(join(dir, SOURCE_FILES.constraints)),
    indexes: readJsonArray(join(dir, SOURCE_FILES.indexes)),
  };
}
