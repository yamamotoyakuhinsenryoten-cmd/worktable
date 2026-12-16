// tables.yaml と glossary.yaml の形を検証する。エラーは「<ファイル>: <場所>: <内容>」の形で返す。
import { validateArchitecture } from "./architecture.mjs";

const PLANNED_KEYS = ["planned_change", "planned_for"];
const TABLE_KEYS = ["name", "label", "status", "description", "created_by", "columns", "constraints", "indexes", "notes", ...PLANNED_KEYS];
const COLUMN_KEYS = ["name", "label", "type", "nullable", "default", "values", "description", "status", ...PLANNED_KEYS];
const NAMED_KEYS = ["name", "definition", "description", "status", ...PLANNED_KEYS];
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * 予定（status: planned）と変更予定（planned_change）の書き方を確かめる。
 * 予定・変更予定・まだ使っていない環境変数（planned_env）があるものには、planned_for（要件定義書の slug）が要る。
 */
function checkPlanned(errors, file, path, item) {
  const planned = item.status === "planned";
  if ("planned_change" in item) {
    checkText(errors, file, path, item, "planned_change");
    if (planned) errors.push(`${file}: ${path}: 予定（status: planned）のものに planned_change は書けません`);
  }
  const env = item.planned_env;
  if ("planned_env" in item && !isTextList(env)) errors.push(`${file}: ${path}: planned_env は文字列の配列にしてください`);
  const needs = planned || "planned_change" in item || (Array.isArray(env) && env.length > 0);
  if (needs && !("planned_for" in item)) {
    errors.push(`${file}: ${path}: 予定か変更予定なので、planned_for（要件定義書の slug）を書いてください`);
  } else if (!needs && "planned_for" in item) {
    errors.push(`${file}: ${path}: planned_for は、予定か変更予定のものにだけ書けます`);
  }
  if ("planned_for" in item && !(typeof item.planned_for === "string" && SLUG_PATTERN.test(item.planned_for))) {
    errors.push(`${file}: ${path}: planned_for は要件定義書の slug（英小文字・数字とハイフン）にしてください（今: ${item.planned_for}）`);
  }
}

/** 列・制約・インデックス・other_env の status（current か planned、省略は current） */
function checkPartStatus(errors, file, path, item) {
  if ("status" in item && !["current", "planned"].includes(item.status)) {
    errors.push(`${file}: ${path}: status は current か planned にしてください（今: ${item.status}）`);
  }
  checkPlanned(errors, file, path, item);
}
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
    for (const key of ["name", "definition", "description"]) checkText(errors, file, p, item, key);
    checkPartStatus(errors, file, p, item);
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
    checkPlanned(errors, file, path, table);
    if (table.status === "planned") {
      requireKeys(errors, file, path, table, ["name", "label", "status", "description"]);
    } else {
      requireKeys(errors, file, path, table, ["name", "label", "status", "description", "created_by", "columns"]);
    }
    for (const key of ["name", "label", "description", "created_by"]) checkText(errors, file, path, table, key);
    if ("notes" in table && !isTextList(table.notes)) errors.push(`${file}: ${path}: notes は文字列の配列にしてください`);

    if (isText(table.name)) {
      if (names.has(table.name)) errors.push(`${file}: ${path}: テーブル名 ${table.name} が重複しています`);
      names.add(table.name);
    }

    if ("columns" in table) {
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
          checkPartStatus(errors, file, p, col);
          if (seen.has(col.name)) errors.push(`${file}: ${p}: 列名 ${col.name} が重複しています`);
          seen.add(col.name);
        });
      }
    }
    if ("constraints" in table) checkNamedList(errors, file, path, table.constraints, "constraints");
    if ("indexes" in table) checkNamedList(errors, file, path, table.indexes, "indexes");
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

// ---- 2回目: API一覧・画面一覧・IF一覧 ----

const API_KEYS = ["path", "method", "label", "description", "callers", "environment", "reads", "writes", "interfaces", "status", "deprecated_reason", "notes", ...PLANNED_KEYS];
const SCREEN_KEYS = ["id", "label", "description", "mobile", "desktop", "opens_from", "status", "deprecated_reason", "notes", ...PLANNED_KEYS];
const INTERFACE_KEYS = ["id", "label", "direction", "method", "exchanges", "auth", "env", "planned_env", "down_impact", "status", "deprecated_reason", "notes", ...PLANNED_KEYS];
const OTHER_ENV_KEYS = ["name", "purpose", "status", ...PLANNED_KEYS];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** status（current | deprecated | planned、省略は current）と deprecated_reason、notes、予定の書き方を確かめる */
function checkStatus(errors, file, path, item, required) {
  if (required) requireKeys(errors, file, path, item, ["status"]);
  if ("status" in item && !["current", "deprecated", "planned"].includes(item.status)) {
    errors.push(`${file}: ${path}: status は current、deprecated、planned のどれかにしてください（今: ${item.status}）`);
  }
  checkPlanned(errors, file, path, item);
  if (item.status === "deprecated") {
    requireKeys(errors, file, path, item, ["deprecated_reason"]);
  } else if ("deprecated_reason" in item) {
    errors.push(`${file}: ${path}: deprecated_reason は status: deprecated のときだけ書けます`);
  }
  checkText(errors, file, path, item, "deprecated_reason");
  if ("notes" in item && !isTextList(item.notes)) errors.push(`${file}: ${path}: notes は文字列の配列にしてください`);
}

function checkIdList(errors, file, path, item, ids, seen, kind) {
  if (!isText(item.id)) return;
  if (!ID_PATTERN.test(item.id)) errors.push(`${file}: ${path}: id は英小文字・数字とハイフンにしてください（今: ${item.id}）`);
  if (seen.has(item.id)) errors.push(`${file}: ${path}: ${kind}の id ${item.id} が重複しています`);
  seen.add(item.id);
  ids.add(item.id);
}

function validateScreens(screens, errors) {
  const file = "screens.yaml";
  const ids = new Set();
  const seen = new Set();
  screens.forEach((screen, i) => {
    const path = `screens[${i}]`;
    if (!checkObject(errors, file, path, screen, SCREEN_KEYS)) return;
    requireKeys(errors, file, path, screen, ["id", "label", "description", "mobile", "desktop"]);
    for (const key of ["id", "label", "description", "mobile", "desktop"]) checkText(errors, file, path, screen, key);
    if ("opens_from" in screen) {
      const from = screen.opens_from;
      if (!Array.isArray(from) || from.length === 0 || !from.every(isText)) {
        errors.push(`${file}: ${path}: opens_from は画面の id の配列にしてください（1つでも [main] のように書く）`);
      } else if (new Set(from).size !== from.length) {
        errors.push(`${file}: ${path}: opens_from に同じ画面が2回あります`);
      }
    }
    checkStatus(errors, file, path, screen, false);
    checkIdList(errors, file, path, screen, ids, seen, "画面");
  });
  screens.forEach((screen, i) => {
    if (!isObject(screen) || !Array.isArray(screen.opens_from)) return;
    for (const id of screen.opens_from) {
      if (isText(id) && !ids.has(id)) errors.push(`${file}: screens[${i}]: opens_from の画面 ${id} がありません`);
    }
  });
  return ids;
}

function validateInterfaces(interfaces, otherEnv, errors) {
  const file = "interfaces.yaml";
  const outbound = new Set();
  const inbound = new Set();
  const seen = new Set();
  interfaces.forEach((item, i) => {
    const path = `interfaces[${i}]`;
    if (!checkObject(errors, file, path, item, INTERFACE_KEYS)) return;
    requireKeys(errors, file, path, item, ["id", "label", "direction", "method", "exchanges", "auth", "down_impact"]);
    for (const key of ["id", "label", "method", "exchanges", "auth", "down_impact"]) checkText(errors, file, path, item, key);
    if ("direction" in item && !["outbound", "inbound"].includes(item.direction)) {
      errors.push(`${file}: ${path}: direction は outbound か inbound にしてください（今: ${item.direction}）`);
    }
    if ("env" in item && !isTextList(item.env)) errors.push(`${file}: ${path}: env は文字列の配列にしてください`);
    checkStatus(errors, file, path, item, false);
    checkIdList(errors, file, path, item, item.direction === "inbound" ? inbound : outbound, seen, "つながり");
  });
  const names = new Set();
  otherEnv.forEach((item, i) => {
    const path = `other_env[${i}]`;
    if (!checkObject(errors, file, path, item, OTHER_ENV_KEYS)) return;
    requireKeys(errors, file, path, item, ["name", "purpose"]);
    for (const key of ["name", "purpose"]) checkText(errors, file, path, item, key);
    checkPartStatus(errors, file, path, item);
    if (isText(item.name)) {
      if (names.has(item.name)) errors.push(`${file}: ${path}: other_env の名前 ${item.name} が重複しています`);
      names.add(item.name);
    }
  });
  return { outbound, inbound };
}

function validateApis(apis, refs, errors) {
  const file = "apis.yaml";
  const seen = new Set();
  apis.forEach((api, i) => {
    const path = `apis[${i}]`;
    if (!checkObject(errors, file, path, api, API_KEYS)) return;
    requireKeys(errors, file, path, api, ["path", "method", "label", "description", "callers", "environment"]);
    for (const key of ["path", "label", "description"]) checkText(errors, file, path, api, key);
    checkStatus(errors, file, path, api, true);
    if (isText(api.path) && !api.path.startsWith("/api/")) errors.push(`${file}: ${path}: path は /api/ で始めてください（今: ${api.path}）`);
    if ("method" in api && !METHODS.includes(api.method)) {
      errors.push(`${file}: ${path}: method は ${METHODS.join("、")} のどれかにしてください（今: ${api.method}）`);
    }
    if ("environment" in api && !["both", "local"].includes(api.environment)) {
      errors.push(`${file}: ${path}: environment は both か local にしてください（今: ${api.environment}）`);
    }
    const checkRefs = (key, known, what) => {
      if (!(key in api)) return;
      if (!isTextList(api[key])) {
        errors.push(`${file}: ${path}: ${key} は文字列の配列にしてください`);
        return;
      }
      for (const name of api[key]) {
        if (!known(name)) errors.push(`${file}: ${path}: ${key} の ${name} が${what}にありません`);
      }
    };
    checkRefs("callers", (n) => refs.screens.has(n) || refs.inbound.has(n), "画面一覧にも、受け側のつながり（inbound）にも");
    checkRefs("reads", (n) => refs.tables.has(n) || refs.outbound.has(n) || refs.inbound.has(n), "テーブル定義にも IF一覧にも");
    checkRefs("writes", (n) => refs.tables.has(n) || refs.outbound.has(n) || refs.inbound.has(n), "テーブル定義にも IF一覧にも");
    checkRefs("interfaces", (n) => refs.outbound.has(n), "外へのつながり（outbound）");
    if (isText(api.path) && METHODS.includes(api.method)) {
      const key = `${api.method} ${api.path}`;
      if (seen.has(key)) errors.push(`${file}: ${path}: ${key} が重複しています`);
      seen.add(key);
    }
  });
}

/** @returns {string[]} */
export function validateDesign(design) {
  const errors = [];
  const tableNames = validateTables(design.tables, errors);
  validateGlossary(design.glossary, tableNames, errors);
  const screens = validateScreens(design.screens ?? [], errors);
  const { outbound, inbound } = validateInterfaces(design.interfaces ?? [], design.otherEnv ?? [], errors);
  validateApis(design.apis ?? [], { tables: tableNames, screens, outbound, inbound }, errors);
  if (typeof design.architecture === "string") validateArchitecture(design.architecture, design, errors);
  return errors;
}
