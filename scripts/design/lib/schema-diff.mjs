// tables.yaml（current のテーブル）と DB 構造の JSON を突き合わせ、違いを日本語の1行ずつで返す。
// 予定（status: planned）のテーブル・列・制約・インデックスは比べない。ただし、もう DB にあれば「予定のまま」として返す。
// 値の書き換え（型名の言い換えなど）はしない。定義の文字列は空白だけそろえて比べる。

const normalize = (text) => String(text ?? "").trim().replace(/\s+/g, " ");
const isPlanned = (item) => item?.status === "planned";
const stale = (what, item) => `${what} が、もう DB にある（予定のままになっている。${item.planned_for} の印を外す）`;
const show = (value) => (value === null || value === undefined ? "null" : String(value));

/** "CREATE [UNIQUE] INDEX <name> ON ..." からインデックス名を取り出す */
export function indexNameOf(indexdef) {
  const m = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?("?[^\s"]+"?)\s+ON\s/i.exec(indexdef);
  return m ? m[1].replace(/"/g, "") : indexdef;
}

function compareNamed(lines, table, kind, yamlItems, dbItems) {
  const planned = new Map((yamlItems ?? []).filter(isPlanned).map((i) => [i.name, i]));
  const yamlMap = new Map((yamlItems ?? []).filter((i) => !isPlanned(i)).map((i) => [i.name, normalize(i.definition)]));
  const dbMap = new Map(dbItems.map((i) => [i.name, normalize(i.definition)]));
  for (const [name, def] of dbMap) {
    if (planned.has(name)) lines.push(`${table}: ${stale(`予定の${kind} ${name}`, planned.get(name))}`);
    else if (!yamlMap.has(name)) lines.push(`${table}: ${kind} ${name} が DB にあり YAML にない（DB: ${def}）`);
    else if (yamlMap.get(name) !== def)
      lines.push(`${table}: ${kind} ${name} の定義が違う（YAML: ${yamlMap.get(name)} / DB: ${def}）`);
  }
  for (const [name, def] of yamlMap) {
    if (!dbMap.has(name)) lines.push(`${table}: ${kind} ${name} が YAML にあり DB にない（YAML: ${def}）`);
  }
}

/**
 * @param {Array<{name:string,status:string,columns?:any[],constraints?:any[],indexes?:any[]}>} tables
 * @param {{columns:any[],constraints:any[],indexes:any[]}} db
 * @returns {string[]}
 */
export function diffSchema(tables, db) {
  const lines = [];
  const current = new Map(tables.filter((t) => t.status === "current").map((t) => [t.name, t]));
  const dbTables = [...new Set(db.columns.map((c) => c.table_name))];

  const plannedTables = new Map(tables.filter(isPlanned).map((t) => [t.name, t]));
  for (const name of dbTables) {
    if (plannedTables.has(name)) lines.push(`${name}: ${stale("予定のテーブル", plannedTables.get(name))}`);
    else if (!current.has(name)) lines.push(`${name}: テーブルが DB にあり YAML（current）にない`);
  }
  for (const name of current.keys()) {
    if (!dbTables.includes(name)) lines.push(`${name}: テーブルが YAML（current）にあり DB にない`);
  }

  for (const name of dbTables) {
    const table = current.get(name);
    if (!table) continue;

    const dbCols = db.columns.filter((c) => c.table_name === name);
    const yamlCols = new Map((table.columns ?? []).filter((c) => !isPlanned(c)).map((c) => [c.name, c]));
    const plannedCols = new Map((table.columns ?? []).filter(isPlanned).map((c) => [c.name, c]));
    for (const dc of dbCols) {
      const yc = yamlCols.get(dc.column_name);
      const col = `${name}.${dc.column_name}`;
      if (plannedCols.has(dc.column_name)) {
        lines.push(`${col}: ${stale("予定の列", plannedCols.get(dc.column_name))}`);
        continue;
      }
      if (!yc) {
        lines.push(`${col}: 列が DB にあり YAML にない（DB: ${dc.data_type}）`);
        continue;
      }
      if (yc.type !== dc.data_type) lines.push(`${col}: 型が違う（YAML: ${show(yc.type)} / DB: ${dc.data_type}）`);
      const dbNullable = dc.is_nullable === "YES";
      if (yc.nullable !== dbNullable)
        lines.push(`${col}: 空を許すかが違う（YAML: ${show(yc.nullable)} / DB: ${dbNullable}）`);
      if (show(yc.default) !== show(dc.column_default))
        lines.push(`${col}: 初期値が違う（YAML: ${show(yc.default)} / DB: ${show(dc.column_default)}）`);
    }
    const dbColNames = new Set(dbCols.map((c) => c.column_name));
    for (const cname of yamlCols.keys()) {
      if (!dbColNames.has(cname)) lines.push(`${name}.${cname}: 列が YAML にあり DB にない`);
    }

    const dbConstraints = db.constraints
      .filter((c) => c.table_name === name && !/^NOT NULL\b/i.test(normalize(c.definition)))
      .map((c) => ({ name: c.conname, definition: c.definition }));
    compareNamed(lines, name, "制約", table.constraints, dbConstraints);

    const dbIndexes = db.indexes
      .filter((i) => i.tablename === name)
      .map((i) => ({ name: indexNameOf(i.indexdef), definition: i.indexdef }));
    compareNamed(lines, name, "インデックス", table.indexes, dbIndexes);
  }
  return lines;
}
