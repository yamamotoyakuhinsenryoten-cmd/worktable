"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import TodoCreateDialog from "@/app/todos/todo-create-dialog";
import { AttachmentTray, MediaViewer, MessageMediaGrid, SessionMediaPanel, type Attachment, type MediaItem } from "@/app/components/media";
import { MediaPicker, SeriesPicker, type SeriesKind } from "@/app/components/log-draft";
import type { RegistrationConfirmation } from "@/lib/log-article";
import { confirmationMessage, draftFingerprint, withAutoSelectedSlug } from "@/lib/log-draft-ui";
import { parseChatSources, type ChatSource } from "@/lib/chat-sources";
import { planSend, sendBlockReason, THUMB_FAILED_MESSAGE, type ComposeRequest } from "@/lib/media-compose";
import { selectAttachments } from "@/lib/media-limits";
import { createVideoThumbnail, uploadMedia, type UploadResult } from "@/lib/media-upload-client";
import { CATEGORIES, type CategoryId } from "@/lib/categories";
import { CATEGORY_FIELDS, LOG_CATEGORIES, emptyLogDraft, type LogDraft, type LogType, type RelatedItem } from "@/lib/log-schema";

type Message = {
  id: number;
  role: "user" | "assistant";
  content: string;
  sources?: ChatSource[];
  media?: MediaItem[];
};

/**
 * API から受け取った写真・動画の一覧を、画面で使う形にそろえる。
 *
 * 1. 配列でなければ空にする
 * 2. ID を数値にする
 *
 * @example
 * toMediaItems([{ id: "5", kind: "image", … }]); // => [{ id: 5, kind: "image", … }]
 */
function toMediaItems(value: unknown): MediaItem[] {
  if (!Array.isArray(value)) return [];
  return value.map((item: MediaItem) => ({ ...item, id: Number(item.id) }));
}

/**
 * AI に渡す発言を、本文のある投稿の役割と本文だけにする（写真・動画の情報は渡さない）。
 *
 * 1. 本文が空の投稿を外す
 * 2. 役割と本文だけを残す
 *
 * @example
 * textMessagesForAI([{ role: "user", content: "", media }, { role: "user", content: "メモ" }]); // => [{ role: "user", content: "メモ" }]
 */
function textMessagesForAI(messages: Message[]) {
  return messages
    .filter((message) => message.content.trim() !== "")
    .map(({ role, content }) => ({ role, content }));
}

type Session = {
  id: number;
  title: string;
  logType: "work" | "experience" | "development";
  slug: string;
  // DB に保存されている slug（一度も保存していない下書きをキャンセルしたら、これに戻す）
  persistedSlug: string;
  logGenerated: boolean;
  messages: Message[];
};

// セッションごとの、保存済みの下書きの有無と登録の状態
type DraftStatus = {
  hasDraft: boolean;
  registration: { status: "pending" | "done"; slug: string; logType: LogType } | null;
};

type CategoryResult = {
  sessionId: number;
  categoryIds: CategoryId[];
  status: "classified" | "unclassified" | "invalid_output" | "error";
};

function createTitle() {
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}

function moveSessionToFront(sessions: Session[], sessionId: number) {
  const index = sessions.findIndex((session) => session.id === sessionId);

  if (index <= 0) return sessions;

  return [sessions[index], ...sessions.slice(0, index), ...sessions.slice(index + 1)];
}

function groupDetails<T extends { group: string }>(fields: T[]) {
  return fields.reduce<Record<string, T[]>>((groups, field) => {
    (groups[field.group] ??= []).push(field);
    return groups;
  }, {});
}

function ArrayEditor({ title, items, onChange }: { title: string; items: string[]; onChange: (items: string[]) => void }) {
  return <fieldset className="mt-5"><legend className="mb-2 font-semibold">{title}</legend><div className="space-y-2">{items.map((item, index) => <div key={index} className="flex items-start gap-2"><textarea value={item} onChange={event => { const next = [...items]; next[index] = event.target.value; onChange(next); }} className="min-h-12 flex-1 rounded-lg border border-zinc-300 p-2 text-sm" /><button type="button" aria-label={`${title} ${index + 1}を削除`} onClick={() => onChange(items.filter((_, i) => i !== index))} className="rounded-lg border px-3 py-2 text-sm">削除</button></div>)}</div><button type="button" onClick={() => onChange([...items, ""])} className="mt-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm">項目を追加</button></fieldset>;
}

function RelatedEditor({ items, onChange }: { items: RelatedItem[]; onChange: (items: RelatedItem[]) => void }) {
  const update = (index: number, key: "title" | "url" | "slug" | "id", value: string) => {
    onChange(items.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } as RelatedItem : item));
  };
  const changeKind = (index: number, kind: RelatedItem["kind"]) => {
    const title = items[index]?.title ?? "";
    const replacement: RelatedItem = kind === "external"
      ? { kind, title, url: "" }
      : kind === "log"
        ? { kind, title, slug: "" }
        : { kind, title, id: "" };
    onChange(items.map((item, itemIndex) => itemIndex === index ? replacement : item));
  };
  return <fieldset className="mt-5"><legend className="mb-2 font-semibold">関連ログ・参考リンク</legend><div className="space-y-4">{items.map((item, index) => <div key={index} className="rounded-xl border border-zinc-200 p-3"><div className="mb-3 flex items-center justify-between gap-3"><label className="flex-1 text-sm">種類<select value={item.kind} onChange={event => changeKind(index, event.target.value as RelatedItem["kind"])} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2"><option value="external">参考リンク</option><option value="log">関連ログ</option><option value="backlog">Backlog</option></select></label><button type="button" aria-label={`関連項目 ${index + 1}を削除`} onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))} className="mt-5 rounded-lg border px-3 py-2 text-sm">削除</button></div><label className="block text-sm">タイトル<input value={item.title} onChange={event => update(index, "title", event.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" /></label>{item.kind === "external" && <label className="mt-3 block text-sm">URL<input type="url" value={item.url} onChange={event => update(index, "url", event.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" /></label>}{item.kind === "log" && <label className="mt-3 block text-sm">slug<input value={item.slug} onChange={event => update(index, "slug", event.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" /></label>}{item.kind === "backlog" && <label className="mt-3 block text-sm">ID<input value={item.id} onChange={event => update(index, "id", event.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" /></label>}</div>)}</div><button type="button" onClick={() => onChange([...items, { kind: "external", title: "", url: "" }])} className="mt-3 rounded-lg border border-zinc-300 px-3 py-2 text-sm">関連項目を追加</button></fieldset>;
}

export default function Home() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [categoryResult, setCategoryResult] = useState<CategoryResult | null>(null);
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputBaseHeightRef = useRef<number | null>(null);
  const [editingTitleSessionId, setEditingTitleSessionId] = useState<
    number | null
  >(null);
  const [titleInput, setTitleInput] = useState("");
  const [isAskingAI, setIsAskingAI] = useState(false);
  const [todoDraftingMessageId, setTodoDraftingMessageId] = useState<number | null>(null);
  const [todoDraft, setTodoDraft] = useState<{ title: string; content: string } | null>(null);
  const [todoDraftError, setTodoDraftError] = useState("");
  const [todoCreateError, setTodoCreateError] = useState("");
  const [isCreatingTodo, setIsCreatingTodo] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isGeneratingLog, setIsGeneratingLog] = useState(false);
  const [logDraft, setLogDraft] = useState<LogDraft | null>(null);
  const [isRegisteringLog, setIsRegisteringLog] = useState(false);
  // 登録中の印（状態が画面に反映される前の二重押しも止める）
  const registeringRef = useRef(false);
  const [registrationMessage, setRegistrationMessage] = useState("");
  // 下書き画面の、記事に載せる画像・動画の選択（掲載順）、系統の区別、AI の提案
  const [draftMediaIds, setDraftMediaIds] = useState<number[]>([]);
  const [draftSeriesKind, setDraftSeriesKind] = useState<SeriesKind | null>(null);
  const [draftSuggestion, setDraftSuggestion] = useState<string | null>(null);
  // 開いたとき（または最後に保存したとき）の中身。キャンセルで確認を出すかを決める
  const [draftBaseline, setDraftBaseline] = useState("");
  const [draftEverSaved, setDraftEverSaved] = useState(false);
  const [isRegeneratingLog, setIsRegeneratingLog] = useState(false);
  const [isOpeningDraft, setIsOpeningDraft] = useState(false);
  const [draftStatuses, setDraftStatuses] = useState<Record<number, DraftStatus>>({});
  // 下書きの有無を読めなかったセッション（「もう一度読む」を出す）
  const [draftStatusErrors, setDraftStatusErrors] = useState<Record<number, boolean>>({});
  const [isPostingInstagram, setIsPostingInstagram] = useState(false);
  const [instagramMessage, setInstagramMessage] = useState("");
  const sessionActionRunningRef = useRef(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [contextMenuSessionId, setContextMenuSessionId] = useState<
    number | null
  >(null);
  const [inputMode, setInputMode] = useState<"talk" | "write">("write"); // 開くたびに「書く」から始める（選択は保存しない）
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  // 全部失敗した送信のIDと、そのときの中身（同じ中身で送り直すときだけ同じIDを使い、二重にしない）
  const [composeRequest, setComposeRequest] = useState<ComposeRequest | null>(null);
  // 投稿ができた送信のIDと、その作業のID（失敗した分の再送先）
  const [createdRequests, setCreatedRequests] = useState<Record<string, number>>({});
  const [attachNotice, setAttachNotice] = useState("");
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [isMediaPanelOpen, setIsMediaPanelOpen] = useState(false);
  const [viewerItem, setViewerItem] = useState<MediaItem | null>(null);
  const [isDeletingMedia, setIsDeletingMedia] = useState(false);
  const [mediaDeleteError, setMediaDeleteError] = useState("");
  const newSessionIdRef = useRef<number | null>(null);
  // 添付が0になったとき、作業を切り替えたときは、全部失敗した送信を忘れる（次の送信は別のIDにする）
  useEffect(() => {
    if (attachments.length === 0) setComposeRequest(null);
  }, [attachments.length]);
  useEffect(() => {
    setComposeRequest(null);
  }, [activeSessionId]);
  const isRetryable = (item: Attachment) => item.requestId !== null && item.requestId in createdRequests;
  const sendableAttachments = attachments.filter((item) => !isRetryable(item));
  // 動画のサムネイルを作っている間と、作れなかった動画がある間は送らない
  const attachBlockReason = sendBlockReason(sendableAttachments);
  // 送信の途中でできたサムネイルも読めるように、最新の添付を持っておく
  const attachmentsRef = useRef(attachments);
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const titleLongPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;

    if (inputBaseHeightRef.current === null) {
      inputBaseHeightRef.current = textarea.getBoundingClientRect().height;
    }
    textarea.style.height = "auto";
    const maxHeight = Number.parseFloat(window.getComputedStyle(textarea).maxHeight);
    textarea.style.height = `${Math.max(inputBaseHeightRef.current, Math.min(textarea.scrollHeight, maxHeight))}px`;
  }, [input]);
  const latestAssistantRef = useRef<HTMLDivElement>(null);
  const pendingScrollRef = useRef<"bottom" | "assistant" | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCreateTodoFromMessage = async (message: Message) => {
    if (!activeSession || todoDraftingMessageId !== null) return;
    setTodoDraftingMessageId(message.id);
    // 前後の文脈は本文のある投稿だけから取る
    const textMessages = activeSession.messages.filter((item) => item.content.trim() !== "");
    const index = textMessages.findIndex((item) => item.id === message.id);
    const context = textMessagesForAI(textMessages.slice(Math.max(0, index - 3), Math.min(textMessages.length, index + 4)));
    let draft = { title: message.content.trim().split(/\r?\n/u)[0].slice(0, 300) || "チャットから作成したTODO", content: message.content };
    let generationError = "";
    try {
      const response = await fetch("/api/todos/draft", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selected: { role: message.role, content: message.content }, context }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.draft?.title !== "string" || typeof data.draft?.content !== "string") {
        throw new Error(data.error ?? "TODO案の生成に失敗しました");
      }
      draft = data.draft;
    } catch (error) {
      generationError = error instanceof Error ? error.message : "TODO案の生成に失敗しました";
    } finally {
      setTodoDraftingMessageId(null);
    }
    setTodoDraft(draft);
    setTodoDraftError(generationError);
    setTodoCreateError("");
  };

  const handleRegisterTodo = async () => {
    if (!todoDraft || isCreatingTodo) return;
    setIsCreatingTodo(true);
    setTodoCreateError("");
    try {
      const response = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(todoDraft),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "チケットの作成に失敗しました");
      setTodoDraft(null);
      setTodoDraftError("");
      setTodoCreateError("");
    } catch (error) {
      setTodoCreateError(error instanceof Error ? error.message : "チケットの作成に失敗しました");
    } finally {
      setIsCreatingTodo(false);
    }
  };

  const handleCloseTodoDialog = () => {
    if (isCreatingTodo) return;
    setTodoDraft(null);
    setTodoDraftError("");
    setTodoCreateError("");
  };

  // 保存済みデータを読み込む
  // 保存済みセッションを読み込む
  useEffect(() => {
    const loadSessions = async () => {
      try {
        const response = await fetch("/api/sessions");

        if (!response.ok) {
          throw new Error("セッションの取得に失敗しました");
        }

        const data = await response.json();

        const loadedSessions: Session[] = data.sessions.map(
          (session: {
            id: number;
            title: string;
            log_type: "work" | "experience" | "development";
            slug: string;
            log_generated: boolean;
          }) => ({
            // DB の bigint は文字列で届くので、画面では数値にそろえる（送信結果の ID と比べるため）
            id: Number(session.id),
            title: session.title,
            logType: session.log_type,
            slug: session.slug,
            persistedSlug: session.slug,
            logGenerated: session.log_generated,
            messages: [],
          }),
        );

        setSessions(loadedSessions);

      } catch (error) {
        console.error(error);
      }
    };

    loadSessions();
  }, []);

  // アクティブなセッションを取得
  const activeSession = sessions.find(
    (session) => session.id === activeSessionId,
  );
  // 作業ごとの写真・動画（追加順）
  const activeSessionMedia = activeSession?.messages.flatMap((message) => message.media ?? []) ?? [];

  // 選択したセッションのメッセージを読み込む
  useEffect(() => {
    if (activeSessionId === null) return;
    // 写真・動画の送信で作った作業は、画面の内容が最新なので読み直さない
    if (newSessionIdRef.current === activeSessionId) {
      newSessionIdRef.current = null;
      return;
    }

    const loadMessages = async () => {
      try {
        const response = await fetch(
          `/api/sessions/${activeSessionId}/messages`,
        );

        if (!response.ok) {
          throw new Error("メッセージの取得に失敗しました");
        }

        const data = await response.json();

        const messages: Message[] = data.messages.map(
          (message: {
            id: number;
            role: "user" | "assistant";
            content: string;
            sources?: unknown;
            media?: unknown;
          }) => ({
            id: Number(message.id),
            role: message.role,
            content: message.content,
            sources: parseChatSources(message.sources) ?? [],
            media: toMediaItems(message.media),
          }),
        );

        setSessions((current) =>
          current.map((session) =>
            session.id === activeSessionId
              ? {
                  ...session,
                  messages,
                }
              : session,
          ),
        );
      } catch (error) {
        console.error(error);
      }
    };

    loadMessages();
  }, [activeSessionId]);

  //最新メッセージまで自動スクロール
  useEffect(() => {
    const mode = pendingScrollRef.current;

    if (!mode) return;

    const container = messagesContainerRef.current;

    if (!container) return;

    if (mode === "bottom") {
      container.scrollTop = container.scrollHeight;
    }

    if (mode === "assistant") {
      const assistant = latestAssistantRef.current;

      if (!assistant) return;

      container.scrollTop = assistant.offsetTop - container.offsetTop;
    }

    pendingScrollRef.current = null;
  }, [activeSession?.messages.length]);

  // 新しいセッションを作り、APIが返した情報を画面用の型にする
  const createSession = async (): Promise<Session> => {
    const response = await fetch("/api/sessions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: createTitle(),
        logType: "work",
        slug: "",
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error ?? "セッションの作成に失敗しました");
    }

    const session: Session = {
      // DB の bigint は文字列で届くので、画面では数値にそろえる
      id: Number(data.session.id),
      title: data.session.title,
      logType: data.session.log_type,
      slug: data.session.slug,
      persistedSlug: data.session.slug,
      logGenerated: data.session.log_generated,
      messages: [],
    };

    return session;
  };

  // 一覧操作では従来どおり、その場で新規セッションを作る
  const handleCreateSession = async () => {
    try {
      const session = await createSession();
      setSessions((current) => [session, ...current]);
      setActiveSessionId(session.id);
      setInput("");
    } catch (error) {
      console.error(error);
    }
  };

  // 初回メッセージの場合だけ、送信前にセッションを確保する
  const ensureSessionForMessage = async () => {
    if (activeSessionId !== null) return activeSessionId;

    const session = await createSession();
    setSessions((current) => [session, ...current]);
    setActiveSessionId(session.id);
    return session.id;
  };

  // ログ生成済みを切り替える
  const toggleLogGenerated = async (sessionId: number) => {
    const session = sessions.find((session) => session.id === sessionId);

    if (!session) return;

    const logGenerated = !session.logGenerated;

    try {
      const response = await fetch(`/api/sessions/${sessionId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          logGenerated,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "ログ生成状態の更新に失敗しました");
      }

      setSessions((current) =>
        current.map((session) =>
          session.id === sessionId
            ? {
                ...session,
                logGenerated: data.session.log_generated,
              }
            : session,
        ),
      );
    } catch (error) {
      console.error(error);
    }
  };
  /**
   * 選んだ写真・動画を、上限の範囲で添付の一覧に積み足す。
   *
   * 1. 上限を超える分は、理由を表示して外す
   * 2. 残りを一覧に足す（写真はその場でプレビューを作る）
   * 3. 動画は、裏でサムネイルを作って差し替える
   *
   * @example
   * handleAddFiles(event.target.files); // => 添付の一覧が増える
   */
  const handleAddFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const { accepted, rejected } = selectAttachments(sendableAttachments.length, Array.from(files));
    setAttachNotice(rejected.map(({ name, reason }) => `${name}: ${reason}`).join("\n"));

    const added: Attachment[] = accepted.map(({ file, kind }) => ({
      localId: crypto.randomUUID(),
      file,
      kind,
      previewUrl: kind === "image" ? URL.createObjectURL(file) : null,
      thumb: null,
      // 動画はサムネイルができるまで送らない
      thumbStatus: kind === "video" ? "pending" : "ready",
      clientMediaId: crypto.randomUUID(),
      requestId: null,
      position: null,
      status: "idle",
      error: "",
    }));
    setAttachments((current) => [...current, ...added]);

    for (const item of added.filter(({ kind }) => kind === "video")) {
      void createVideoThumbnail(item.file).then((thumb) => {
        // 作れなかった動画は、黙って送らずに理由を出す（外すまで送信を止める）
        setAttachments((current) => current.map((attachment) =>
          attachment.localId !== item.localId
            ? attachment
            : thumb
              ? { ...attachment, thumb, thumbStatus: "ready", previewUrl: URL.createObjectURL(thumb) }
              : { ...attachment, thumbStatus: "failed" }));
      });
    }
  };

  const handleRemoveAttachment = (localId: string) => {
    setAttachments((current) => current.filter((item) => {
      if (item.localId !== localId) return true;
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return false;
    }));
  };

  /**
   * 保存できた投稿を画面に反映する（新しい作業なら一覧に足して開く）。
   *
   * 1. 作業がまだ画面になければ、先頭に足す
   * 2. 投稿を足すか、同じ投稿を差し替える
   * 3. 作業を開いていなければ、その作業を開く
   *
   * @example
   * applyUploadResult(result); // => 会話にサムネイルつきの投稿が出る
   */
  const applyUploadResult = (result: UploadResult) => {
    const sessionId = Number(result.session.id);
    const message: Message = {
      id: Number(result.message.id),
      role: "user",
      content: result.message.content,
      media: toMediaItems(result.message.media),
    };

    setSessions((current) => {
      const base = current.some((session) => session.id === sessionId)
        ? current
        : [{
            id: sessionId,
            title: result.session.title,
            logType: result.session.log_type,
            slug: result.session.slug,
            persistedSlug: result.session.slug,
            logGenerated: result.session.log_generated,
            messages: [],
          }, ...current];
      const updated = base.map((session) => session.id !== sessionId ? session : {
        ...session,
        messages: session.messages.some((item) => item.id === message.id)
          ? session.messages.map((item) => item.id === message.id ? message : item)
          : [...session.messages, message],
      });
      return moveSessionToFront(updated, sessionId);
    });
    setActiveSessionId((current) => {
      if (current !== null) return current;
      newSessionIdRef.current = sessionId;
      return sessionId;
    });
  };

  /**
   * 写真・動画を1個ずつ保存し、成功した数と保存先の作業を返す。
   *
   * 1. 1個ずつ送り、終わった数を表示する
   * 2. 成功した分は一覧から外し、画面に反映する
   * 3. 失敗した分は、理由をつけて一覧に残す
   *
   * @example
   * await runUploads(items, requestId, "本文", null); // => { succeeded: 2, sessionId: 94 }
   */
  const runUploads = async (items: Attachment[], requestId: string, content: string, startSessionId: number | null) => {
    let sessionId = startSessionId;
    let succeeded = 0;
    setUploadProgress({ done: 0, total: items.length });

    for (const [index, item] of items.entries()) {
      const position = item.position ?? index;
      // サムネイルは、押した時点ではなく送る直前の添付から読む
      const thumb = attachmentsRef.current.find((attachment) => attachment.localId === item.localId)?.thumb ?? item.thumb;
      setAttachments((current) => current.map((attachment) =>
        attachment.localId === item.localId ? { ...attachment, status: "uploading", error: "", requestId, position } : attachment));
      try {
        // サムネイルのない動画は送らない（一覧にサムネイルが出なくなるため）
        if (item.kind === "video" && !thumb) throw new Error(THUMB_FAILED_MESSAGE);
        const result = await uploadMedia({
          clientRequestId: requestId,
          clientMediaId: item.clientMediaId,
          kind: item.kind,
          file: item.file,
          thumb,
          position,
          sessionId,
          sessionTitle: createTitle(),
          content,
        });
        sessionId = Number(result.session.id);
        applyUploadResult(result);
        succeeded++;
        handleRemoveAttachment(item.localId);
      } catch (error) {
        setAttachments((current) => current.map((attachment) =>
          attachment.localId === item.localId
            ? { ...attachment, status: "failed", error: error instanceof Error ? error.message : "保存に失敗しました" }
            : attachment));
      }
      setUploadProgress({ done: index + 1, total: items.length });
    }

    setUploadProgress(null);
    return { succeeded, sessionId };
  };

  /**
   * 本文（空でもよい）と写真・動画を、1件の投稿として送る。
   *
   * 1. 送信のIDを決める（全部失敗した後の送り直しは同じID）
   * 2. 1個ずつ保存する
   * 3. 1個でも成功したら本文を消し、失敗分を再送の対象にする
   *
   * @example
   * await handleSendMedia(); // => 投稿が1件でき、入力欄が空になる
   */
  const handleSendMedia = async () => {
    if (isSending || isAskingAI || sendableAttachments.length === 0 || attachBlockReason) return;
    const snapshot = {
      content: input.trim(),
      mediaIds: sendableAttachments.map((item) => item.clientMediaId),
      sessionId: activeSessionId,
    };
    // 全部失敗した送信を、本文・添付・作業を変えずに送り直すときだけ、同じIDと同じ clientMediaId を使う。
    // 別の送信になるときは、IDも clientMediaId も作り直す（前の送信でサーバーに届いた写真と食い違わないように）
    const plan = planSend(composeRequest, snapshot, () => crypto.randomUUID());
    const { requestId } = plan;
    // 別の送信になるときは、前の送信で決めた順番も使わない
    const items = plan.reused
      ? sendableAttachments
      : sendableAttachments.map((item, index) => ({ ...item, position: null, clientMediaId: plan.mediaIds[index] }));
    if (!plan.reused) {
      // 画面の添付にも反映し、次の「何も変えない再送」と一致させる
      const renamed = new Map(items.map((item) => [item.localId, item.clientMediaId]));
      setAttachments((current) => current.map((attachment) =>
        renamed.has(attachment.localId) ? { ...attachment, clientMediaId: renamed.get(attachment.localId)! } : attachment));
    }
    setComposeRequest(null);
    setIsSending(true);

    try {
      const { succeeded, sessionId } = await runUploads(items, requestId, snapshot.content, activeSessionId);
      if (succeeded > 0 && sessionId !== null) {
        // 投稿ができたので本文は保存済み。失敗した分はこの投稿への再送になる
        setCreatedRequests((current) => ({ ...current, [requestId]: sessionId }));
        setInput("");
        setAttachNotice("");
        pendingScrollRef.current = "bottom";
      } else {
        // 全部失敗した。同じ中身のまま送り直すときは、このIDを使う
        setComposeRequest({ requestId, ...snapshot, mediaIds: plan.mediaIds });
      }
    } finally {
      setIsSending(false);
    }
  };

  /**
   * 失敗した写真・動画を、元の投稿に加えて送り直す。
   *
   * 1. 投稿ができた送信の、失敗した分を集める
   * 2. 送信ごとに、同じIDで送り直す
   *
   * @example
   * await handleRetryMedia(); // => 元の投稿の写真が増える
   */
  const handleRetryMedia = async () => {
    if (isSending || isAskingAI) return;
    const failed = attachments.filter((item) => item.status === "failed" && isRetryable(item));
    if (failed.length === 0) return;
    setIsSending(true);
    try {
      for (const requestId of [...new Set(failed.map((item) => item.requestId!))]) {
        await runUploads(failed.filter((item) => item.requestId === requestId), requestId, "", createdRequests[requestId]);
      }
    } finally {
      setIsSending(false);
    }
  };

  /**
   * 開いている写真・動画を、確認のうえで消す。
   *
   * 1. 確認を出し、キャンセルなら何もしない
   * 2. 削除の API を呼び、失敗したら理由を表示する
   * 3. 画面から消し、空になった本文なしの投稿も消す
   *
   * @example
   * await handleDeleteMedia(); // => 一覧と会話から消える
   */
  const handleDeleteMedia = async () => {
    // 送信中は消さない（同じ投稿への再送と重なると、保存先のファイルが残ることがある）
    if (!viewerItem || isDeletingMedia || isSending) return;
    const label = viewerItem.kind === "video" ? "動画" : "写真";
    if (!window.confirm(`この${label}を削除しますか？保存先のファイルも消え、元に戻せません。`)) return;

    setIsDeletingMedia(true);
    setMediaDeleteError("");
    try {
      const response = await fetch(`/api/media/${viewerItem.id}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : `${label}の削除に失敗しました`);

      const mediaId = viewerItem.id;
      setSessions((current) => current.map((session) => ({
        ...session,
        messages: session.messages.flatMap((message) => {
          if (!message.media?.some((item) => item.id === mediaId)) return [message];
          // 本文のない投稿は、写真・動画がなくなったら投稿ごと消える
          return data.messageDeleted ? [] : [{ ...message, media: message.media.filter((item) => item.id !== mediaId) }];
        }),
      })));
      setViewerItem(null);
    } catch (error) {
      setMediaDeleteError(error instanceof Error ? error.message : `${label}の削除に失敗しました`);
    } finally {
      setIsDeletingMedia(false);
    }
  };

  // 送信する
  const handleSend = async () => {
    if (sendableAttachments.length > 0) {
      await handleSendMedia();
      return;
    }

    const content = input.trim();

    if (!content || isSending || isAskingAI) {
      return;
    }

    setIsSending(true);

    try {
      const sessionId = await ensureSessionForMessage();
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          content,
          role: "user",
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "メッセージの保存に失敗しました");
      }

      setSessions((current) => {
        const updated = current.map((session) => {
          if (session.id !== sessionId) {
            return session;
          }

          return {
            ...session,
            messages: [
              ...session.messages,
              {
                id: Number(data.message.id),
                role: data.message.role,
                content: data.message.content,
              },
            ],
          };
        });

        return moveSessionToFront(updated, sessionId);
      });

      setInput("");
      pendingScrollRef.current = "bottom";
    } catch (error) {
      console.error(error);
    } finally {
      setIsSending(false);
    }
  };

  // AIに聞く
  const handleAskAI = async () => {
    const content = input.trim();

    // 写真・動画を添付している間は「話す」で送らない
    if (!content || isAskingAI || isSending || sendableAttachments.length > 0) return;

    setIsAskingAI(true);
    setCategoryResult(null);
    let messageSessionId: number | null = null;

    try {
      const sessionId = await ensureSessionForMessage();
      messageSessionId = sessionId;
      // ユーザーの発言をDBに保存
      const userResponse = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          content,
          role: "user",
        }),
      });

      const userData = await userResponse.json();

      if (!userResponse.ok) {
        throw new Error(userData.error ?? "メッセージの保存に失敗しました");
      }

      setInput("");

      const userMessage: Message = {
        id: Number(userData.message.id),
        role: userData.message.role,
        content: userData.message.content,
      };

      // 画面にもユーザーの発言を追加
      setSessions((current) => {
        const updated = current.map((session) => {
          if (session.id !== sessionId) {
            return session;
          }

          return {
            ...session,
            messages: [...session.messages, userMessage],
          };
        });

        return moveSessionToFront(updated, sessionId);
      });

      // AIに送る会話
      const currentMessages =
        sessions.find((session) => session.id === sessionId)?.messages ??
        [];

      const messagesForAI = textMessagesForAI([...currentMessages, userMessage]);

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: messagesForAI,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "AIへの問い合わせに失敗しました");
      }

      const categoryIds = Array.isArray(data.categoryIds)
        ? data.categoryIds.filter((id: unknown): id is CategoryId =>
          typeof id === "string" && CATEGORIES.some((category) => category.id === id))
        : [];
      const status = ["classified", "unclassified", "invalid_output", "error"].includes(data.categoryClassification)
        ? data.categoryClassification as CategoryResult["status"]
        : categoryIds.length > 0 ? "classified" : "unclassified";
      setCategoryResult({ sessionId, categoryIds, status });

      // AIの返答をDBに保存
      const assistantResponse = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sessionId,
          content: data.content,
          role: "assistant",
          sources: parseChatSources(data.sources) ?? [],
        }),
      });

      const assistantData = await assistantResponse.json();

      if (!assistantResponse.ok) {
        throw new Error(assistantData.error ?? "AIの返答の保存に失敗しました");
      }

      const assistantMessage: Message = {
        id: Number(assistantData.message.id),
        role: assistantData.message.role,
        content: assistantData.message.content,
        sources: parseChatSources(assistantData.message.sources) ?? [],
      };

      // 画面にもAIの返答を追加
      setSessions((current) => {
        const updated = current.map((session) => {
          if (session.id !== sessionId) {
            return session;
          }

          return {
            ...session,
            messages: [...session.messages, assistantMessage],
          };
        });

        return moveSessionToFront(updated, sessionId);
      });
      pendingScrollRef.current = "assistant";
    } catch (error) {
      console.error(error);
      setCategoryResult(null);

      const errorMessage: Message = {
        id: Date.now(),
        role: "assistant",
        content: "AIへの問い合わせに失敗しました。",
      };

      setSessions((current) =>
        current.map((session) => {
          if (session.id !== messageSessionId) {
            return session;
          }

          return {
            ...session,
            messages: [...session.messages, errorMessage],
          };
        }),
      );
    } finally {
      setIsAskingAI(false);
    }
  };

  // セッションの保存済みの下書きの有無と、登録の状態を読む
  const loadDraftStatus = async (sessionId: number) => {
    try {
      const response = await fetch(`/api/sessions/${sessionId}/draft`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "下書きを読めませんでした");
      setDraftStatuses((current) => ({ ...current, [sessionId]: { hasDraft: data.draft !== null, registration: data.registration ?? null } }));
      setDraftStatusErrors((current) => ({ ...current, [sessionId]: false }));
      return data as { draft: { draft: LogDraft; mediaIds: number[]; seriesKind: SeriesKind | null } | null; registration: DraftStatus["registration"] };
    } catch (error) {
      console.error(error);
      setDraftStatusErrors((current) => ({ ...current, [sessionId]: true }));
      return null;
    }
  };

  useEffect(() => {
    if (activeSessionId === null) return;
    void loadDraftStatus(activeSessionId);
  }, [activeSessionId]);

  const activeDraftStatus = activeSessionId === null ? undefined : draftStatuses[activeSessionId];
  // 登録を始めた後は、slug とログ種別を変えられない
  const isRegistrationLocked = !!activeDraftStatus?.registration;

  /** 下書き画面を、渡した中身で開く（開いた時点の中身を、変更の比べる元にする） */
  const openDraftEditor = (draft: LogDraft, mediaIds: number[], seriesKind: SeriesKind | null, suggestion: string | null, everSaved: boolean) => {
    setLogDraft(draft);
    setDraftMediaIds(mediaIds);
    setDraftSeriesKind(seriesKind);
    setDraftSuggestion(suggestion);
    setDraftBaseline(draftFingerprint({ draft, mediaIds, seriesKind }));
    setDraftEverSaved(everSaved);
  };

  const closeDraftEditor = () => {
    setLogDraft(null);
    setDraftMediaIds([]);
    setDraftSeriesKind(null);
    setDraftSuggestion(null);
    setDraftBaseline("");
  };

  //ログ生成
  const handleGenerateLog = async () => {
    if (!activeSession || isGeneratingLog) return;

    setIsGeneratingLog(true);
    setLogDraft(null);
    setRegistrationMessage("");

    try {
      // 下書きは作るだけで、保存は「登録」のとき
      const response = await fetch("/api/log", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messages: textMessagesForAI(activeSession.messages),
          logType: activeSession.logType,
          slug: activeSession.slug,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "ログの生成に失敗しました");
      }

      if (!data.draft || typeof data.draft !== "object") throw new Error("AIの応答にログデータがありません");

      // ログを生成した印だけを保存する（slug とログ種別は「登録」で保存する）
      const updateResponse = await fetch(`/api/sessions/${activeSession.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          logGenerated: true,
        }),
      });

      const updateData = await updateResponse.json();

      if (!updateResponse.ok) {
        throw new Error(updateData.error ?? "セッションの保存に失敗しました");
      }

      // 画面側も更新
      setSessions((currentSessions) =>
        currentSessions.map((session) =>
          session.id === activeSession.id
            ? {
                ...session,
                logGenerated: true,
              }
            : session,
        ),
      );
      openDraftEditor(data.draft as LogDraft, [], null, data.suggestion?.series ?? null, false);
    } catch (error) {
      console.error(error);

      setRegistrationMessage(error instanceof Error ? error.message : "ログの生成に失敗しました");
    } finally {
      setIsGeneratingLog(false);
    }
  };

  // 保存済みの下書きを、AI を使わずに開く
  const handleOpenDraft = async () => {
    if (!activeSession || isOpeningDraft) return;
    setIsOpeningDraft(true);
    setRegistrationMessage("");
    const data = await loadDraftStatus(activeSession.id);
    setIsOpeningDraft(false);
    if (!data?.draft) {
      setRegistrationMessage("下書きを読めませんでした。もう一度押してください");
      return;
    }
    // 消された画像・動画は、消したときに DB の選択からも外れている
    openDraftEditor(data.draft.draft, data.draft.mediaIds, data.draft.seriesKind, null, true);
  };

  // AI でテキストだけを作り直す（画像・動画の選択と順番、slug は残す）
  const handleRegenerateLog = async () => {
    if (!activeSession || !logDraft || isRegeneratingLog) return;
    if (!window.confirm("AI でテキストを作り直します。今の下書きのテキストは置き換わります（写真・動画の選択と slug は残ります）。よろしいですか？")) return;
    setIsRegeneratingLog(true);
    setRegistrationMessage("");
    try {
      const response = await fetch("/api/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: textMessagesForAI(activeSession.messages), logType: logDraft.type, slug: logDraft.slug }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "ログの作り直しに失敗しました");
      if (!data.draft || typeof data.draft !== "object") throw new Error("AIの応答にログデータがありません");
      setLogDraft({ ...(data.draft as LogDraft), slug: logDraft.slug });
      if (logDraft.slug === "" && data.suggestion?.series) setDraftSuggestion(data.suggestion.series);
    } catch (error) {
      setRegistrationMessage(`作り直せませんでした（下書きは変わっていません）：${error instanceof Error ? error.message : "不明なエラー"}`);
    } finally {
      setIsRegeneratingLog(false);
    }
  };

  // 下書き画面を閉じる（最後の保存より後の変更は捨てる）
  const handleCancelDraft = () => {
    if (!logDraft || !activeSession) return;
    const changed = draftFingerprint({ draft: logDraft, mediaIds: draftMediaIds, seriesKind: draftSeriesKind }) !== draftBaseline;
    if (changed && !window.confirm("保存していない変更を捨てて閉じますか？")) return;
    // 一度も保存していなければ、セッションの slug を生成前（保存されていた値）に戻す
    if (!draftEverSaved) {
      setSessions((current) => current.map((session) => session.id === activeSession.id ? { ...session, slug: session.persistedSlug } : session));
    }
    setRegistrationMessage("");
    closeDraftEditor();
  };

  // ログをサイトに登録（下書きを保存してから、登録先ブランチにコミットする）
  const handleRegisterLog = async () => {
    if (!logDraft || !activeSession || isRegisteringLog || registeringRef.current) return;
    if (logDraft.slug === "") {
      setRegistrationMessage("slug を選んでください（系統の候補から選ぶか、新しい系統の名前を入れてください）");
      return;
    }

    registeringRef.current = true;
    setIsRegisteringLog(true);
    setRegistrationMessage("");
    const sessionId = activeSession.id;
    const draft = logDraft;
    const mediaIds = draftMediaIds;

    try {
      // 1. 押した時点の下書きを保存する（失敗したら登録しない）
      const saveResponse = await fetch(`/api/sessions/${sessionId}/draft`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft, mediaIds, seriesKind: draftSeriesKind }),
      });
      const saveData = await saveResponse.json().catch(() => ({}));
      if (!saveResponse.ok) throw new Error(`下書きを保存できませんでした（サイトには登録していません）：${saveData.error ?? "不明なエラー"}`);
      setDraftBaseline(draftFingerprint({ draft, mediaIds, seriesKind: draftSeriesKind }));
      setDraftEverSaved(true);
      setSessions((current) => current.map((session) => session.id === sessionId ? { ...session, slug: draft.slug, persistedSlug: draft.slug, logType: draft.type } : session));
      setDraftStatuses((current) => ({ ...current, [sessionId]: { hasDraft: true, registration: current[sessionId]?.registration ?? null } }));

      // 2. 登録する。確認が要るときは、本人に確かめてから送り直す
      let confirmed: RegistrationConfirmation[] = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch("/api/register-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, draft, mediaIds, confirmed }),
        });
        const data = await response.json().catch(() => ({}));
        if (response.status === 409 && Array.isArray(data.confirmations)) {
          if (!window.confirm(confirmationMessage(data.confirmations, draft.slug))) {
            setRegistrationMessage("登録をキャンセルしました（下書きは保存されています）。");
            return;
          }
          confirmed = [...new Set([...confirmed, ...data.confirmations])];
          continue;
        }
        if (!response.ok) throw new Error(data.error ?? "サイトへの登録に失敗しました");
        setRegistrationMessage(`✓ サイトに登録しました：${data.file}`);
        closeDraftEditor();
        return;
      }
      throw new Error("確認が続いたため、登録を止めました。もう一度「登録」を押してください");
    } catch (error) {
      setRegistrationMessage(
        error instanceof Error ? error.message : "サイトへの登録に失敗しました",
      );
    } finally {
      registeringRef.current = false;
      setIsRegisteringLog(false);
      void loadDraftStatus(sessionId);
    }
  };

  const handlePostInstagram = async () => {
    if (!activeSession || sessionActionRunningRef.current) return;

    sessionActionRunningRef.current = true;
    setIsPostingInstagram(true);
    setInstagramMessage("");

    try {
      const response = await fetch("/api/post-instagram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: activeSession.slug, logType: activeSession.logType }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "通信エラーが発生しました");

      setInstagramMessage(`✓ ${data.imageCount}枚をInstagramへ投稿しました${data.truncated ? `。画像が${data.totalImageCount}枚あるため、先頭10枚を投稿しました` : ""}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "不明なエラー";
      setInstagramMessage(message === "ログが登録されていません" || message === "追加する画像がありません"
        ? message
        : `Instagram投稿に失敗しました：${message}`);
    } finally {
      setIsPostingInstagram(false);
      sessionActionRunningRef.current = false;
    }
  };

  const updateDraft = (key: string, value: unknown) => setLogDraft(current => current ? { ...current, [key]: value } : current);
  const changeDraftType = (type: LogType) => {
    if (!logDraft || type === logDraft.type) return;
    const next = emptyLogDraft(type, LOG_CATEGORIES[type][0], logDraft.slug);
    setLogDraft({ ...next, createdAt: logDraft.createdAt, title: logDraft.title, related: logDraft.related });
  };
  const changeDraftCategory = (category: string) => {
    if (!logDraft) return;
    const next = emptyLogDraft(logDraft.type, category, logDraft.slug);
    setLogDraft({ ...next, createdAt: logDraft.createdAt, title: logDraft.title, related: logDraft.related });
  };

  // タイトル編集開始
  const startEditingTitle = (session: Session) => {
    setTitleInput(session.title);
    setEditingTitleSessionId(session.id);
  };

  const saveTitle = async () => {
    const title = titleInput.trim();

    if (!title || editingTitleSessionId === null) {
      setEditingTitleSessionId(null);
      return;
    }

    try {
      const response = await fetch(`/api/sessions/${editingTitleSessionId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "タイトルの更新に失敗しました");
      }

      setSessions((current) =>
        current.map((session) =>
          session.id === editingTitleSessionId
            ? {
                ...session,
                title,
              }
            : session,
        ),
      );

      setEditingTitleSessionId(null);
    } catch (error) {
      console.error(error);
    }
  };

  // タイトル編集キャンセル
  const cancelEditingTitle = () => {
    setEditingTitleSessionId(null);
  };

  const clearTitleLongPress = () => {
    if (titleLongPressTimerRef.current) {
      clearTimeout(titleLongPressTimerRef.current);
      titleLongPressTimerRef.current = null;
    }
  };

  return (
    <main className="flex h-dvh bg-zinc-100 text-zinc-900">
      {/* 左：セッション一覧 */}
      <aside className="hidden w-64 flex-col border-r border-zinc-200 bg-white md:flex">
        <div className="border-b border-zinc-200 p-4">
          <h1 className="text-lg font-semibold">Worktable</h1>
          <Link href="/todos" className="mt-2 block rounded-lg px-2 py-2 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900">
            TODO一覧
          </Link>
        </div>

        <div className="p-3">
          <button
            onClick={handleCreateSession}
            className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white hover:bg-zinc-700"
          >
            ＋ 新しい作業
          </button>
        </div>

        <nav className="space-y-1 px-3">
          {sessions.map((session) => (
            <div
              key={session.id}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                session.id === activeSessionId
                  ? "bg-zinc-100"
                  : "hover:bg-zinc-50"
              }`}
            >
              {editingTitleSessionId === session.id ? (
                <>
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(event) => setTitleInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        saveTitle();
                      }

                      if (event.key === "Escape") {
                        cancelEditingTitle();
                      }
                    }}
                    autoFocus
                    className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 text-sm outline-none focus:border-zinc-500"
                  />

                  <button
                    type="button"
                    onClick={saveTitle}
                    className="shrink-0 text-zinc-500 hover:text-zinc-900"
                    title="保存"
                  >
                    ✓
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSessionId(session.id);
                      setEditingTitleSessionId(null);
                    }}
                    onDoubleClick={() => {
                      startEditingTitle(session);
                    }}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {session.title}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleLogGenerated(session.id)}
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                      session.logGenerated
                        ? "bg-green-100 text-green-700"
                        : "bg-zinc-100 text-zinc-500"
                    }`}
                  >
                    {session.logGenerated ? "ログ生成済み" : "未生成"}
                  </button>
                </>
              )}
            </div>
          ))}
        </nav>
      </aside>

      {/* 右：作業スペース */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* ヘッダー */}{" "}
        <header className="border-b border-zinc-200 bg-white px-4 py-3 md:px-6 md:py-4">
          {" "}
          <div className="flex items-center justify-between gap-3">
            {" "}
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {" "}
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="shrink-0 rounded-lg p-2 text-xl text-zinc-600 hover:bg-zinc-100 md:hidden"
                aria-label="メニューを開く"
              >
                {" "}
                ☰{" "}
              </button>{" "}
              {activeSession && editingTitleSessionId === activeSession.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(event) => setTitleInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") saveTitle();
                      if (event.key === "Escape") cancelEditingTitle();
                    }}
                    autoFocus
                    className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-zinc-500"
                  />
                  <button
                    type="button"
                    onClick={() => setTitleInput("")}
                    aria-label="タイトル入力をクリア"
                    title="入力をクリア"
                    className="shrink-0 rounded px-1.5 py-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    ×
                  </button>
                  <button
                    type="button"
                    onClick={saveTitle}
                    aria-label="タイトルを保存"
                    title="保存"
                    className="shrink-0 rounded px-1.5 py-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    ✓
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditingTitle}
                    aria-label="タイトル編集をキャンセル"
                    title="キャンセル"
                    className="shrink-0 rounded px-1.5 py-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    ↩
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onDoubleClick={() => activeSession && startEditingTitle(activeSession)}
                  onTouchStart={() => {
                    if (!activeSession) return;
                    titleLongPressTimerRef.current = setTimeout(() => {
                      startEditingTitle(activeSession);
                      titleLongPressTimerRef.current = null;
                    }, 500);
                  }}
                  onTouchEnd={clearTitleLongPress}
                  onTouchMove={clearTitleLongPress}
                  onTouchCancel={clearTitleLongPress}
                  className="min-w-0 flex-1 truncate text-left text-sm font-medium"
                  aria-label={`タイトル: ${activeSession?.title ?? "作業"}。編集するには長押しまたはダブルクリック`}
                >
                  {activeSession?.title ?? "作業"}
                </button>
              )}{" "}
              {categoryResult?.sessionId === activeSessionId && (
                <span
                  aria-live="polite"
                  className="shrink-0 rounded-full bg-zinc-100 px-2 py-1 text-xs text-zinc-600"
                >
                  話題: {categoryResult.status === "error" || categoryResult.status === "invalid_output"
                    ? "判定エラー"
                    : categoryResult.categoryIds.length > 0
                    ? categoryResult.categoryIds
                      .map((id) => CATEGORIES.find(({ id: categoryId }) => categoryId === id)?.displayName)
                      .filter((name) => typeof name === "string")
                      .join("、") || "未判定"
                    : "未判定"}
                </span>
              )}{" "}
              {/* 書く／話す：タイトルの右側 */}{" "}
              <div className="flex shrink-0 rounded-lg bg-zinc-100 p-1">
                {" "}
                <button
                  type="button"
                  onClick={() => setInputMode("write")}
                  className={`rounded-md px-3 py-1.5 text-xs ${inputMode === "write" ? "bg-white font-medium text-zinc-900 shadow-sm" : "text-zinc-500"}`}
                >
                  {" "}
                  書く{" "}
                </button>{" "}
                <button
                  type="button"
                  onClick={() => setInputMode("talk")}
                  className={`rounded-md px-3 py-1.5 text-xs ${inputMode === "talk" ? "bg-white font-medium text-zinc-900 shadow-sm" : "text-zinc-500"}`}
                >
                  {" "}
                  話す{" "}
                </button>{" "}
              </div>{" "}
              {/* type／slug：PCのみ表示 */}{" "}
              {activeSession && (
                <div className="hidden items-center gap-2 lg:flex">
                  {" "}
                  <select
                    value={activeSession.logType}
                    disabled={isRegistrationLocked}
                    title={isRegistrationLocked ? "登録済みのため変えられません" : undefined}
                    onChange={(event) => {
                      const logType = event.target.value as
                        | "work"
                        | "experience"
                        | "development";
                      setSessions((current) =>
                        current.map((session) =>
                          session.id === activeSessionId
                            ? { ...session, logType }
                            : session,
                        ),
                      );
                    }}
                    className="rounded-md border border-zinc-300 px-2 py-1 text-sm disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500"
                  >
                    {" "}
                    <option value="work">work</option>{" "}
                    <option value="experience">experience</option>{" "}
                    <option value="development">development</option>{" "}
                  </select>{" "}
                  <input
                    value={activeSession.slug}
                    onChange={(event) => {
                      const slug = event.target.value;
                      setSessions((current) =>
                        current.map((session) =>
                          session.id === activeSessionId
                            ? { ...session, slug }
                            : session,
                        ),
                      );
                    }}
                    placeholder="slug"
                    readOnly={isRegistrationLocked}
                    title={isRegistrationLocked ? "登録済みのため変えられません" : undefined}
                    // 登録済みで変えられないときはグレーにする
                    className={`w-48 rounded-md border border-zinc-300 px-3 py-1 text-sm outline-none focus:border-zinc-500 ${isRegistrationLocked ? "cursor-not-allowed bg-zinc-100 text-zinc-500" : ""}`}
                  />{" "}
                </div>
              )}{" "}
            </div>{" "}
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {activeSession && (
                <button
                  type="button"
                  onClick={() => setIsMediaPanelOpen(true)}
                  className="rounded-xl border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100"
                  aria-label={`写真・動画の一覧（${activeSessionMedia.length}件）`}
                >
                  写真 {activeSessionMedia.length}
                </button>
              )}
              {activeDraftStatus?.hasDraft ? (
                <button
                  type="button"
                  onClick={() => void handleOpenDraft()}
                  disabled={isOpeningDraft || !activeSession}
                  className="hidden rounded-xl border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 md:block"
                >
                  {isOpeningDraft ? "開いています…" : "下書きを開く"}
                </button>
              ) : activeDraftStatus === undefined && activeSessionId !== null && draftStatusErrors[activeSessionId] ? (
                <div role="alert" className="hidden items-center gap-2 text-sm text-red-700 md:flex">
                  <span>下書きを読めませんでした</span>
                  <button type="button" onClick={() => void loadDraftStatus(activeSessionId)} className="rounded-xl border border-zinc-300 px-3 py-2 text-sm text-zinc-900 hover:bg-zinc-100">
                    もう一度読む
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGenerateLog}
                  disabled={isGeneratingLog || !activeSession || activeDraftStatus === undefined}
                  className="hidden rounded-xl border border-zinc-300 px-4 py-2 text-sm hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 md:block"
                >
                  {isGeneratingLog ? "生成中…" : "ログを生成"}
                </button>
              )}
              <button type="button" onClick={handlePostInstagram} disabled={!activeSession || isPostingInstagram} className="hidden md:block rounded-xl border border-zinc-300 px-3 py-2 text-sm hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40">
                {isPostingInstagram ? "Instagram投稿中…" : "Instagram投稿"}
              </button>
            </div>
          </div>{" "}
          {registrationMessage && !logDraft && <p role={registrationMessage.startsWith("✓") ? "status" : "alert"} className={`mx-auto mt-2 max-w-3xl text-sm ${registrationMessage.startsWith("✓") ? "text-green-700" : "text-red-700"}`}>{registrationMessage}</p>}
          {instagramMessage && <div role={instagramMessage.startsWith("✓") ? "status" : "alert"} className="mx-auto mt-2 max-w-3xl space-y-1 text-sm"><p>{instagramMessage}</p></div>}
        </header>
        {/* メッセージ */}
        <div
          ref={messagesContainerRef}
          className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6"
        >
          <div className="mx-auto max-w-3xl space-y-4">
            {!activeSession || activeSession.messages.length === 0 ? (
              <div className="flex min-h-[400px] items-center justify-center text-center text-zinc-400">
                <div>
                  <p className="text-lg">ここに雑に置いていこう。</p>
                  <p className="mt-2 text-sm">
                    思いついたこと、作業メモ、疑問など。
                  </p>
                </div>
              </div>
            ) : (
              activeSession?.messages.map((message, index) => {
                const isLatestAssistant =
                  message.role === "assistant" &&
                  index === activeSession.messages.length - 1;

                return (
                  <div
                    key={message.id}
                    ref={isLatestAssistant ? latestAssistantRef : undefined}
                    className={`whitespace-pre-wrap rounded-xl p-3 text-sm shadow-sm ${
                      message.role === "assistant" ? "bg-zinc-200" : "bg-white"
                    }`}
                  >
                    {message.content}
                    {message.sources && message.sources.length > 0 && (
                      <div className="mt-3 border-t border-zinc-300 pt-2">
                        <p className="mb-1 text-xs font-medium text-zinc-600">
                          参照したログ
                        </p>
                        <ul className="space-y-1">
                          {message.sources.map((source) => (
                            <li key={source.slug}>
                              <a
                                href={`https://mountain-book-dyeshop.vercel.app/logs/${encodeURIComponent(source.slug)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-blue-700 underline underline-offset-2 hover:text-blue-900"
                              >
                                {source.title}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <MessageMediaGrid media={message.media ?? []} onOpen={(item) => { setMediaDeleteError(""); setViewerItem(item); }} />
                    {message.content.trim() !== "" && (
                    <div className="mt-2 flex justify-end">
                      <button type="button" title="TODOを作成" aria-label={todoDraftingMessageId === message.id ? "TODOを生成中" : `${message.role === "user" ? "ユーザー" : "AI"}メッセージからTODOを作成`}
                        onClick={() => void handleCreateTodoFromMessage(message)}
                        disabled={todoDraftingMessageId !== null}
                        className="rounded-md p-1 text-zinc-500 hover:bg-zinc-300/60 hover:text-zinc-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-500 disabled:cursor-wait disabled:opacity-50"
                      ><svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M10 4v12M4 10h12" strokeLinecap="round" /></svg></button>
                    </div>
                    )}
                  </div>
                );
              })
            )}
      {logDraft && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3 md:p-6" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="log-editor-title" className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
              <div><h2 id="log-editor-title" className="text-lg font-semibold">ログ内容の確認・編集</h2><p className="text-sm text-zinc-500">「登録」を押すと、下書きを保存してからサイトに登録します。</p></div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium">ログ種別<select value={logDraft.type} disabled={isRegistrationLocked} onChange={e => changeDraftType(e.target.value as LogType)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2 disabled:bg-zinc-100">{(["work", "experience", "development"] as const).map(type => <option key={type}>{type}</option>)}</select></label>
                <label className="text-sm font-medium">カテゴリ<select value={logDraft.category} onChange={e => changeDraftCategory(e.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2">{LOG_CATEGORIES[logDraft.type].map(category => <option key={category}>{category}</option>)}</select></label>
                <div className="sm:col-span-2"><SeriesPicker logType={logDraft.type} category={logDraft.category} slug={logDraft.slug} seriesKind={draftSeriesKind} suggestion={draftSuggestion} locked={isRegistrationLocked} onSelect={(slug, kind, auto) => { updateDraft("slug", slug); setDraftSeriesKind(kind); if (auto) setDraftBaseline(baseline => withAutoSelectedSlug(baseline, slug, kind)); }} /></div>
                <label className="text-sm font-medium">作成日<input type="date" value={logDraft.createdAt} onChange={e => updateDraft("createdAt", e.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" /></label>
                <label className="text-sm font-medium sm:col-span-2">タイトル<input value={logDraft.title} onChange={e => updateDraft("title", e.target.value)} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" /></label>
              </div>
              {logDraft.type !== "development" && <div className="mt-6 space-y-5">{Object.entries(groupDetails(CATEGORY_FIELDS[logDraft.type][logDraft.category] ?? [])).map(([group, fields]) => <fieldset key={group}><legend className="mb-2 font-semibold">{group}</legend><div className="grid gap-3 sm:grid-cols-2">{fields.map(field => { const index = (logDraft.details ?? []).findIndex(item => item.label === field.label); const value = index >= 0 ? logDraft.details![index].value : ""; return <label key={field.label} className="text-sm">{field.label}{field.options && field.options.length <= 5 ? <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">{["", ...field.options].map(option => <label key={option} className="inline-flex items-center gap-1"><input type="radio" name={`field-${field.label}`} checked={value === option} onChange={() => { const details = [...(logDraft.details ?? [])]; if (index >= 0) details[index] = { label: field.label, value: option }; else details.push({ label: field.label, value: option }); updateDraft("details", details); }} />{option || "未選択"}</label>)}</div> : field.options ? <select value={value} onChange={e => { const details = [...(logDraft.details ?? [])]; if (index >= 0) details[index] = { label: field.label, value: e.target.value }; else details.push({ label: field.label, value: e.target.value }); updateDraft("details", details); }} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2">{["", ...field.options].map(option => <option key={option}>{option}</option>)}</select> : <input value={value} onChange={e => { const details = [...(logDraft.details ?? [])]; if (index >= 0) details[index] = { label: field.label, value: e.target.value }; else details.push({ label: field.label, value: e.target.value }); updateDraft("details", details); }} className="mt-1 block w-full rounded-lg border border-zinc-300 p-2" />}</label>; })}</div></fieldset>)}</div>}
              {logDraft.type === "work" && <><label className="mt-5 block text-sm">取り組み方<textarea value={logDraft.approach ?? ""} onChange={e => updateDraft("approach", e.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-zinc-300 p-2" /></label><label className="mt-4 block text-sm">結果<textarea value={logDraft.result ?? ""} onChange={e => updateDraft("result", e.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-zinc-300 p-2" /></label></>}
              {logDraft.type === "development" && <>{(["purpose", "policy", "result"] as const).map(key => <label key={key} className="mt-4 block text-sm">{({ purpose: "目的", policy: "方針", result: "結果" })[key]}<textarea value={String(logDraft[key] ?? "")} onChange={e => updateDraft(key, e.target.value)} className="mt-1 min-h-24 w-full rounded-lg border border-zinc-300 p-2" /></label>)}</>}
              {(logDraft.type === "work" || logDraft.type === "experience") && <ArrayEditor title="気づき・考察" items={(logDraft.insights as string[]) ?? []} onChange={items => updateDraft("insights", items)} />}
              {(logDraft.type === "work" || logDraft.type === "development") && <ArrayEditor title="次にやること" items={(logDraft.next as string[]) ?? []} onChange={items => updateDraft("next", items)} />}
              {logDraft.type === "development" && <ArrayEditor title="手順" items={(logDraft.steps as string[]) ?? []} onChange={items => updateDraft("steps", items)} />}
              {logDraft.type === "development" && <ArrayEditor title="実行内容" items={(logDraft.execution as { title: string; body: string }[]).map(x => `${x.title}\n${x.body}`)} onChange={items => updateDraft("execution", items.map(item => { const [title = "", ...body] = item.split("\n"); return { title, body: body.join("\n") }; }))} />}
              <RelatedEditor items={logDraft.related} onChange={items => updateDraft("related", items)} />
              <MediaPicker media={activeSessionMedia} selected={draftMediaIds} onChange={setDraftMediaIds} disabled={isRegisteringLog} />
              {registrationMessage && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{registrationMessage}</p>}
            </div>
            <footer className="flex flex-wrap justify-end gap-3 border-t border-zinc-200 px-5 py-4"><button type="button" onClick={() => void handleRegenerateLog()} disabled={isRegisteringLog || isRegeneratingLog} className="mr-auto rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50">{isRegeneratingLog ? "作り直し中…" : "AIで作り直す"}</button><button type="button" onClick={handleCancelDraft} disabled={isRegisteringLog || isRegeneratingLog} className="rounded-lg border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50">キャンセル</button><button type="button" onClick={() => void handleRegisterLog()} disabled={isRegisteringLog || isRegeneratingLog} className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{isRegisteringLog ? "登録中…" : "登録"}</button></footer>
          </section>
        </div>
      )}
            <div ref={messagesEndRef} />
          </div>
        </div>
        {/* 入力 */}
        <div className="shrink-0 border-t border-zinc-200 bg-white p-3 md:p-4">
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            <AttachmentTray
              items={attachments}
              retryable={isRetryable}
              onRemove={handleRemoveAttachment}
              onRetry={() => void handleRetryMedia()}
              disabled={isSending || isAskingAI}
            />
            {attachNotice && <p role="alert" className="whitespace-pre-wrap text-xs text-red-700">{attachNotice}</p>}
            {uploadProgress && (
              <p role="status" aria-live="polite" className="text-xs text-zinc-600">
                写真・動画を送信中：{uploadProgress.done}／{uploadProgress.total}
              </p>
            )}
            {inputMode === "talk" && sendableAttachments.length > 0 && (
              <p className="text-xs text-zinc-600">写真・動画は「書く」で送信できます。</p>
            )}
            {inputMode === "write" && attachBlockReason && (
              <p role="status" className="text-xs text-zinc-600">{attachBlockReason}</p>
            )}
            <textarea
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  if (window.innerWidth < 768) {
                    return;
                  }

                  event.preventDefault();

                  if (inputMode === "talk") {
                    handleAskAI();
                  } else {
                    handleSend();
                  }
                }
              }}
              placeholder="ここに雑に書く……"
              disabled={isSending || isAskingAI}
              className="min-h-12 max-h-[10.5rem] w-full resize-none overflow-y-auto rounded-xl border border-zinc-300 px-4 py-3 text-base outline-none focus:border-zinc-500 disabled:bg-zinc-100 md:text-sm"
            />

            <div className="flex gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  handleAddFiles(event.target.files);
                  // 同じファイルをもう一度選べるように空にする
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isSending || isAskingAI}
                aria-label="写真・動画を添付"
                className="shrink-0 rounded-xl border border-zinc-300 px-4 py-2 text-lg leading-none text-zinc-700 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                ＋
              </button>
              <button
                onClick={inputMode === "talk" ? handleAskAI : handleSend}
                disabled={
                  isSending ||
                  isAskingAI ||
                  (inputMode === "talk"
                    ? !input.trim() || sendableAttachments.length > 0
                    : (!input.trim() && sendableAttachments.length === 0) || attachBlockReason !== null)
                }
                className="w-full rounded-xl bg-zinc-900 px-5 py-2 text-sm text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isAskingAI || isSending ? "送信中…" : "送信"}
              </button>
            </div>
          </div>
        </div>
      </section>
      {isSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          {/* 背景 */}
          <button
            type="button"
            aria-label="メニューを閉じる"
            onClick={() => setIsSidebarOpen(false)}
            className="absolute inset-0 bg-black/30"
          />

          {/* サイドバー */}
          <aside className="relative z-10 flex h-full w-72 flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-200 p-4">
              <div>
                <h1 className="text-lg font-semibold">Worktable</h1>
                <Link href="/todos" onClick={() => setIsSidebarOpen(false)} className="mt-2 inline-block rounded-lg px-2 py-2 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900">
                  TODO一覧
                </Link>
              </div>

              <button
                type="button"
                onClick={() => setIsSidebarOpen(false)}
                className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100"
              >
                ×
              </button>
            </div>

            <div className="p-3">
              <button
                type="button"
                onClick={() => {
                  handleCreateSession();
                  setIsSidebarOpen(false);
                }}
                className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white"
              >
                ＋ 新しい作業
              </button>
            </div>

            <nav className="space-y-1 overflow-y-auto px-3">
              {sessions.map((session) => (
                <div key={session.id}>
                  {editingTitleSessionId === session.id ? (
                    <div className="flex items-center gap-2 rounded-lg bg-zinc-100 p-2">
                      <input
                        type="text"
                        value={titleInput}
                        onChange={(event) => setTitleInput(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            saveTitle();
                          }

                          if (event.key === "Escape") {
                            cancelEditingTitle();
                          }
                        }}
                        autoFocus
                        className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500"
                      />

                      <button
                        type="button"
                        onClick={saveTitle}
                        className="shrink-0 rounded-lg px-2 py-2 text-zinc-600 hover:bg-white hover:text-zinc-900"
                      >
                        ✓
                      </button>

                      <button
                        type="button"
                        onClick={cancelEditingTitle}
                        className="shrink-0 rounded-lg px-2 py-2 text-zinc-500 hover:bg-white"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSessionId(session.id);
                        setEditingTitleSessionId(null);
                        setIsSidebarOpen(false);
                      }}
                      onTouchStart={() => {
                        longPressTimerRef.current = setTimeout(() => {
                          setContextMenuSessionId(session.id);
                        }, 500);
                      }}
                      onTouchEnd={() => {
                        if (longPressTimerRef.current) {
                          clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = null;
                        }
                      }}
                      onTouchMove={() => {
                        if (longPressTimerRef.current) {
                          clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = null;
                        }
                      }}
                      className={`w-full select-none rounded-lg px-3 py-3 text-left text-sm ${
                        session.id === activeSessionId
                          ? "bg-zinc-100 font-medium"
                          : "hover:bg-zinc-100"
                      }`}
                    >
                      {session.title}
                    </button>
                  )}
                </div>
              ))}
            </nav>
            {contextMenuSessionId !== null && (
              <div className="border-t border-zinc-200 p-3">
                <div className="mb-2 text-xs text-zinc-500">
                  {
                    sessions.find(
                      (session) => session.id === contextMenuSessionId,
                    )?.title
                  }
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const session = sessions.find(
                      (session) => session.id === contextMenuSessionId,
                    );

                    if (!session) return;

                    startEditingTitle(session);
                    setContextMenuSessionId(null);
                  }}
                  className="w-full rounded-lg px-3 py-3 text-left text-sm hover:bg-zinc-100"
                >
                  名前を変更
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setContextMenuSessionId(null);
                  }}
                  className="mt-1 w-full rounded-lg px-3 py-3 text-left text-sm text-zinc-500 hover:bg-zinc-100"
                >
                  キャンセル
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
      {isMediaPanelOpen && activeSession && (
        <SessionMediaPanel
          media={activeSessionMedia}
          onOpen={(item) => { setMediaDeleteError(""); setViewerItem(item); }}
          onClose={() => setIsMediaPanelOpen(false)}
        />
      )}
      {viewerItem && (
        <MediaViewer
          item={viewerItem}
          deleting={isDeletingMedia}
          sending={isSending}
          error={mediaDeleteError}
          onDelete={() => void handleDeleteMedia()}
          onClose={() => { setViewerItem(null); setMediaDeleteError(""); }}
        />
      )}
      {todoDraft && <TodoCreateDialog title={todoDraft.title} content={todoDraft.content} saving={isCreatingTodo} errorMessage={todoCreateError} noticeMessage={todoDraftError ? `AI生成に失敗しました。元メッセージを入力しています。${todoDraftError}` : ""} onTitleChange={title => setTodoDraft(current => current ? { ...current, title } : current)} onContentChange={content => setTodoDraft(current => current ? { ...current, content } : current)} onSubmit={handleRegisterTodo} onClose={handleCloseTodoDialog} />}
    </main>
  );
}
