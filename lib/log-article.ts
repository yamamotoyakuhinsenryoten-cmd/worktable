import type { LogDraft, LogType } from "./log-schema";

export type ArticleMedia = { type: "image" | "video"; src: string };

/** 登録の前に本人に確かめること */
export type RegistrationConfirmation = "overwrite" | "manual_edit" | "media_replace" | "media_clear";

export type MediaPlan =
  | { mode: "write"; items: ArticleMedia[] }
  | { mode: "keep"; literal: string };

export class ArticleError extends Error {}

const SOURCE = { title: "生成元チャット", service: "Worktable", url: "" };
const IMPORT_MARKER = 'import { Log } from "./types";';

/** slug から export 名を作る（ハイフンを取る） */
export function exportNameOf(slug: string): string {
  return slug.replace(/-/g, "");
}

/** 記事ファイルのパス */
export function articlePath(logType: LogType, slug: string): string {
  return `data/logs/${logType}/${slug}.ts`;
}

export const INDEX_PATH = "data/logs/index.ts";

/** R2 のキー（media/….jpg）を、記事の media に書く src にする */
export function mediaSrc(objectKey: string): string {
  return `/${objectKey.replace(/^\/+/, "")}`;
}

/**
 * 下書きから記事ファイル（TypeScript）の中身を作る。
 *
 * 1. 下書きに media と source を足す（media は選んだ順、caption は空）
 * 2. 今の media を残す場合は、media に目印を入れて文字にしてから、目印を今の media の配列に置き換える
 *
 * @example
 * buildArticleFile(draft, { mode: "write", items: [{ type: "image", src: "/media/a.jpg" }] }); // => 'import type { Log } from "../types";\n\nexport const aroha003 = {…} satisfies Log;\n'
 */
export function buildArticleFile(draft: LogDraft, plan: MediaPlan): string {
  // 下書きの文章と重ならない目印（文章の中の「media: [」を media 欄と見誤らないため）
  const marker = `__worktable_media_${Math.random().toString(36).slice(2)}_${Date.now()}__`;
  const media = plan.mode === "write" ? plan.items.map(item => ({ ...item, caption: "" })) : marker;
  const value = { ...draft, media, source: SOURCE };
  const typeName = draft.type === "development" ? "DevelopmentLog" : "Log";
  const code = `import type { ${typeName} } from "../types";\n\nexport const ${exportNameOf(draft.slug)} = ${JSON.stringify(value, null, 2)} satisfies ${typeName};\n`;
  if (plan.mode === "write") return code;
  const quoted = JSON.stringify(marker);
  if (code.split(quoted).length !== 2) throw new ArticleError("記事ファイルの media を書けませんでした");
  return code.replace(quoted, () => plan.literal);
}

/**
 * ファイルの中の、記事のオブジェクトの直下にある `media: [ … ]` の配列の位置を探す。
 *
 * 1. 文字列とコメント（行コメントとブロックコメント）の中を飛ばしながら、波かっこと角かっこの深さを数える
 * 2. 記事のオブジェクトの直下（波かっこ1段、角かっこ0段）で `media:` のキーを見つけたら、対応する `]` まで進む
 *
 * @example
 * findMediaArray('{ "title": "media: [x]", "media": [1, [2]] }'); // => { start: 34, end: 42 }
 */
export function findMediaArray(code: string): { start: number; end: number } | null {
  // キーは引用符つき・なしの両方。直前がキーの続きの文字でないこと
  const key = /(?:"media"|'media'|media)\s*:\s*\[/y;
  let braces = 0;
  let brackets = 0;
  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    if (braces === 1 && brackets === 0 && !/[\w$]/.test(code[i - 1] ?? "")) {
      key.lastIndex = i;
      const match = key.exec(code);
      if (match) {
        const start = i + match[0].length - 1;
        const end = closingBracket(code, start);
        return end === -1 ? null : { start, end: end + 1 };
      }
    }
    if (char === '"' || char === "'" || char === "`") i = skipString(code, i);
    else if (char === "/" && code[i + 1] === "/") i = code.indexOf("\n", i) === -1 ? code.length : code.indexOf("\n", i);
    // ブロックコメントは閉じるところまで飛ばす
    else if (char === "/" && code[i + 1] === "*") i = code.indexOf("*/", i + 2) === -1 ? code.length : code.indexOf("*/", i + 2) + 1;
    else if (char === "{") braces++;
    else if (char === "}") braces--;
    else if (char === "[") brackets++;
    else if (char === "]") brackets--;
  }
  return null;
}

/** 文字列の終わり（閉じる引用符の位置）を返す */
function skipString(code: string, start: number): number {
  const quote = code[start];
  for (let i = start + 1; i < code.length; i++) {
    if (code[i] === "\\") i++;
    else if (code[i] === quote) return i;
  }
  return code.length;
}

/** start の `[` に対応する `]` の位置を返す（文字列の中は飛ばす。なければ -1） */
function closingBracket(code: string, start: number): number {
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    const char = code[i];
    if (char === '"' || char === "'" || char === "`") i = skipString(code, i);
    else if (char === "[") depth++;
    else if (char === "]" && --depth === 0) return i;
  }
  return -1;
}

/** 記事ファイルの media の配列の部分（`[ … ]`）を取り出す。なければ null */
export function readMediaLiteral(code: string): string | null {
  const range = findMediaArray(code);
  return range ? code.slice(range.start, range.end) : null;
}

/** media の配列が空か（`[]` や空白だけ） */
export function isEmptyMediaLiteral(literal: string | null): boolean {
  return literal === null || literal.replace(/[\s[\]]/g, "") === "";
}

/**
 * index.ts に記事の import と logs 配列への追加を書き足す。
 *
 * 1. すでに import があれば、変えずに返す
 * 2. なければ、import を足し、logs 配列の最後に export 名を足す
 *
 * @example
 * addToIndex(index, "work", "aroha-003"); // => { content: "import { aroha003 } …", changed: true }
 */
export function addToIndex(indexContent: string, logType: LogType, slug: string): { content: string; changed: boolean } {
  const exportName = exportNameOf(slug);
  const importLine = `import { ${exportName} } from "./${logType}/${slug}";`;
  if (indexContent.includes(importLine)) return { content: indexContent, changed: false };
  if (!indexContent.includes(IMPORT_MARKER)) throw new ArticleError(`index.ts に ${IMPORT_MARKER} が見つかりません`);
  const withImport = indexContent.replace(IMPORT_MARKER, `${importLine}\n\n${IMPORT_MARKER}`);
  const end = withImport.lastIndexOf("\n];");
  if (end === -1) throw new ArticleError("index.ts の logs 配列が見つかりません");
  return { content: `${withImport.slice(0, end)}\n  ${exportName},${withImport.slice(end)}`, changed: true };
}

/** 改行の違い（CRLF と LF）と末尾の改行を無視して、ファイルの中身が同じかを比べる */
export function sameFile(a: string, b: string): boolean {
  const normalize = (text: string) => text.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  return normalize(a) === normalize(b);
}

export type RegistrationCheckInput = {
  /** 登録先ブランチの今の記事ファイル（なければ null） */
  currentFile: string | null;
  /** 最後に仕上がった登録で書いた記事ファイル（Worktable で登録していなければ null） */
  registeredFile: string | null;
  /** 一度でも画像・動画つきで登録が仕上がったか */
  hasRegisteredMedia: boolean;
  /** 今回記事に載せる画像・動画 */
  selected: ArticleMedia[];
};

/**
 * 登録の前に、本人に確かめることと、media の書き方を決める。
 *
 * 1. 記事ファイルがあれば上書きの確認。前回の登録の後に手で直されていれば、その確認も足す
 * 2. 画像・動画つきで登録したことのない記事で、選んでいなければ今の media を残し、選んでいて今の media があれば置き換えの確認
 * 3. 画像・動画つきで登録したことのある記事で、選択を全部外したら、空にする確認
 *
 * @example
 * checkRegistration({ currentFile: null, registeredFile: null, hasRegisteredMedia: false, selected: [] }); // => { confirmations: [], plan: { mode: "write", items: [] } }
 */
export function checkRegistration(input: RegistrationCheckInput): { confirmations: RegistrationConfirmation[]; plan: MediaPlan } {
  const { currentFile, registeredFile, hasRegisteredMedia, selected } = input;
  if (currentFile === null) return { confirmations: [], plan: { mode: "write", items: selected } };

  const confirmations: RegistrationConfirmation[] = ["overwrite"];
  if (registeredFile !== null && !sameFile(registeredFile, currentFile)) confirmations.push("manual_edit");

  const currentMedia = readMediaLiteral(currentFile);
  const hasCurrentMedia = !isEmptyMediaLiteral(currentMedia);
  if (!hasRegisteredMedia) {
    if (selected.length === 0 && currentMedia !== null) return { confirmations, plan: { mode: "keep", literal: currentMedia } };
    if (selected.length > 0 && hasCurrentMedia) confirmations.push("media_replace");
  } else if (selected.length === 0 && hasCurrentMedia) {
    confirmations.push("media_clear");
  }
  return { confirmations, plan: { mode: "write", items: selected } };
}
