import { describe, expect, it } from "vitest";
import {
  clearFinishedBackgroundTasks,
  finishBackgroundTask,
  formatTaskElapsed,
  restartBackgroundTask,
  summarizeRunningTasks,
  updateBackgroundTaskProgress,
  upsertBackgroundTask,
  type BackgroundTask,
} from "../backgroundTasks";

function makeTask(overrides: Partial<BackgroundTask> = {}): BackgroundTask {
  return {
    id: "t1",
    title: "Importing STEP",
    progress: 0.1,
    status: "running",
    cancellable: true,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

describe("backgroundTasks", () => {
  it("upserts tasks and caps list at 20 items", () => {
    let list: BackgroundTask[] = [];
    for (let i = 0; i < 25; i++) {
      list = upsertBackgroundTask(list, makeTask({ id: `t-${i}`, progress: i }));
    }
    expect(list).toHaveLength(20);
    expect(list[0].id).toBe("t-24");
    expect(list[0].progress).toBe(1);

    const updated = upsertBackgroundTask(
      list,
      makeTask({ id: "t-24", detail: "Updated", progress: 0.5 }),
    );
    expect(updated).toHaveLength(20);
    expect(updated[0].detail).toBe("Updated");
    expect(updated[0].progress).toBe(0.5);
  });

  it("clamps progress and only updates running tasks", () => {
    const running = makeTask({ id: "r1", progress: 0.2 });
    const done = makeTask({ id: "d1", status: "completed", progress: 1 });
    let list = [running, done];

    list = updateBackgroundTaskProgress(list, "r1", 1.5, "Almost done", 200);
    expect(list[0].progress).toBe(1);
    expect(list[0].detail).toBe("Almost done");
    expect(list[0].updatedAt).toBe(200);

    list = updateBackgroundTaskProgress(list, "d1", 0.3, "Ignored", 300);
    expect(list[1].progress).toBe(1);
    expect(list[1].detail).toBeUndefined();
  });

  it("transitions task status on finish and clears only finished tasks", () => {
    let list = [
      makeTask({ id: "t1", progress: 0.4 }),
      makeTask({ id: "t2", progress: 0.6 }),
      makeTask({ id: "t3", progress: 0.2 }),
    ];

    list = finishBackgroundTask(list, "t1", "completed", "Done", 500);
    list = finishBackgroundTask(list, "t2", "failed", "Disk full", 501);

    expect(list[0].status).toBe("completed");
    expect(list[0].progress).toBe(1);
    expect(list[0].cancellable).toBe(false);
    expect(list[1].status).toBe("failed");
    expect(list[1].error).toBe("Disk full");

    const summary = summarizeRunningTasks(list);
    expect(summary.runningCount).toBe(1);
    expect(summary.aggregateProgress).toBeCloseTo(0.2, 5);
    expect(summary.hasUnreadError).toBe(true);

    const remaining = clearFinishedBackgroundTasks(list);
    expect(remaining.map((t) => t.id)).toEqual(["t3"]);
  });

  it("marks cancelled tasks cleanly", () => {
    let list = [makeTask({ id: "t1", progress: 0.5 })];
    list = finishBackgroundTask(list, "t1", "cancelled", "Cancelled", 900);
    expect(list[0].status).toBe("cancelled");
    expect(list[0].cancellable).toBe(false);
    expect(list[0].detail).toBe("Cancelled");
  });

  it("supports retryable failed tasks, restart, and elapsed formatting", () => {
    let list = [makeTask({ id: "t1", progress: 0.8 })];
    list = finishBackgroundTask(list, "t1", "failed", "Network timeout", 500, true);
    expect(list[0].retryable).toBe(true);
    expect(list[0].error).toBe("Network timeout");

    list = restartBackgroundTask(list, "t1", 0.88, "Resuming upload...", 600);
    expect(list[0].status).toBe("running");
    expect(list[0].retryable).toBe(false);
    expect(list[0].cancellable).toBe(true);
    expect(list[0].error).toBeUndefined();
    expect(list[0].progress).toBe(0.88);
    expect(list[0].detail).toBe("Resuming upload...");

    expect(formatTaskElapsed(4200)).toBe("4s");
    expect(formatTaskElapsed(64000)).toBe("1m 04s");
  });
});
