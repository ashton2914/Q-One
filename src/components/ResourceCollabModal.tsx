import { useEffect, useRef, useState } from "react";
import { Plus, Search, User, Users, X } from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { confirmAction } from "../lib/confirm";
import type { QOneServerClient } from "../lib/serverClient";
import type {
  ServerCollabCandidate,
  ServerCollabCandidateSearchResult,
  ServerResourceCollabState,
} from "../lib/serverSync";
import { Badge, Button, Input, Modal } from "./ui";

export function ResourceCollabModal({
  open,
  client,
  projectId,
  resourceKind,
  resourceId,
  resourceName,
  onUpdated,
  onClose,
}: {
  open: boolean;
  client: QOneServerClient | null;
  projectId: string | null;
  resourceKind: "annotset" | "mtd" | "measurement" | "simulation" | null;
  resourceId: string | null;
  resourceName: string | null;
  onUpdated?: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [state, setState] = useState<ServerResourceCollabState | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<ServerCollabCandidate[]>([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [searching, setSearching] = useState(false);
  const searchSeqRef = useRef(0);

  async function loadCollab() {
    if (!client || !projectId || !resourceKind || !resourceId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await client.call<ServerResourceCollabState>("project.collab.get", {
        projectId,
        resourceKind,
        resourceId,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to load collaboration state.");
        return;
      }
      setState(res.result);
      onUpdated?.();
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setQuery("");
      setSuggestions([]);
      setTotalMatched(0);
      setSearching(false);
      setState(null);
      void loadCollab();
    }
  }, [open, projectId, resourceKind, resourceId]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || !state?.canManage || !client || !projectId || !resourceKind || !resourceId || !trimmed) {
      setSuggestions([]);
      setTotalMatched(0);
      setSearching(false);
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void client
        .call<ServerCollabCandidateSearchResult>("project.collab.searchCandidates", {
          projectId,
          resourceKind,
          resourceId,
          query: trimmed,
          limit: 8,
        })
        .then((res) => {
          if (searchSeqRef.current !== seq) return;
          if (res.status === 200 && res.result) {
            setSuggestions(res.result.candidates);
            setTotalMatched(res.result.totalMatched);
          } else {
            setSuggestions([]);
            setTotalMatched(0);
          }
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setSuggestions([]);
          setTotalMatched(0);
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearching(false);
          }
        });
    }, 150);

    return () => window.clearTimeout(timer);
  }, [open, state?.canManage, client, projectId, resourceKind, resourceId, query]);

  async function handleSetCollaborator(userId: string, add: boolean, displayName?: string) {
    if (!client || !projectId || !resourceKind || !resourceId) return;
    if (!add) {
      const ok = await confirmAction(
        t("collab.removeConfirm", { username: displayName ?? userId }),
        {
          title: t("collab.removeTitle"),
          kind: "warning",
        },
      );
      if (!ok) return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await client.call<ServerResourceCollabState>("project.collab.set", {
        projectId,
        resourceKind,
        resourceId,
        userId,
        add,
      });
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to update collaborator.");
        return;
      }
      setState(res.result);
      if (add) {
        setQuery("");
        setSuggestions([]);
        setTotalMatched(0);
      }
      onUpdated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("collab.modalTitle", { name: state?.resourceName ?? resourceName ?? "" })}
      icon={<Users className="h-4 w-4 text-ink-secondary" />}
      size="md"
    >
      <div className="space-y-4 px-5 py-4">
        {error && (
          <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
            {error}
          </div>
        )}

        {loading ? (
          <p className="py-4 text-center text-xs text-ink-muted">{t("common.loading")}</p>
        ) : state ? (
          <>
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                {t("collab.owners")}
              </div>
              {state.owners.length === 0 ? (
                <p className="text-xs text-ink-muted">{t("collab.noOwnerYet")}</p>
              ) : (
                state.owners.map((o) => (
                  <div
                    key={o.userId}
                    className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-chrome px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <User className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                      <span className="truncate font-medium text-ink-primary">
                        {o.displayName}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                        @{o.username}
                      </span>
                    </div>
                    <Badge tone="warning">{t("collab.ownerBadge")}</Badge>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  {t("collab.collaborators")}
                </span>
                <span className="font-mono text-[11px] text-ink-muted">
                  {state.collaborators.length}
                </span>
              </div>
              {state.collaborators.length === 0 ? (
                <p className="rounded-md border border-dashed border-border-subtle px-3 py-2.5 text-center text-xs text-ink-muted">
                  {t("collab.noCollaborators")}
                </p>
              ) : (
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {state.collaborators.map((c) => (
                    <div
                      key={c.userId}
                      className="flex items-center justify-between rounded-md border border-accent-point/20 bg-accent-point/10 px-3 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <User className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
                        <span className="truncate font-medium text-ink-primary">
                          {c.displayName}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-ink-muted">
                          @{c.username}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge tone="accent">{t("collab.collaboratorBadge")}</Badge>
                        {state.canManage && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleSetCollaborator(c.userId, false, c.displayName)
                            }
                            className="text-ink-muted hover:text-accent-danger cursor-pointer"
                            title={t("common.delete")}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {state.canManage && (
              <div className="space-y-2 rounded-md border border-border-subtle bg-surface-chrome p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  {t("collab.addCollaborator")}
                </div>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-ink-muted" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("collab.searchPlaceholder")}
                    className="pl-8"
                  />
                </div>
                {query.trim().length === 0 ? null : searching ? (
                  <p className="py-2 text-center text-[11px] text-ink-muted">
                    {t("common.loading")}
                  </p>
                ) : suggestions.length === 0 ? (
                  <p className="py-2 text-center text-[11px] text-ink-muted">
                    {t("collab.noSearchMatches")}
                  </p>
                ) : (
                  <>
                    <div className="max-h-52 space-y-1 overflow-y-auto">
                      {suggestions.map((cand) => (
                        <div
                          key={cand.userId}
                          className="flex items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-surface-raised"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-ink-primary">{cand.displayName}</span>
                            <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                              @{cand.username}
                            </span>
                            <Badge
                              tone={
                                cand.moduleRole === "admin"
                                  ? "warning"
                                  : cand.moduleRole === "maintainer"
                                    ? "accent"
                                    : "neutral"
                              }
                            >
                              {cand.moduleRole === "admin"
                                ? "Admin"
                                : cand.moduleRole === "maintainer"
                                  ? "Maintainer"
                                  : "Access"}
                            </Badge>
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleSetCollaborator(cand.userId, true)}
                          >
                            <Plus className="h-3 w-3" /> {t("common.add")}
                          </Button>
                        </div>
                      ))}
                    </div>
                    {totalMatched > suggestions.length && (
                      <p className="pt-1 font-mono text-[10px] text-ink-muted">
                        {t("collab.moreMatchesHint", {
                          shown: suggestions.length,
                          total: totalMatched,
                        })}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
