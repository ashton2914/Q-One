import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, RefreshCw, Search, Share2, Trash2, Users } from "lucide-react";
import type { E2eeRpcClient } from "../lib/e2eeClient";
import type {
  CollabCandidateEntry,
  CollabCandidateSearchResult,
  CollabMemberEntry,
  MyCollabItem,
  MyCollaborationsResponse,
} from "../lib/types";
import { Badge, Button, Input, Modal } from "./ui";

const KIND_LABELS: Record<MyCollabItem["resourceKind"], string> = {
  annotset: "Annotset",
  mtd: "Metrology",
  measurement: "Measurement",
  simulation: "Simulation",
};

const KIND_TONES: Record<MyCollabItem["resourceKind"], "neutral" | "blue" | "amber" | "emerald"> = {
  annotset: "blue",
  mtd: "amber",
  measurement: "emerald",
  simulation: "neutral",
};

interface PendingRemove {
  item: MyCollabItem;
  member: CollabMemberEntry;
}

export function CollaborationsView({ client }: { client: E2eeRpcClient }) {
  const [data, setData] = useState<MyCollaborationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [addTarget, setAddTarget] = useState<MyCollabItem | null>(null);
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState<CollabCandidateEntry[]>([]);
  const [totalMatched, setTotalMatched] = useState(0);
  const [searching, setSearching] = useState(false);
  const searchSeqRef = useRef(0);
  const [pendingRemove, setPendingRemove] = useState<PendingRemove | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await client.call<MyCollaborationsResponse>("collab.listMine", {});
      if (res.error || !res.result) {
        setError(res.error ?? "Failed to load collaborations");
        return;
      }
      setData(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSetCollaborator = async (
    item: MyCollabItem,
    userId: string,
    add: boolean,
  ) => {
    const key = `${item.projectId}:${item.resourceKind}:${item.resourceId}:${userId}`;
    setBusyKey(key);
    setError(null);
    try {
      const res = await client.call("project.collab.set", {
        projectId: item.projectId,
        resourceKind: item.resourceKind,
        resourceId: item.resourceId,
        userId,
        add,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      await loadData();
      setAddTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  useEffect(() => {
    const trimmed = search.trim();
    if (!addTarget || !trimmed) {
      setCandidates([]);
      setTotalMatched(0);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void client
        .call<CollabCandidateSearchResult>("project.collab.searchCandidates", {
          projectId: addTarget.projectId,
          resourceKind: addTarget.resourceKind,
          resourceId: addTarget.resourceId,
          query: trimmed,
          limit: 8,
        })
        .then((res) => {
          if (searchSeqRef.current !== seq) return;
          if (!res.error && res.result) {
            setCandidates(res.result.candidates);
            setTotalMatched(res.result.totalMatched);
          } else {
            setCandidates([]);
            setTotalMatched(0);
          }
        })
        .catch(() => {
          if (searchSeqRef.current !== seq) return;
          setCandidates([]);
          setTotalMatched(0);
        })
        .finally(() => {
          if (searchSeqRef.current === seq) {
            setSearching(false);
          }
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [addTarget, search, client]);

  const renderSection = (
    title: string,
    subtitle: string,
    items: MyCollabItem[],
    emptyText: string,
    allowManage: boolean,
  ) => (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
          <p className="text-xs text-ink-muted">{subtitle}</p>
        </div>
        <span className="font-mono text-xs text-ink-subtle">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome/40 px-4 py-6 text-center text-xs text-ink-muted">
          {emptyText}
        </div>
      ) : (
        <div className="grid gap-3">
          {items.map((item) => {
            const cardKey = `${item.projectId}:${item.resourceKind}:${item.resourceId}`;
            return (
              <div
                key={cardKey}
                className="rounded-lg border border-border-subtle bg-surface-chrome p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={KIND_TONES[item.resourceKind]}>
                        {KIND_LABELS[item.resourceKind]}
                      </Badge>
                      <span className="text-sm font-semibold text-ink-primary">
                        {item.resourceName}
                      </span>
                      <Badge tone={item.myRole === "owner" ? "amber" : "blue"}>
                        {item.myRole === "owner" ? "Owner" : "Collaborator"}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-medium text-ink-secondary">
                        {item.projectName}
                      </span>
                      {item.partName && (
                        <>
                          <span className="text-ink-subtle">/</span>
                          <span>{item.partName}</span>
                        </>
                      )}
                      <span className="font-mono text-[11px] text-ink-subtle">
                        {item.resourceId}
                      </span>
                    </div>
                  </div>

                  {allowManage && item.canManage && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        setAddTarget(item);
                        setSearch("");
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </Button>
                  )}
                </div>

                <div className="space-y-2 border-t border-border-subtle pt-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-ink-subtle">Owners:</span>
                    {item.owners.map((o) => (
                      <span
                        key={o.userId}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-canvas px-2 py-0.5 text-xs text-ink-secondary"
                      >
                        <span>{o.displayName}</span>
                        <span className="font-mono text-[11px] text-ink-subtle">
                          @{o.username}
                        </span>
                      </span>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs text-ink-subtle">
                      Collaborators ({item.collaborators.length}):
                    </div>
                    {item.collaborators.length === 0 ? (
                      <div className="text-xs text-ink-muted">
                        No collaborators assigned.
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {item.collaborators.map((c) => {
                          const remKey = `${item.projectId}:${item.resourceKind}:${item.resourceId}:${c.userId}`;
                          return (
                            <div
                              key={c.userId}
                              className="flex items-center gap-2 rounded-md border border-accent-point/20 bg-accent-point/10 px-2.5 py-1 text-xs"
                            >
                              <Users className="h-3 w-3 text-accent-point" />
                              <span className="font-medium text-ink-primary">
                                {c.displayName}
                              </span>
                              <span className="font-mono text-[11px] text-ink-subtle">
                                @{c.username}
                              </span>
                              {allowManage && item.canManage && (
                                <button
                                  type="button"
                                  disabled={busyKey === remKey}
                                  onClick={() =>
                                    setPendingRemove({ item, member: c })
                                  }
                                  title="Remove collaborator"
                                  className="ml-1 rounded p-0.5 text-ink-muted hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40 cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-ink-primary">
            <Share2 className="h-5 w-5 text-ink-muted" />
            Collaboration
          </h1>
          <p className="text-xs text-ink-muted">
            Resources you shared with teammates and resources shared with you across projects.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => void loadData()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="py-12 text-center text-xs text-ink-muted">
          Loading collaborations…
        </div>
      ) : (
        <div className="space-y-8">
          {renderSection(
            "Shared by Me",
            "Resources where you are an owner and can add or remove collaborators.",
            data?.sharedByMe ?? [],
            "You have not shared any resources yet. Right-click an Annotset, Metrology design, or Measurement dataset in the desktop app to collaborate.",
            true,
          )}
          {renderSection(
            "Shared with Me",
            "Resources where you are listed as a collaborator.",
            data?.sharedWithMe ?? [],
            "No resources have been shared with you yet.",
            false,
          )}
        </div>
      )}

      <Modal
        open={Boolean(addTarget)}
        title={
          addTarget
            ? `Add Collaborator — ${addTarget.resourceName}`
            : "Add Collaborator"
        }
        onClose={() => setAddTarget(null)}
      >
        {addTarget && (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-subtle" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users with Access or higher…"
                className="pl-8"
              />
            </div>

            {search.trim().length === 0 ? null : searching ? (
              <div className="px-3 py-4 text-center text-xs text-ink-muted">
                Searching…
              </div>
            ) : candidates.length === 0 ? (
              <div className="rounded-md border border-border-subtle bg-surface-canvas px-3 py-4 text-center text-xs text-ink-muted">
                No matching eligible users found.
              </div>
            ) : (
              <>
                <div className="max-h-64 space-y-1.5 overflow-y-auto">
                  {candidates.map((c) => {
                    const addKey = `${addTarget.projectId}:${addTarget.resourceKind}:${addTarget.resourceId}:${c.userId}`;
                    return (
                      <div
                        key={c.userId}
                        className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-canvas px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-ink-primary">
                            {c.displayName}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-ink-subtle">
                            <span className="font-mono">@{c.username}</span>
                            <Badge tone="neutral">{c.moduleRole}</Badge>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="primary"
                          disabled={busyKey === addKey}
                          onClick={() =>
                            void handleSetCollaborator(
                              addTarget,
                              c.userId,
                              true,
                            )
                          }
                        >
                          Add
                        </Button>
                      </div>
                    );
                  })}
                </div>
                {totalMatched > candidates.length && (
                  <p className="font-mono text-[11px] text-ink-muted">
                    Showing {candidates.length} of {totalMatched} matches — keep typing to narrow results
                  </p>
                )}
              </>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(pendingRemove)}
        title="Remove Collaborator"
        onClose={() => setPendingRemove(null)}
      >
        {pendingRemove && (
          <div className="space-y-4">
            <p className="text-xs text-ink-secondary">
              Remove{" "}
              <span className="font-mono text-ink-primary">
                @{pendingRemove.member.username}
              </span>{" "}
              from collaborating on{" "}
              <span className="font-medium text-ink-primary">
                {pendingRemove.item.resourceName}
              </span>
              ?
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setPendingRemove(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={
                  busyKey ===
                  `${pendingRemove.item.projectId}:${pendingRemove.item.resourceKind}:${pendingRemove.item.resourceId}:${pendingRemove.member.userId}`
                }
                onClick={() => {
                  const target = pendingRemove;
                  setPendingRemove(null);
                  void handleSetCollaborator(
                    target.item,
                    target.member.userId,
                    false,
                  );
                }}
              >
                Remove
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
