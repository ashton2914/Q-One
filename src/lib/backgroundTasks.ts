export type BackgroundTaskStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

export interface BackgroundTask {
  id: string;
  title: string;
  detail?: string;
  progress: number;
  status: BackgroundTaskStatus;
  cancellable?: boolean;
  retryable?: boolean;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

const MAX_BACKGROUND_TASKS = 20;

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function upsertBackgroundTask(
  tasks: readonly BackgroundTask[],
  task: BackgroundTask,
): BackgroundTask[] {
  const normalized: BackgroundTask = {
    ...task,
    progress: clampProgress(task.progress),
  };
  const idx = tasks.findIndex((t) => t.id === normalized.id);
  if (idx >= 0) {
    const next = [...tasks];
    next[idx] = normalized;
    return next;
  }
  return [normalized, ...tasks].slice(0, MAX_BACKGROUND_TASKS);
}

export function updateBackgroundTaskProgress(
  tasks: readonly BackgroundTask[],
  id: string,
  progress: number,
  detail?: string,
  now = Date.now(),
): BackgroundTask[] {
  const nextProgress = clampProgress(progress);
  let changed = false;
  const next = tasks.map((task) => {
    if (task.id !== id || task.status !== "running") return task;
    changed = true;
    return {
      ...task,
      progress: nextProgress,
      detail: detail !== undefined ? detail : task.detail,
      updatedAt: now,
    };
  });
  return changed ? next : [...tasks];
}

export function finishBackgroundTask(
  tasks: readonly BackgroundTask[],
  id: string,
  status: "completed" | "failed" | "cancelled",
  detailOrError?: string,
  now = Date.now(),
  retryable = false,
): BackgroundTask[] {
  let changed = false;
  const next = tasks.map((task) => {
    if (task.id !== id) return task;
    changed = true;
    return {
      ...task,
      status,
      cancellable: false,
      retryable: status === "failed" ? retryable : false,
      progress: status === "completed" ? 1 : task.progress,
      detail: status === "failed" ? task.detail : (detailOrError ?? task.detail),
      error: status === "failed" ? detailOrError : undefined,
      updatedAt: now,
    };
  });
  return changed ? next : [...tasks];
}

export function restartBackgroundTask(
  tasks: readonly BackgroundTask[],
  id: string,
  progress: number,
  detail?: string,
  now = Date.now(),
): BackgroundTask[] {
  const nextProgress = clampProgress(progress);
  let changed = false;
  const next = tasks.map((task) => {
    if (task.id !== id) return task;
    changed = true;
    return {
      ...task,
      status: "running" as const,
      cancellable: true,
      retryable: false,
      error: undefined,
      progress: nextProgress,
      detail: detail !== undefined ? detail : task.detail,
      createdAt: now,
      updatedAt: now,
    };
  });
  return changed ? next : [...tasks];
}

export function formatTaskElapsed(elapsedMs: number): string {
  const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function clearFinishedBackgroundTasks(
  tasks: readonly BackgroundTask[],
): BackgroundTask[] {
  return tasks.filter((t) => t.status === "running");
}

export function summarizeRunningTasks(tasks: readonly BackgroundTask[]): {
  runningCount: number;
  aggregateProgress: number;
  hasUnreadError: boolean;
} {
  const running = tasks.filter((t) => t.status === "running");
  const runningCount = running.length;
  const aggregateProgress =
    runningCount === 0
      ? 0
      : running.reduce((sum, t) => sum + clampProgress(t.progress), 0) /
        runningCount;
  const hasUnreadError = tasks.some((t) => t.status === "failed");
  return { runningCount, aggregateProgress, hasUnreadError };
}
