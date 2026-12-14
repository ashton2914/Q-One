import { useEffect, useState, type FormEvent } from "react";
import { Plus, Shield, Trash2 } from "lucide-react";
import { E2eeRpcClient } from "../lib/e2eeClient";
import type { RolePreset } from "../lib/types";
import { Badge, Button, Input, Modal, Switch } from "./ui";

const CAP_LABELS: Array<{ key: keyof RolePreset; label: string }> = [
  { key: "canManageParts", label: "Part Admin" },
  { key: "canManageDrawings", label: "Drawing Admin" },
  { key: "canManageAnnotsets", label: "Annotset Admin" },
  { key: "canManageMetrology", label: "Metrology Admin" },
  { key: "canManageMeasurements", label: "Measurement Admin" },
  { key: "canEditContents", label: "Edit Contents" },
  { key: "canView", label: "View" },
];

export function RolesView({ client }: { client: E2eeRpcClient }) {
  const [roles, setRoles] = useState<RolePreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [caps, setCaps] = useState({
    canManageParts: false,
    canManageDrawings: false,
    canManageAnnotsets: false,
    canManageMetrology: false,
    canManageMeasurements: false,
    canEditContents: true,
    canView: true,
  });

  async function loadRoles() {
    setLoading(true);
    setError(null);
    try {
      const res = await client.call<RolePreset[]>("admin.roles.list");
      if (res.status !== 200 || !res.result) {
        setError(res.error ?? "Failed to load role presets.");
        return;
      }
      setRoles(res.result);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRoles();
  }, []);

  function openCreate() {
    setEditingId(null);
    setName("");
    setDescription("");
    setCaps({
      canManageParts: false,
      canManageDrawings: false,
      canManageAnnotsets: false,
      canManageMetrology: false,
      canManageMeasurements: false,
      canEditContents: true,
      canView: true,
    });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(r: RolePreset) {
    setEditingId(r.id);
    setName(r.name);
    setDescription(r.description);
    setCaps({
      canManageParts: r.canManageParts,
      canManageDrawings: r.canManageDrawings,
      canManageAnnotsets: r.canManageAnnotsets,
      canManageMetrology: r.canManageMetrology,
      canManageMeasurements: r.canManageMeasurements,
      canEditContents: r.canEditContents,
      canView: r.canView,
    });
    setError(null);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await client.call<RolePreset>("admin.roles.upsert", {
        id: editingId ?? undefined,
        name,
        description,
        ...caps,
      });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to save role preset.");
        return;
      }
      setModalOpen(false);
      await loadRoles();
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(r: RolePreset) {
    setError(null);
    setBusy(true);
    try {
      const res = await client.call("admin.roles.delete", { id: r.id });
      if (res.status !== 200) {
        setError(res.error ?? "Failed to delete role preset.");
        return;
      }
      await loadRoles();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink-primary">Role Presets</h2>
          <p className="text-xs text-ink-muted">
            Configure preset roles and module admin capabilities assigned to Teams and Part ACLs.
          </p>
        </div>
        <Button type="button" variant="primary" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" /> New Role Preset
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-accent-danger/40 bg-accent-danger/10 px-3 py-2 text-xs text-accent-danger">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-lg border border-border-subtle bg-surface-chrome p-6 text-center text-xs text-ink-muted">
          Loading role presets...
        </div>
      ) : (
        <div className="divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-chrome">
          {roles.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-ink-muted" />
                  <span className="text-xs font-semibold text-ink-primary">{r.name}</span>
                  {r.isBuiltin ? (
                    <Badge tone="neutral">Built-in</Badge>
                  ) : (
                    <Badge tone="blue">Custom</Badge>
                  )}
                </div>
                {r.description && <p className="text-[11px] text-ink-muted">{r.description}</p>}
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {CAP_LABELS.filter((c) => Boolean(r[c.key])).map((c) => (
                    <Badge key={String(c.key)} tone="emerald">
                      {c.label}
                    </Badge>
                  ))}
                </div>
              </div>
              {!r.isBuiltin && (
                <div className="flex items-center gap-1.5">
                  <Button type="button" variant="secondary" size="sm" onClick={() => openEdit(r)}>
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleDelete(r)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!busy) setModalOpen(false);
        }}
        title={editingId ? "Edit Role Preset" : "Create Role Preset"}
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Role Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Supplier Quality Lead"
              required
              autoFocus
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-ink-secondary">Description</label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
            />
          </div>
          <div className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface-chrome">
            {(
              [
                ["canManageParts", "Part Admin (manage sub-parts & part ACLs)"],
                ["canManageDrawings", "Drawing Admin (add/delete drawings)"],
                ["canManageAnnotsets", "Annotset Admin (add/lock/delete annotsets)"],
                ["canManageMetrology", "Metrology Admin (add/lock/delete MTDs)"],
                ["canManageMeasurements", "Measurement Admin (add/delete datasets)"],
                ["canEditContents", "Edit Contents (edit unlocked dimensions/measurements)"],
                ["canView", "View (read visible parts & drawings)"],
              ] as const
            ).map(([field, label]) => (
              <label
                key={field}
                className="flex items-center justify-between px-3 py-2 text-xs text-ink-secondary select-none"
              >
                <span>{label}</span>
                <Switch
                  checked={caps[field]}
                  onChange={(next) => setCaps((prev) => ({ ...prev, [field]: next }))}
                  label={label}
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
              {busy ? "Saving..." : "Save Role"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
