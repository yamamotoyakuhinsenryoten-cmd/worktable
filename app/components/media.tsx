"use client";

import { useState } from "react";
import type { MediaKind } from "@/lib/media-limits";
import { getMediaUrl } from "@/lib/media";

export type MediaItem = {
  id: number;
  kind: MediaKind;
  objectKey: string;
  thumbKey: string | null;
  contentType: string;
};

export type Attachment = {
  localId: string;
  file: File;
  kind: MediaKind;
  previewUrl: string | null;
  thumb: Blob | null;
  clientMediaId: string;
  requestId: string | null;
  position: number | null;
  status: "idle" | "uploading" | "failed";
  error: string;
};

function VideoIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>;
}

function Thumb({ src, kind, alt }: { src: string | null; kind: MediaKind; alt: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="relative flex h-full w-full items-center justify-center overflow-hidden bg-zinc-200 text-zinc-600">
      {src && !broken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt={alt} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        : <span className="text-[10px]">{kind === "video" ? "動画" : "写真"}</span>}
      {kind === "video" && <span className="absolute inset-0 flex items-center justify-center text-white drop-shadow"><VideoIcon /></span>}
    </span>
  );
}

export function AttachmentTray({ items, retryable, onRemove, onRetry, disabled }: {
  items: Attachment[];
  retryable: (item: Attachment) => boolean;
  onRemove: (localId: string) => void;
  onRetry: () => void;
  disabled: boolean;
}) {
  if (items.length === 0) return null;
  const hasRetry = items.some(item => item.status === "failed" && retryable(item));
  return (
    <div className="space-y-1">
      <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="添付する写真・動画">
        {items.map(item => (
          <li key={item.localId} className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border ${item.status === "failed" ? "border-red-500" : "border-zinc-300"}`}>
            <Thumb src={item.previewUrl} kind={item.kind} alt={item.file.name} />
            {item.status === "uploading" && <span className="absolute inset-0 flex items-center justify-center bg-white/60 text-[10px]">送信中</span>}
            <button type="button" aria-label={`${item.file.name}を外す`} disabled={disabled} onClick={() => onRemove(item.localId)}
              className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-xs text-white disabled:opacity-40">×</button>
          </li>
        ))}
      </ul>
      {items.filter(item => item.status === "failed").map(item => (
        <p key={item.localId} role="alert" className="text-xs text-red-700">{item.file.name}: {item.error}</p>
      ))}
      {hasRetry && (
        <button type="button" onClick={onRetry} disabled={disabled} className="rounded-lg border border-red-300 px-3 py-1 text-xs text-red-700 disabled:opacity-40">
          失敗した分を同じ投稿に再送
        </button>
      )}
    </div>
  );
}

export function MessageMediaGrid({ media, onOpen }: { media: MediaItem[]; onOpen: (item: MediaItem) => void }) {
  if (media.length === 0) return null;
  return (
    <ul className="mt-2 grid grid-cols-3 gap-1 sm:grid-cols-4">
      {media.map(item => (
        <li key={item.id} className="aspect-square overflow-hidden rounded-md">
          <button type="button" onClick={() => onOpen(item)} className="h-full w-full" aria-label={item.kind === "video" ? "動画を再生" : "写真を拡大"}>
            <Thumb src={item.thumbKey ? getMediaUrl(item.thumbKey) : null} kind={item.kind} alt="" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SessionMediaPanel({ media, onOpen, onClose }: { media: MediaItem[]; onOpen: (item: MediaItem) => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[55] flex items-end justify-center bg-black/40 md:items-center md:p-6" role="presentation" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="session-media-title" onClick={event => event.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl md:rounded-2xl">
        <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h2 id="session-media-title" className="text-sm font-semibold">写真・動画（{media.length}）</h2>
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm hover:bg-zinc-100">閉じる</button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {media.length === 0
            ? <p className="py-10 text-center text-sm text-zinc-500">まだ写真・動画はありません。</p>
            : <MessageMediaGrid media={media} onOpen={onOpen} />}
        </div>
      </section>
    </div>
  );
}

export function MediaViewer({ item, deleting, error, onDelete, onClose }: {
  item: MediaItem;
  deleting: boolean;
  error: string;
  onDelete: () => void;
  onClose: () => void;
}) {
  // 本体は開いたときだけ読み込む
  const src = getMediaUrl(item.objectKey);
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black/90" role="dialog" aria-modal="true" aria-label={item.kind === "video" ? "動画" : "写真"}>
      <div className="flex items-center justify-end gap-2 p-3">
        <button type="button" onClick={onDelete} disabled={deleting} className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-sm text-red-700 disabled:opacity-50">
          {deleting ? "削除中…" : "削除"}
        </button>
        <button type="button" onClick={onClose} disabled={deleting} className="rounded-lg bg-white px-3 py-1.5 text-sm">閉じる</button>
      </div>
      {error && <p role="alert" className="mx-3 rounded-lg bg-red-50 p-2 text-sm text-red-800">{error}</p>}
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        {item.kind === "video"
          ? <video src={src} controls playsInline autoPlay className="max-h-full max-w-full" />
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={src} alt="" className="max-h-full max-w-full object-contain" />}
      </div>
    </div>
  );
}
