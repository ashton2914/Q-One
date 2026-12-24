import { useEffect, useMemo, useRef, useState } from "react";
import {
  AtSign,
  CheckCircle2,
  ChevronLeft,
  CircleDot,
  Crosshair,
  FileText,
  Grid3X3,
  Lock,
  MessageSquare,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import type {
  Dimension,
  DiscussionMention,
  DiscussionThread,
  DrawingAnnotsetMode,
  PageGridConfig,
} from "../types/project";
import {
  buildMentionCandidates,
  extractActiveMentionQuery,
  filterMentionCandidates,
  getMentionKindTone,
  insertMentionToken,
  parseDiscussionSegments,
  type DiscussionMentionCandidate,
} from "../lib/discussions";
import { formatAnnotsetTimestamp } from "../lib/annotsets";
import { confirmAction } from "../lib/confirm";
import { useI18n } from "../contexts/I18nContext";
import { AnnotsetModeMenu } from "./AnnotsetModeMenu";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { FloatingMenu } from "./ui/FloatingMenu";

interface MentionComposerProps {
  placeholder: string;
  submitLabel: string;
  candidates: DiscussionMentionCandidate[];
  compact?: boolean;
  autoFocus?: boolean;
  onCancel?: () => void;
  onSubmit: (content: string, mentions: DiscussionMention[]) => void;
}

function MentionComposer({
  placeholder,
  submitLabel,
  candidates,
  compact = false,
  autoFocus = false,
  onCancel,
  onSubmit,
}: MentionComposerProps) {
  const { t } = useI18n();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mentionMenuRef = useRef<HTMLDivElement | null>(null);
  const [text, setText] = useState("");
  const [recordedMentions, setRecordedMentions] = useState<DiscussionMention[]>(
    [],
  );
  const [activeMention, setActiveMention] = useState<{
    startIndex: number;
    query: string;
    anchorX: number;
    anchorY: number;
  } | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!activeMention) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        (target && textareaRef.current?.contains(target)) ||
        (target && mentionMenuRef.current?.contains(target))
      ) {
        return;
      }
      setActiveMention(null);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [activeMention]);

  const filteredCandidates = useMemo(
    () =>
      activeMention
        ? filterMentionCandidates(candidates, activeMention.query, 18)
        : [],
    [candidates, activeMention],
  );

  const computeAnchor = () => {
    const rect = textareaRef.current?.getBoundingClientRect();
    if (!rect) return { x: 20, y: 200 };
    return { x: rect.left, y: rect.bottom + 4 };
  };

  const syncMentionTrigger = (nextText: string, cursorPos: number) => {
    const found = extractActiveMentionQuery(nextText, cursorPos);
    if (!found) {
      setActiveMention(null);
      return;
    }
    const anchor = computeAnchor();
    setActiveMention({
      startIndex: found.startIndex,
      query: found.query,
      anchorX: anchor.x,
      anchorY: anchor.y,
    });
    setSelectedIdx(0);
  };

  const handlePickCandidate = (candidate: DiscussionMentionCandidate) => {
    if (!activeMention) return;
    const cursorPos = textareaRef.current?.selectionStart ?? text.length;
    const { nextText, nextCursorPos } = insertMentionToken(
      text,
      cursorPos,
      activeMention.startIndex,
      candidate.token,
    );
    setText(nextText);
    setRecordedMentions((prev) => {
      if (
        prev.some(
          (m) => m.token.toLowerCase() === candidate.token.toLowerCase(),
        )
      ) {
        return prev;
      }
      return [
        ...prev,
        {
          token: candidate.token,
          kind: candidate.kind,
          page: candidate.page,
          zone: candidate.zone,
          dimensionId: candidate.dimensionId,
          label: candidate.label,
        },
      ];
    });
    setActiveMention(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursorPos, nextCursorPos);
      }
    });
  };

  const handleTriggerAtButton = () => {
    const el = textareaRef.current;
    const pos = el?.selectionStart ?? text.length;
    const needsSpace = pos > 0 && !/\s/.test(text[pos - 1]);
    const insertion = needsSpace ? " @" : "@";
    const nextText = text.slice(0, pos) + insertion + text.slice(pos);
    const nextPos = pos + insertion.length;
    setText(nextText);
    const anchor = computeAnchor();
    setActiveMention({
      startIndex: nextPos - 1,
      query: "",
      anchorX: anchor.x,
      anchorY: anchor.y,
    });
    setSelectedIdx(0);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      }
    });
  };

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    // Keep only mentions whose token still appears in text
    const usedMentions = recordedMentions.filter((m) =>
      trimmed.toLowerCase().includes(m.token.toLowerCase()),
    );
    onSubmit(trimmed, usedMentions);
    setText("");
    setRecordedMentions([]);
    setActiveMention(null);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={textareaRef}
        rows={compact ? 2 : 3}
        autoFocus={autoFocus}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const val = e.target.value;
          setText(val);
          syncMentionTrigger(val, e.target.selectionStart ?? val.length);
        }}
        onClick={(e) => {
          const el = e.currentTarget;
          syncMentionTrigger(el.value, el.selectionStart ?? el.value.length);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (activeMention && filteredCandidates.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelectedIdx((i) => (i + 1) % filteredCandidates.length);
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelectedIdx(
                (i) =>
                  (i - 1 + filteredCandidates.length) %
                  filteredCandidates.length,
              );
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              handlePickCandidate(
                filteredCandidates[selectedIdx] ?? filteredCandidates[0],
              );
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setActiveMention(null);
              return;
            }
          }
          if (e.key === "Escape") {
            e.preventDefault();
            if (onCancel) {
              onCancel();
            } else {
              textareaRef.current?.blur();
            }
            return;
          }
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            handleSubmit();
          }
        }}
        className="w-full resize-none rounded-md border border-border-control bg-surface-canvas px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-disabled focus:border-border-focus focus:outline-none"
      />

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleTriggerAtButton}
          className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-canvas px-1.5 py-0.5 text-[11px] text-ink-muted hover:border-border-control hover:bg-surface-raised hover:text-ink-primary"
          title={t("discussionMode.mentionHint")}
        >
          <AtSign className="h-3 w-3" />
          <span>{t("discussionMode.mentionButton")}</span>
        </button>

        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-ink-subtle">⌘/Ctrl+↵</span>
          <Button
            variant="primary"
            size="xs"
            disabled={!text.trim()}
            onClick={handleSubmit}
          >
            <Send className="h-3 w-3" />
            {submitLabel}
          </Button>
        </div>
      </div>

      {activeMention && (
        <FloatingMenu
          x={activeMention.anchorX}
          y={activeMention.anchorY}
          className="min-w-[260px] rounded-lg border border-border-control bg-surface-chrome shadow-2xl"
        >
          <div ref={mentionMenuRef} className="max-h-56 overflow-y-auto py-1">
            {filteredCandidates.length === 0 ? (
              <div className="px-2.5 py-2 text-[11px] text-ink-subtle">
                {t("discussionMode.noMentionMatches")}
              </div>
            ) : (
              filteredCandidates.map((cand, idx) => {
                const isHighlighted = idx === selectedIdx;
                const Icon =
                  cand.kind === "page"
                    ? FileText
                    : cand.kind === "grid"
                      ? Grid3X3
                      : Crosshair;
                return (
                  <button
                    key={`${cand.kind}-${cand.token}-${cand.dimensionId ?? idx}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePickCandidate(cand);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isHighlighted
                        ? "bg-blue-500/20 text-blue-200"
                        : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      <span className="shrink-0 font-mono text-[11px] font-semibold">
                        {cand.token}
                      </span>
                      {cand.subtitle && (
                        <span className="truncate text-[11px] text-ink-subtle">
                          {cand.subtitle}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </FloatingMenu>
      )}
    </div>
  );
}

export interface DiscussionSidebarProps {
  readOnly?: boolean;
  pageCount: number;
  pageGrids: PageGridConfig[];
  dimensions: Dimension[];
  discussions: DiscussionThread[];
  activeDrawingFilename?: string;
  onSelectMode: (mode: DrawingAnnotsetMode) => void;
  onAddDiscussion: (content: string, mentions: DiscussionMention[]) => void;
  onAddComment: (
    threadId: string,
    content: string,
    mentions: DiscussionMention[],
  ) => void;
  onToggleResolved: (threadId: string) => void;
  onDeleteDiscussion: (threadId: string) => void;
  onDeleteComment: (threadId: string, commentId: string) => void;
  onFocusMention: (mention: DiscussionMention) => void;
  onBackToDrawings?: () => void;
}

export function DiscussionSidebar({
  readOnly = false,
  pageCount,
  pageGrids,
  dimensions,
  discussions,
  activeDrawingFilename,
  onSelectMode,
  onAddDiscussion,
  onAddComment,
  onToggleResolved,
  onDeleteDiscussion,
  onDeleteComment,
  onFocusMention,
  onBackToDrawings,
}: DiscussionSidebarProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const [replyingThreadId, setReplyingThreadId] = useState<string | null>(null);

  useEffect(() => {
    if (readOnly) {
      setReplyingThreadId(null);
    }
  }, [readOnly]);

  const candidates = useMemo(
    () =>
      buildMentionCandidates({
        pageCount,
        pageGrids,
        dimensions,
      }),
    [pageCount, pageGrids, dimensions],
  );

  const openCount = useMemo(
    () => discussions.filter((d) => d.status !== "resolved").length,
    [discussions],
  );
  const resolvedCount = discussions.length - openCount;

  const filteredDiscussions = useMemo(() => {
    const list =
      filter === "open"
        ? discussions.filter((d) => d.status !== "resolved")
        : filter === "resolved"
          ? discussions.filter((d) => d.status === "resolved")
          : discussions;
    return [...list].reverse();
  }, [discussions, filter]);

  const renderContent = (
    content: string,
    mentions?: DiscussionMention[],
  ) => {
    const segments = parseDiscussionSegments(content, mentions, {
      pageCount,
      pageGrids,
      dimensions,
    });
    return (
      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-ink-primary">
        {segments.map((seg, idx) =>
          seg.type === "text" ? (
            <span key={idx}>{seg.text}</span>
          ) : (
            <button
              key={idx}
              type="button"
              onClick={() => onFocusMention(seg.mention)}
              title={t("discussionMode.jumpToMention")}
              className={`mx-0.5 inline-flex items-center rounded border px-1 py-0 font-mono text-[11px] font-medium transition-colors ${getMentionKindTone(
                seg.mention.kind,
              )}`}
            >
              {seg.text}
            </button>
          ),
        )}
      </p>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface-chrome">
      {onBackToDrawings && (
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface-canvas/70 px-2.5 py-1.5">
          <button
            type="button"
            onClick={onBackToDrawings}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {t("dimensions.backToDrawings")}
          </button>
          {activeDrawingFilename && (
            <span
              title={activeDrawingFilename}
              className="truncate font-mono text-[10px] text-ink-muted"
            >
              {activeDrawingFilename}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-b border-border-subtle px-3 py-2.5">
        <div className="flex items-center gap-2">
          <AnnotsetModeMenu
            activeMode="discussion"
            onSelectMode={onSelectMode}
            pageCount={pageCount}
            griddedPageCount={pageGrids.length}
            annotationCount={dimensions.length}
            openDiscussionCount={openCount}
          />
          <span className="rounded-full bg-surface-raised px-2 py-0.5 font-mono text-[11px] text-ink-muted">
            {discussions.length}
          </span>
        </div>
      </div>

      {readOnly && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>{t("discussionMode.lockedNotice")}</span>
        </div>
      )}

      {/* New Discussion Composer */}
      {!readOnly && (
        <div className="border-b border-border-subtle bg-surface-canvas/35 p-3">
          <MentionComposer
            placeholder={t("discussionMode.newPlaceholder")}
            submitLabel={t("discussionMode.post")}
            candidates={candidates}
            onSubmit={onAddDiscussion}
          />
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex items-center gap-1 border-b border-border-subtle px-3 py-1.5">
        {(
          [
            { id: "all", label: t("discussionMode.filterAll"), count: discussions.length },
            { id: "open", label: t("discussionMode.filterOpen"), count: openCount },
            {
              id: "resolved",
              label: t("discussionMode.filterResolved"),
              count: resolvedCount,
            },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                active
                  ? "bg-surface-raised text-ink-primary"
                  : "text-ink-muted hover:text-ink-secondary"
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono text-[10px] text-ink-subtle">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Thread List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {filteredDiscussions.length === 0 ? (
          <EmptyState
            size="sm"
            icon={<MessageSquare className="h-4 w-4" />}
            title={t("discussionMode.emptyTitle")}
            description={t("discussionMode.emptyDescription")}
          />
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredDiscussions.map((thread) => {
              const isResolved = thread.status === "resolved";
              const isReplying = replyingThreadId === thread.id;
              return (
                <div
                  key={thread.id}
                  className={`group rounded-lg border p-2.5 transition-colors ${
                    isResolved
                      ? "border-border-subtle/70 bg-surface-canvas/30 opacity-80"
                      : "border-border-subtle bg-surface-canvas/60"
                  }`}
                >
                  {/* Thread Header */}
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {isResolved ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          {t("discussionMode.statusResolved")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300">
                          <CircleDot className="h-3 w-3" />
                          {t("discussionMode.statusOpen")}
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-ink-subtle">
                        {formatAnnotsetTimestamp(thread.createdAt)}
                      </span>
                    </div>

                    {!readOnly && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleResolved(thread.id)}
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                            isResolved
                              ? "border-border-control bg-surface-chrome text-ink-secondary hover:text-ink-primary"
                              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                          }`}
                        >
                          {isResolved ? (
                            <>
                              <RotateCcw className="h-2.5 w-2.5" />
                              {t("discussionMode.reopen")}
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              {t("discussionMode.resolve")}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={t("discussionMode.deleteThread")}
                          onClick={() => {
                            void confirmAction(
                              t("discussionMode.confirmDeleteThread"),
                              {
                                title: t("discussionMode.deleteThread"),
                                kind: "warning",
                              },
                            ).then((ok) => {
                              if (ok) onDeleteDiscussion(thread.id);
                            });
                          }}
                          className="rounded p-1 text-ink-subtle opacity-0 transition-opacity hover:bg-rose-950/60 hover:text-rose-300 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Thread Body */}
                  {renderContent(thread.content, thread.mentions)}

                  {/* Comments */}
                  {thread.comments.length > 0 && (
                    <div className="mt-2 flex flex-col gap-1.5 border-l border-border-control/70 pl-2.5">
                      {thread.comments.map((cmt) => (
                        <div
                          key={cmt.id}
                          className="group/cmt rounded bg-surface-chrome/70 px-2 py-1.5"
                        >
                          <div className="mb-0.5 flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-ink-subtle">
                              {formatAnnotsetTimestamp(cmt.createdAt)}
                            </span>
                            {!readOnly && (
                              <button
                                type="button"
                                aria-label={t("discussionMode.deleteComment")}
                                onClick={() => onDeleteComment(thread.id, cmt.id)}
                                className="rounded p-0.5 text-ink-subtle opacity-0 transition-opacity hover:text-rose-300 group-hover/cmt:opacity-100 focus:opacity-100"
                              >
                                <Trash2 className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </div>
                          {renderContent(cmt.content, cmt.mentions)}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Reply Toggle / Composer */}
                  {!readOnly && (
                    <div className="mt-2 border-t border-border-subtle/60 pt-1.5">
                      {isReplying ? (
                        <div className="flex flex-col gap-1.5">
                          <MentionComposer
                            compact
                            autoFocus
                            placeholder={t("discussionMode.replyPlaceholder")}
                            submitLabel={t("discussionMode.reply")}
                            candidates={candidates}
                            onCancel={() => setReplyingThreadId(null)}
                            onSubmit={(content, mentions) => {
                              onAddComment(thread.id, content, mentions);
                              setReplyingThreadId(null);
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => setReplyingThreadId(null)}
                            className="self-start text-[10px] text-ink-subtle hover:text-ink-secondary"
                          >
                            {t("common.cancel")}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setReplyingThreadId(thread.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-ink-primary"
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>
                            {thread.comments.length > 0
                              ? t("discussionMode.replyCount", {
                                  count: thread.comments.length,
                                })
                              : t("discussionMode.addComment")}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
