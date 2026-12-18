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
 * 2. 今の media を残す場合は、media の部分だけ今のファイルのものに差し替える
 *
 * @example
 * buildArticleFile(draft, { mode: "write", items: [{ type: "image", src: "/media/a.jpg" }] }); // => 'import type { Log } from "../types";\n\nexport const aroha003 = {…} satisfies Log;\n'
 */
export function buildArticleFile(draft: LogDraft, plan: MediaPlan): string {
  const media = plan.mode === "write" ? plan.items.map(item => ({ ...item, caption: "" })) : [];
  const value = { ...draft, media, source: SOURCE };
  const typeName = draft.type === "development" ? "DevelopmentLog" : "Log";
  const code = `import type { ${typeName} } from "../types";\n\nexport const ${exportNameOf(draft.slug)} = ${JSON.stringify(value, null, 2)} satisfies ${typeName};\n`;
  if (plan.mode === "write") return code;
  const range = findMediaArray(code);
  if (!range) throw new ArticleError("記事ファイルの media が見つかりません");
  return `${code.slice(0, range.start)}${plan.literal}${code.slice(range.end)}`;
}

/**
 * ファイルの中の `media: [ … ]` の配列の位置を探す。
 *
 * 1. `media` のキーの後の `[` を探す
 * 2. 文字列の中を飛ばしながら、対応する `]` まで進む
 *
 * @example
 * findMediaArray('{ "media": [1, [2]] }'); // => { start: 11, end: 19 }
 */
export function findMediaArray(code: string): { start: number; end: number } | null {
  // キーは引用符つき・なしの両方
  const key = /["']?media["']?\s*:\s*\[/.exec(code);
  if (!key) return null;
  const start = key.index + key[0].length - 1;
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < code.length; i++) {
    const char = code[i];
    if (quote) {
      if (char === "\\") i++;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "[") depth++;
    else if (char === "]" && --depth === 0) return { start, end: i + 1 };
  }
  return null;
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
