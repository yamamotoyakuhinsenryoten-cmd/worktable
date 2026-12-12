// tables.yaml の current のテーブルから、Mermaid の ER図の文字列を作る。

const columnList = (text) =>
  text
    .split(",")
    .map((c) => c.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);

/** 制約の定義から外部キーを取り出す: {columns, refTable, refColumns, rest} */
export function parseForeignKey(definition) {
  const m = /^\s*FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(\w+)\s*\(([^)]*)\)\s*(.*)$/i.exec(String(definition ?? ""));
  if (!m) return null;
  return { columns: columnList(m[1]), refTable: m[2], refColumns: columnList(m[3]), rest: m[4].trim() };
}

/** 列名 → ["PK","FK","UK"] の一部。制約と、主キー以外の1列だけの一意インデックスから判断する */
export function columnKeys(table) {
  const keys = new Map();
  const add = (column, key) => {
    const list = keys.get(column) ?? [];
    if (!list.includes(key)) list.push(key);
    keys.set(column, list);
  };
  const primary = new Set();
  for (const c of table.constraints ?? []) {
    const def = String(c.definition ?? "");
    let m;
    if ((m = /^\s*PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(def))) {
      for (const col of columnList(m[1])) {
        add(col, "PK");
        primary.add(col);
      }
    } else if ((m = /^\s*UNIQUE\s*\(([^)]*)\)/i.exec(def))) {
      const cols = columnList(m[1]);
      if (cols.length === 1) add(cols[0], "UK");
    } else {
      const fk = parseForeignKey(def);
      if (fk) for (const col of fk.columns) add(col, "FK");
    }
  }
  for (const i of table.indexes ?? []) {
    const m = /^\s*CREATE\s+UNIQUE\s+INDEX\s+\S+\s+ON\s+\S+(?:\s+USING\s+\w+)?\s*\(([^)]*)\)\s*$/i.exec(String(i.definition ?? ""));
    if (!m) continue;
    const cols = columnList(m[1]);
    if (cols.length === 1 && !primary.has(cols[0]) && /^\w+$/.test(cols[0])) add(cols[0], "UK");
  }
  const order = ["PK", "FK", "UK"];
  for (const [col, list] of keys) keys.set(col, list.sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  return keys;
}

const mermaidWord = (text) => String(text).replace(/[^A-Za-z0-9_]/g, "_");

/** @returns {string} */
export function toMermaidEr(tables) {
  const current = tables.filter((t) => t.status === "current");
  const names = new Set(current.map((t) => t.name));
  const lines = ["erDiagram"];
  for (const table of current) {
    const keys = columnKeys(table);
    lines.push(`  ${mermaidWord(table.name)} {`);
    for (const col of table.columns ?? []) {
      const k = keys.get(col.name);
      lines.push(`    ${mermaidWord(col.type)} ${mermaidWord(col.name)}${k ? ` ${k.join(", ")}` : ""}`);
    }
    lines.push("  }");
  }
  for (const table of current) {
    for (const c of table.constraints ?? []) {
      const fk = parseForeignKey(c.definition);
      if (!fk || !names.has(fk.refTable)) continue;
      const optional = fk.columns.some((name) => (table.columns ?? []).find((col) => col.name === name)?.nullable);
      const left = optional ? "|o" : "||";
      lines.push(`  ${mermaidWord(fk.refTable)} ${left}--o{ ${mermaidWord(table.name)} : "${fk.columns.join(", ")}"`);
    }
  }
  return lines.join("\n");
}
