// tables.yaml と glossary.yaml の形を検証する。エラーは「<ファイル>: <場所>: <内容>」の形で返す。

const TABLE_KEYS = ["name", "label", "status", "description", "created_by", "columns", "constraints", "indexes", "notes"];
const COLUMN_KEYS = ["name", "label", "type", "nullable", "default", "values", "description"];
const NAMED_KEYS = ["name", "definition", "description"];
const TERM_KEYS = ["term", "meaning", "ui", "docs", "code", "table", "confusable"];
const CONFUSABLE_KEYS = ["term", "difference"];

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";
const isTextList = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");

export function referencedTables(definition) {
  const m = /REFERENCES\s+(\w+)\(/.exec(String(definition ?? ""));
  return m ? [m[1]] : [];
}

function checkObject(errors, file, path, value, allowed) {
  if (!isObject(value)) {
    errors.push(`${file}: ${path}: 「キー: 値」の組ではありません`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push(`${file}: ${path}: 知らないキー ${key}`);
  }
  return true;
}

function requireKeys(errors, file, path, value, keys) {
  for (const key of keys) {
    if (!(key in value)) errors.push(`${file}: ${path}: ${key} がありません`);
  }
}

function checkText(errors, file, path, value, key) {
  if (!(key in value)) return;
  if (!isText(value[key])) errors.push(`${file}: ${path}: ${key} は空でない文字列にしてください`);
}

function checkNamedList(errors, file, path, list, kind) {
  if (!Array.isArray(list)) {
    errors.push(`${file}: ${path}: ${kind} は配列にしてください`);
    return;
  }
  const seen = new Set();
  list.forEach((item, i) => {
    const p = `${path}.${kind}[${i}]`;
    if (!checkObject(errors, file, p, item, NAMED_KEYS)) return;
    requireKeys(errors, file, p, item, ["name", "definition"]);
    for (const key of NAMED_KEYS) checkText(errors, file, p, item, key);
    if (seen.has(item.name)) errors.push(`${file}: ${p}: ${kind} の名前 ${item.name} が重複しています`);
    seen.add(item.name);
  });
}

function validateTables(tables, errors) {
  const file = "tables.yaml";
  const names = new Set();
  tables.forEach((table, ti) => {
    const path = `tables[${ti}]`;
    if (!checkObject(errors, file, path, table, TABLE_KEYS)) return;
    if (!["current", "planned"].includes(table.status)) {
      errors.push(`${file}: ${path}: status は current か planned にしてください（今: ${table.status}）`);
    }
    if (table.status === "planned") {
      requireKeys(errors, file, path, table, ["name", "label", "status", "description"]);
      for (const key of ["columns", "constraints", "indexes"]) {
        if (key in table) errors.push(`${file}: ${path}: planned のテーブルに ${key} は書けません`);
      }
    } else {
      requireKeys(errors, file, path, table, ["name", "label", "status", "description", "created_by", "columns"]);
    }
    for (const key of ["name", "label", "description", "created_by"]) checkText(errors, file, path, table, key);
    if ("notes" in table && !isTextList(table.notes)) errors.push(`${file}: ${path}: notes は文字列の配列にしてください`);

    if (isText(table.name)) {
      if (names.has(table.name)) errors.push(`${file}: ${path}: テーブル名 ${table.name} が重複しています`);
      names.add(table.name);
    }

    if (table.status !== "planned" && "columns" in table) {
      if (!Array.isArray(table.columns)) {
        errors.push(`${file}: ${path}: columns は配列にしてください`);
      } else {
        const seen = new Set();
        table.columns.forEach((col, ci) => {
          const p = `${path}.columns[${ci}]`;
          if (!checkObject(errors, file, p, col, COLUMN_KEYS)) return;
          requireKeys(errors, file, p, col, ["name", "label", "type", "nullable", "default", "description"]);
          for (const key of ["name", "label", "type", "description"]) checkText(errors, file, p, col, key);
          if ("nullable" in col && typeof col.nullable !== "boolean") {
            errors.push(`${file}: ${p}: nullable は true か false にしてください`);
          }
          if ("default" in col && col.default !== null && typeof col.default !== "string") {
            errors.push(`${file}: ${p}: default は文字列か null にしてください`);
          }
          if ("values" in col && !isTextList(col.values)) errors.push(`${file}: ${p}: values は文字列の配列にしてください`);
          if (seen.has(col.name)) errors.push(`${file}: ${p}: 列名 ${col.name} が重複しています`);
          seen.add(col.name);
        });
      }
    }
    if (table.status !== "planned") {
      if ("constraints" in table) checkNamedList(errors, file, path, table.constraints, "constraints");
      if ("indexes" in table) checkNamedList(errors, file, path, table.indexes, "indexes");
    }
  });

  tables.forEach((table, ti) => {
    if (!isObject(table) || !Array.isArray(table.constraints)) return;
    table.constraints.forEach((c, ci) => {
      if (!isObject(c)) return;
      for (const ref of referencedTables(c.definition)) {
        if (!names.has(ref)) {
          errors.push(`${file}: tables[${ti}].constraints[${ci}]: 参照先のテーブル ${ref} がありません`);
        }
      }
    });
  });
  return names;
}

function validateGlossary(terms, tableNames, errors) {
  const file = "glossary.yaml";
  const seen = new Set();
  terms.forEach((term, i) => {
    const path = `terms[${i}]`;
    if (!checkObject(errors, file, path, term, TERM_KEYS)) return;
    requireKeys(errors, file, path, term, ["term", "meaning"]);
    for (const key of ["term", "meaning", "table"]) checkText(errors, file, path, term, key);
    // ui は文字列の配列。docs と code は文字列か文字列の配列（呼び方が複数あることがあるため）
    if ("ui" in term && !isTextList(term.ui)) errors.push(`${file}: ${path}: ui は文字列の配列にしてください`);
    for (const key of ["docs", "code"]) {
      if (key in term && !isText(term[key]) && !isTextList(term[key])) {
        errors.push(`${file}: ${path}: ${key} は文字列か文字列の配列にしてください`);
      }
    }
    if ("table" in term && isText(term.table) && !tableNames.has(term.table)) {
      errors.push(`${file}: ${path}: 対応するテーブル ${term.table} が tables.yaml にありません`);
    }
    if ("confusable" in term) {
      if (!Array.isArray(term.confusable)) {
        errors.push(`${file}: ${path}: confusable は配列にしてください`);
      } else {
        term.confusable.forEach((c, ci) => {
          const p = `${path}.confusable[${ci}]`;
          if (!checkObject(errors, file, p, c, CONFUSABLE_KEYS)) return;
          requireKeys(errors, file, p, c, CONFUSABLE_KEYS);
          for (const key of CONFUSABLE_KEYS) checkText(errors, file, p, c, key);
        });
      }
    }
    if (isText(term.term)) {
      if (seen.has(term.term)) errors.push(`${file}: ${path}: 言葉 ${term.term} が重複しています`);
      seen.add(term.term);
    }
  });
}

/** @returns {string[]} */
export function validateDesign(design) {
  const errors = [];
  const tableNames = validateTables(design.tables, errors);
  validateGlossary(design.glossary, tableNames, errors);
  return errors;
}
