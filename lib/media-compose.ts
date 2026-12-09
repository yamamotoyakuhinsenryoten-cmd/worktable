/** 添付のサムネイルの状態（写真は最初から ready、動画は作り終わるまで pending） */
export type ThumbStatus = "ready" | "pending" | "failed";

export const THUMB_FAILED_MESSAGE = "動画のサムネイルを作れなかったため送れません。外してください";

/**
 * 送る予定の添付を、今送れるかを決める（送れなければ表示する理由、送れれば null）。
 *
 * 1. サムネイルを作れなかった動画があれば、外すまで送らない
 * 2. サムネイルを作っている動画があれば、作り終わるまで待つ
 *
 * @example
 * sendBlockReason([{ thumbStatus: "pending" }]); // => "動画のサムネイルを作っています。終わると送れます"
 */
export function sendBlockReason(items: { thumbStatus: ThumbStatus }[]): string | null {
  if (items.some(item => item.thumbStatus === "failed")) return "サムネイルを作れなかった動画があります。外してから送ってください";
  if (items.some(item => item.thumbStatus === "pending")) return "動画のサムネイルを作っています。終わると送れます";
  return null;
}

/** 全部失敗した送信の、ID とそのときの中身（同じ中身で送り直すときだけ同じ ID を使う） */
export type ComposeRequest = {
  requestId: string;
  content: string;
  mediaIds: string[];
  sessionId: number | null;
};

export type ComposeSnapshot = Omit<ComposeRequest, "requestId">;

/**
 * 全部失敗した送信を、同じ ID で送り直してよいかを決める（よければその ID、だめなら null）。
 *
 * 1. 覚えている送信がなければ null
 * 2. 本文、作業、添付（clientMediaId の組）がすべて同じなら、その ID を返す
 * 3. どれかが違えば、別の送信として null を返す
 *
 * @example
 * reusableRequestId({ requestId: "r1", content: "", mediaIds: ["a"], sessionId: 3 }, { content: "", mediaIds: ["a"], sessionId: 3 }); // => "r1"
 */
export function reusableRequestId(saved: ComposeRequest | null, current: ComposeSnapshot): string | null {
  if (!saved) return null;
  if (saved.content !== current.content || saved.sessionId !== current.sessionId) return null;
  if (saved.mediaIds.length !== current.mediaIds.length) return null;
  const savedIds = new Set(saved.mediaIds);
  const currentIds = new Set(current.mediaIds);
  if (savedIds.size !== currentIds.size || currentIds.size !== current.mediaIds.length) return null;
  if (!current.mediaIds.every(id => savedIds.has(id))) return null;
  return saved.requestId;
}

export type SendPlan = {
  requestId: string;
  // 送る添付の clientMediaId（current.mediaIds と同じ順）
  mediaIds: string[];
  // 全部失敗した送信を、そのまま送り直すか
  reused: boolean;
};

/**
 * 送信の ID と、送る添付の clientMediaId を決める。
 *
 * 1. 全部失敗した送信を、本文・添付・作業を変えずに送り直すなら、同じ ID と同じ clientMediaId のまま（R-44）
 * 2. それ以外（変えた、添付をなくした、作業を切り替えた、初めての送信）は、ID も clientMediaId も作り直す（R-46）
 *    前の送信でサーバーに届いた写真と同じ clientMediaId を、別の送信で使わないため
 *
 * @example
 * planSend(null, { content: "", mediaIds: ["a"], sessionId: 3 }, () => "n1"); // => { requestId: "n1", mediaIds: ["n1"], reused: false }
 */
export function planSend(saved: ComposeRequest | null, current: ComposeSnapshot, newId: () => string): SendPlan {
  const reusedId = reusableRequestId(saved, current);
  if (reusedId) return { requestId: reusedId, mediaIds: [...current.mediaIds], reused: true };
  return { requestId: newId(), mediaIds: current.mediaIds.map(() => newId()), reused: false };
}
