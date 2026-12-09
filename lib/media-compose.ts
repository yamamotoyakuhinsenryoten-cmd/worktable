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
