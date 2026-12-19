import type { RegistrationConfirmation } from "./log-article.ts";

/**
 * 記事に載せる画像・動画の選択を、タップ1回分だけ切り替える（R-28）。
 *
 * 1. 選ばれていなければ、最後に足す（タップした順が掲載順）
 * 2. 選ばれていれば外す（後ろの番号は詰まる）
 *
 * @example
 * toggleSelection([3, 5, 9], 5); // => [3, 9]
 */
export function toggleSelection(selected: number[], id: number): number[] {
  return selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id];
}

/** 下書き画面の中身（入力内容と画像・動画の選択、系統の区別）を、比べられる文字列にする */
export function draftFingerprint(value: { draft: unknown; mediaIds: number[]; seriesKind: string | null }): string {
  return JSON.stringify([value.draft, value.mediaIds, value.seriesKind]);
}

/**
 * 比べる元に、AI の提案で自動で選んだ slug と系統の区別を入れる（自動で選んだだけでは変更と数えないため）。
 *
 * 1. 比べる元を読み戻す
 * 2. 下書きの slug と系統の区別だけを入れ替えて、作り直す
 *
 * @example
 * withAutoSelectedSlug(draftFingerprint({ draft: { slug: "" }, mediaIds: [], seriesKind: null }), "aroha-003", "existing"); // => '[{"slug":"aroha-003"},[],"existing"]'
 */
export function withAutoSelectedSlug(baseline: string, slug: string, seriesKind: string): string {
  const [draft, mediaIds] = JSON.parse(baseline) as [Record<string, unknown>, number[], string | null];
  return draftFingerprint({ draft: { ...draft, slug }, mediaIds, seriesKind });
}

const CONFIRMATION_TEXT: Record<RegistrationConfirmation, (slug: string) => string> = {
  overwrite: slug => `${slug} の記事は登録先ブランチにすでにあります。上書きします。`,
  manual_edit: () => "この記事は、前回の登録の後に手で直されています。上書きすると、その直しは消えます。",
  media_replace: () => "記事の今の写真・動画を、選んだものに置き換えます。",
  media_clear: () => "写真・動画の選択を全部外したので、記事の写真・動画を空にします。",
};

/**
 * 登録の前に確かめることを、1つの確認の文にまとめる。
 *
 * 1. 確認の種類ごとの文を、決まった順に並べる
 * 2. 最後に「よろしいですか？」を付ける
 *
 * @example
 * confirmationMessage(["overwrite"], "aroha-003"); // => "aroha-003 の記事は登録先ブランチにすでにあります。上書きします。\n\nよろしいですか？"
 */
export function confirmationMessage(confirmations: RegistrationConfirmation[], slug: string): string {
  const order: RegistrationConfirmation[] = ["overwrite", "manual_edit", "media_replace", "media_clear"];
  const lines = order.filter(item => confirmations.includes(item)).map(item => CONFIRMATION_TEXT[item](slug));
  return `${lines.join("\n")}\n\nよろしいですか？`;
}
