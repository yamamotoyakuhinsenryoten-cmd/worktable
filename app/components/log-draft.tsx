"use client";

import { useEffect, useRef, useState } from "react";
import { Thumb, type MediaItem } from "@/app/components/media";
import { toggleSelection } from "@/lib/log-draft-ui";
import { getMediaUrl } from "@/lib/media";
import type { LogType } from "@/lib/log-schema";

type Candidate = { series: string; nextSlug: string; category: string };
type Resolved = { series: string; slug: string; kind: "existing" | "new" };
export type SeriesKind = "existing" | "new";

const KIND_LABEL: Record<SeriesKind, string> = { existing: "既存の系統", new: "新しい系統" };

/**
 * 系統の候補の一覧から、記事の slug を選ぶ欄（R-25、R-26）。
 *
 * 1. ログ種別とカテゴリが変わるたびに、候補を次の番号つきで読む
 * 2. slug が未選択で AI の提案があれば、その系統の slug を初めから選ぶ（提案がなければ未選択のまま）
 * 3. 候補を選び直すか、新しい系統の名前を入れて決められる。登録後は変えられない
 *
 * @example
 * <SeriesPicker logType="work" category="縫物" slug="" seriesKind={null} suggestion="aroha" locked={false} onSelect={select} />
 */
export function SeriesPicker({ logType, category, slug, seriesKind, suggestion, locked, onSelect }: {
  logType: LogType;
  category: string;
  slug: string;
  seriesKind: SeriesKind | null;
  suggestion: string | null;
  locked: boolean;
  /** auto は、AI の提案を自動で当てたとき（本人の操作ではない） */
  onSelect: (slug: string, kind: SeriesKind, auto?: boolean) => void;
}) {
  // 読み終えた候補（どの条件で読んだものかを key で持つ。今の条件と違えば読み込み中）
  const [loaded, setLoaded] = useState<{ key: string; candidates: Candidate[]; error: string }>({ key: "", candidates: [], error: "" });
  const loadKey = `${logType}|${category}|${suggestion ?? ""}`;
  const candidates = loaded.candidates;
  const loadError = loaded.key === loadKey ? loaded.error : "";
  const isLoading = !locked && loaded.key !== loadKey;
  const [newName, setNewName] = useState("");
  const [newError, setNewError] = useState("");
  const [isResolving, setIsResolving] = useState(false);
  // AI の提案は、未選択のときに1回だけ当てる
  const appliedSuggestionRef = useRef<string | null>(null);
  const slugRef = useRef(slug);
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    slugRef.current = slug;
    onSelectRef.current = onSelect;
  });

  useEffect(() => {
    if (locked) return;
    const controller = new AbortController();
    const applySuggestion = slugRef.current === "" && suggestion !== null && appliedSuggestionRef.current !== suggestion;
    const params = new URLSearchParams({ logType, category });
    if (applySuggestion) params.set("series", suggestion);
    const key = `${logType}|${category}|${suggestion ?? ""}`;
    fetch(`/api/log-series?${params}`, { signal: controller.signal })
      .then(async response => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error ?? "系統の候補を読めませんでした");
        setLoaded({ key, candidates: data.candidates ?? [], error: "" });
        if (applySuggestion) {
          appliedSuggestionRef.current = suggestion;
          const resolved = data.resolved as Resolved | null;
          if (resolved && slugRef.current === "") onSelectRef.current(resolved.slug, resolved.kind, true);
        }
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setLoaded(current => ({ key, candidates: current.candidates, error: error instanceof Error ? error.message : "系統の候補を読めませんでした" }));
      });
    return () => controller.abort();
  }, [logType, category, suggestion, locked]);

  const chooseNewSeries = async () => {
    const name = newName.trim();
    if (!name) return;
    setIsResolving(true);
    setNewError("");
    try {
      const params = new URLSearchParams({ logType, category, series: name });
      const response = await fetch(`/api/log-series?${params}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "系統名を確かめられませんでした");
      const resolved = data.resolved as Resolved;
      onSelect(resolved.slug, resolved.kind);
      setNewName("");
    } catch (error) {
      setNewError(error instanceof Error ? error.message : "系統名を確かめられませんでした");
    } finally {
      setIsResolving(false);
    }
  };

  if (locked) {
    return (
      <div className="text-sm">
        <p className="font-medium">slug</p>
        <p className="mt-1 rounded-lg bg-zinc-100 p-2">{slug}<span className="ml-2 text-xs text-zinc-500">登録済みのため変えられません</span></p>
      </div>
    );
  }

  // 手入力の slug など、系統の区別が保存されていないときは、候補にあるかで表示だけ決める
  const shownKind = seriesKind ?? (slug === "" ? null : candidates.some(candidate => slug.startsWith(`${candidate.series}-`)) ? "existing" : null);

  return (
    <fieldset className="text-sm">
      <legend className="font-medium">slug（系統の候補）</legend>
      <p className="mt-1">
        選んでいる slug: <span className="font-mono font-semibold">{slug || "未選択"}</span>
        {slug && shownKind && <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs" data-testid="series-kind">{KIND_LABEL[shownKind]}</span>}
      </p>
      {isLoading && <p className="mt-2 text-xs text-zinc-500">候補を読み込み中…</p>}
      {loadError && <p role="alert" className="mt-2 text-xs text-red-700">{loadError}</p>}
      <ul className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto" aria-label="系統の候補">
        {candidates.map(candidate => (
          <li key={candidate.series}>
            <label className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 ${slug === candidate.nextSlug ? "border-black bg-zinc-100" : "border-zinc-300"}`}>
              <input type="radio" name="series-candidate" checked={slug === candidate.nextSlug} onChange={() => onSelect(candidate.nextSlug, "existing")} />
              <span className="font-mono">{candidate.nextSlug}</span>
              <span className="text-xs text-zinc-500">{candidate.category}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="text-xs">新しい系統の名前
          <input value={newName} onChange={event => setNewName(event.target.value)} placeholder="例: newshop" className="ml-2 w-40 rounded-lg border border-zinc-300 p-1.5 font-mono" />
        </label>
        <button type="button" onClick={() => void chooseNewSeries()} disabled={isResolving || newName.trim() === ""} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs disabled:opacity-40">
          {isResolving ? "確認中…" : "この名前にする"}
        </button>
      </div>
      {newError && <p role="alert" className="mt-1 text-xs text-red-700">{newError}</p>}
    </fieldset>
  );
}

/**
 * セッションの画像・動画から、記事に載せるものをタップした順に選ぶ欄（R-28）。
 *
 * 1. 画像・動画をサムネイルで並べる
 * 2. タップで選ぶと掲載順の番号が付き、もう一度タップすると外れて後ろの番号が詰まる
 *
 * @example
 * <MediaPicker media={sessionMedia} selected={[7, 9]} onChange={setSelected} disabled={false} />
 */
export function MediaPicker({ media, selected, onChange, disabled }: {
  media: MediaItem[];
  selected: number[];
  onChange: (selected: number[]) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="mt-5 text-sm">
      <legend className="mb-2 font-semibold">記事に載せる写真・動画（タップした順に載ります。{selected.length}件）</legend>
      {media.length === 0
        ? <p className="text-zinc-500">このセッションに写真・動画はありません。</p>
        : (
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6" aria-label="記事に載せる写真・動画">
            {media.map(item => {
              const order = selected.indexOf(item.id);
              return (
                <li key={item.id} className="aspect-square">
                  <button type="button" disabled={disabled} onClick={() => onChange(toggleSelection(selected, item.id))} aria-pressed={order >= 0}
                    aria-label={`${item.kind === "video" ? "動画" : "写真"}${order >= 0 ? `（${order + 1}番目）` : ""}`}
                    className={`relative h-full w-full overflow-hidden rounded-md ${order >= 0 ? "ring-4 ring-black" : ""}`}>
                    <Thumb src={item.thumbKey ? getMediaUrl(item.thumbKey) : null} kind={item.kind} alt="" />
                    {order >= 0 && <span className="absolute left-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black text-xs font-bold text-white" data-testid="media-order">{order + 1}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </fieldset>
  );
}
