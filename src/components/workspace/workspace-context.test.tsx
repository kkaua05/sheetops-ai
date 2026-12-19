import * as React from "react";
import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";
import type { OperationPlan } from "@/types/operations";
import type { ProcessingResult } from "@/types/results";

// StrictMode double-invokes reducers/updaters: the real app runs under it in dev.
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <React.StrictMode>
    <WorkspaceProvider>{children}</WorkspaceProvider>
  </React.StrictMode>
);

const columns = [{ id: "c", name: "A" }];
const dataset = (id: string) => makeDataset(columns, [{ c: "1" }], { id, name: `${id}.csv` });

const plan: OperationPlan = { version: 1, summary: "s", operations: [], warnings: [] };

const resultFor = (ds: ReturnType<typeof dataset>): ProcessingResult => ({
  dataset: ds,
  cellsChanged: 1,
  rowsRemoved: 0,
  rowsAdded: 0,
  warnings: [],
  changes: [],
  originalRowCount: 1,
  finalRowCount: 1,
});

describe("WorkspaceProvider", () => {
  it("records exactly one undo step per change, even under StrictMode", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });

    act(() => result.current.addDataset(dataset("a")));
    expect(result.current.datasetOrder).toEqual(["a"]);

    act(() => result.current.undo());
    expect(result.current.datasetOrder).toEqual([]);
    expect(result.current.canUndo).toBe(false);
  });

  it("redoes what was undone, once per step, and drops the redo branch on a new edit", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    const original = dataset("a");
    const changed = { ...original, rows: [{ c: "2" }] };

    act(() => result.current.addDataset(original));
    act(() => result.current.applyResult(resultFor(changed)));
    expect(result.current.canRedo).toBe(false);

    act(() => result.current.undo());
    expect(result.current.datasets.a.rows[0].c).toBe("1");
    expect(result.current.canRedo).toBe(true);

    act(() => result.current.redo());
    expect(result.current.datasets.a.rows[0].c).toBe("2");
    expect(result.current.canRedo).toBe(false);
    expect(result.current.canUndo).toBe(true);

    act(() => result.current.undo());
    act(() => result.current.addDataset(dataset("b")));
    expect(result.current.canRedo).toBe(false);
  });

  it("keeps the redo stack bounded", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    for (let i = 0; i < LIMITS.MAX_UNDO_HISTORY + 5; i++) {
      act(() => result.current.addDataset(dataset("d" + i)));
    }
    for (let i = 0; i < LIMITS.MAX_UNDO_HISTORY + 5; i++) act(() => result.current.undo());
    let redone = 0;
    while (result.current.canRedo) {
      act(() => result.current.redo());
      redone++;
      if (redone > LIMITS.MAX_UNDO_HISTORY + 5) break;
    }
    expect(redone).toBeLessThanOrEqual(LIMITS.MAX_UNDO_HISTORY);
  });

  it("undoes a transformation and restores the previous dataset", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    const original = dataset("a");
    const changed = { ...original, rows: [{ c: "2" }] };

    act(() => result.current.addDataset(original));
    act(() => result.current.applyResult(resultFor(changed)));
    expect(result.current.datasets.a.rows[0].c).toBe("2");
    expect(result.current.lastResult).not.toBeNull();

    act(() => result.current.undo());
    expect(result.current.datasets.a.rows[0].c).toBe("1");
    expect(result.current.lastResult).toBeNull();
  });

  it("drops the plan when it is applied, when the active dataset changes, or when a file is added", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    act(() => result.current.addDataset(dataset("a")));
    act(() => result.current.addDataset(dataset("b")));

    act(() => result.current.setPlan(plan));
    act(() => result.current.setActiveDataset("a"));
    expect(result.current.plan).toBeNull();

    act(() => result.current.setPlan(plan));
    act(() => result.current.applyResult(resultFor(dataset("a"))));
    expect(result.current.plan).toBeNull();

    act(() => result.current.setPlan(plan));
    act(() => result.current.addDataset(dataset("c")));
    expect(result.current.plan).toBeNull();
  });

  it("keeps the plan when the same dataset is re-selected", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    act(() => result.current.addDataset(dataset("a")));
    act(() => result.current.setPlan(plan));
    act(() => result.current.setActiveDataset("a"));
    expect(result.current.plan).toEqual(plan);
  });

  it("falls back to another dataset when the active one is removed", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    act(() => result.current.addDataset(dataset("a")));
    act(() => result.current.addDataset(dataset("b")));
    act(() => result.current.applyResult(resultFor(dataset("b"))));

    act(() => result.current.removeDataset("b"));

    expect(result.current.activeDatasetId).toBe("a");
    expect(result.current.datasetOrder).toEqual(["a"]);
    expect(result.current.lastResult).toBeNull();
  });

  it("bounds the undo history", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    for (let i = 0; i < LIMITS.MAX_UNDO_HISTORY + 5; i++) {
      act(() => result.current.addDataset(dataset(`d${i}`)));
    }

    let undone = 0;
    while (result.current.canUndo) {
      act(() => result.current.undo());
      undone += 1;
    }
    expect(undone).toBe(LIMITS.MAX_UNDO_HISTORY);
  });

  it("reset clears datasets and history", () => {
    const { result } = renderHook(() => useWorkspace(), { wrapper });
    act(() => result.current.addDataset(dataset("a")));
    act(() => result.current.reset());
    expect(result.current.datasetOrder).toEqual([]);
    expect(result.current.canUndo).toBe(false);
  });
});
