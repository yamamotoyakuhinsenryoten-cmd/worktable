// tables.yaml の current のテーブルから、Graphviz の ER図（DOT の文字列）を作る。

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

/** DOT の HTML 風ラベルと、引用符で囲んだ文字列の中に入れるための escape */
const dotText = (text) =>
  String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const dotId = (text) => `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const named = (label, name) => `${dotText(label)}（${dotText(name)}）`;

const FONT_SIZE = 11;
/**
 * セルの幅の下限（pt）。Viz.js は日本語の文字幅を狭く見積もり、字が隣のセルにはみ出すため、自前で見積もって付ける。
 * 全角は1文字 = 文字の大きさ、半角は 0.62 倍で数え、左右の余白を足す。
 */
function cellWidth(text, scale = 1) {
  let width = 0;
  for (const ch of String(text ?? "")) {
    const c = ch.codePointAt(0);
    width += (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) ? 1 : 0.62;
  }
  return Math.ceil(width * FONT_SIZE * scale) + 12;
}

/**
 * 箱の見出しは「論理名（物理名）」、中の行は「論理名（物理名）｜型｜キー」。
 * 線は参照先 → 参照元。参照先の端は、外部キーが空を許さなければ「1つだけ」、許せば「0か1」。参照元の端は「0以上」。
 * @returns {string}
 */
export function toDot(tables) {
  // ER図は現状だけを描く。予定のテーブルに加えて、今あるテーブルの予定の列・制約も描かない
  const current = tables
    .filter((t) => t.status === "current")
    .map((t) => ({
      ...t,
      columns: (t.columns ?? []).filter((c) => c.status !== "planned"),
      constraints: (t.constraints ?? []).filter((c) => c.status !== "planned"),
    }));
  const names = new Set(current.map((t) => t.name));
  const lines = [
    "digraph er {",
    "  rankdir=LR;",
    '  graph [fontname="sans-serif", nodesep=0.5, ranksep=1.2];',
    `  node [shape=plain, fontname="sans-serif", fontsize=${FONT_SIZE}];`,
    '  edge [fontname="sans-serif", fontsize=10, color="#555555"];',
  ];
  for (const table of current) {
    const keys = columnKeys(table);
    const title = `${table.label}（${table.name}）`;
    const rows = [`<tr><td colspan="3" bgcolor="#e8eef7" width="${cellWidth(title, 1.1)}"><b>${named(table.label, table.name)}</b></td></tr>`];
    for (const col of table.columns ?? []) {
      rows.push(
        `<tr><td align="left" width="${cellWidth(`${col.label}（${col.name}）`)}">${named(col.label, col.name)}</td>` +
          `<td align="left" width="${cellWidth(col.type)}">${dotText(col.type)}</td>` +
          `<td>${dotText((keys.get(col.name) ?? []).join(", "))}</td></tr>`,
      );
    }
    lines.push(
      `  ${dotId(table.name)} [label=<<table border="0" cellborder="1" cellspacing="0" cellpadding="4">${rows.join("")}</table>>];`,
    );
  }
  for (const table of current) {
    for (const c of table.constraints ?? []) {
      const fk = parseForeignKey(c.definition);
      if (!fk || !names.has(fk.refTable)) continue;
      const optional = fk.columns.some((name) => (table.columns ?? []).find((col) => col.name === name)?.nullable);
      const tail = optional ? "teeodot" : "teetee";
      lines.push(
        `  ${dotId(fk.refTable)} -> ${dotId(table.name)} [dir=both, arrowtail=${tail}, arrowhead=crowodot, label=${dotId(fk.columns.join(", "))}];`,
      );
    }
  }
  lines.push("}");
  return lines.join("\n");
}
