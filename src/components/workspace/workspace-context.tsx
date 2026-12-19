"use client";

/**
 * Workspace state: the single source of truth for the SheetOps client app.
 *
 * Holds imported datasets, the active dataset, the AI operation plan, and an
 * undo history (bounded by LIMITS.MAX_UNDO_HISTORY). State lives in a pure
 * reducer: snapshot and history change together in one transition, so there
 * are no side effects inside state updaters (which React may run twice in
 * StrictMode and which used to push duplicate undo entries).
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import type { OperationPlan } from "@/types/operations";
import type { ProcessingResult } from "@/types/results";
import { LIMITS } from "@/config/limits";

export interface WorkspaceSnapshot {
  datasets: Record<string, Dataset>;
  /** Ordered list of dataset ids (import order). */
  datasetOrder: string[];
  activeDatasetId: string | null;
  /** AI plan for the active dataset; cleared whenever the active dataset changes. */
  plan: OperationPlan | null;
  /** Result of the last applied plan (for preview/undo). */
  lastResult: ProcessingResult | null;
}

interface WorkspaceState {
  snapshot: WorkspaceSnapshot;
  /** Previous snapshots, oldest first. */
  history: WorkspaceSnapshot[];
  /** Undone snapshots, most recently undone last; dropped on any new edit. */
  future: WorkspaceSnapshot[];
}

type Action =
  | { type: "ADD_DATASET"; dataset: Dataset }
  | { type: "REMOVE_DATASET"; id: string }
  | { type: "SET_ACTIVE"; id: string | null }
  | { type: "SET_PLAN"; plan: OperationPlan | null }
  | { type: "APPLY_RESULT"; result: ProcessingResult }
  | { type: "UNDO" }
  | { type: "REDO" }
  | { type: "RESET" };

interface WorkspaceContextValue extends WorkspaceSnapshot {
  addDataset: (dataset: Dataset) => void;
  removeDataset: (id: string) => void;
  setActiveDataset: (id: string | null) => void;
  setPlan: (plan: OperationPlan | null) => void;
  /** Replace a dataset (e.g. after applying operations) and push undo state. */
  applyResult: (result: ProcessingResult) => void;
  undo: () => void;
  canUndo: boolean;
  redo: () => void;
  canRedo: boolean;
  reset: () => void;
}

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(
  null,
);

const EMPTY_SNAPSHOT: WorkspaceSnapshot = {
  datasets: {},
  datasetOrder: [],
  activeDatasetId: null,
  plan: null,
  lastResult: null,
};

const INITIAL_STATE: WorkspaceState = { snapshot: EMPTY_SNAPSHOT, history: [], future: [] };

/** Move to `next`, remembering the current snapshot for undo. */
function commit(state: WorkspaceState, next: WorkspaceSnapshot): WorkspaceState {
  return {
    snapshot: next,
    history: [...state.history, state.snapshot].slice(-LIMITS.MAX_UNDO_HISTORY),
    // A new edit makes the undone branch unreachable.
    future: [],
  };
}

function reducer(state: WorkspaceState, action: Action): WorkspaceState {
  const prev = state.snapshot;

  switch (action.type) {
    case "ADD_DATASET": {
      const { dataset } = action;
      return commit(state, {
        ...prev,
        datasets: { ...prev.datasets, [dataset.id]: dataset },
        datasetOrder: prev.datasetOrder.includes(dataset.id)
          ? prev.datasetOrder
          : [...prev.datasetOrder, dataset.id],
        activeDatasetId: dataset.id,
        plan: null,
      });
    }

    case "REMOVE_DATASET": {
      if (!prev.datasets[action.id]) return state;
      const datasets = { ...prev.datasets };
      delete datasets[action.id];
      const datasetOrder = prev.datasetOrder.filter((id) => id !== action.id);
      const wasActive = prev.activeDatasetId === action.id;
      return commit(state, {
        ...prev,
        datasets,
        datasetOrder,
        activeDatasetId: wasActive ? (datasetOrder[0] ?? null) : prev.activeDatasetId,
        plan: wasActive ? null : prev.plan,
        lastResult: prev.lastResult?.dataset.id === action.id ? null : prev.lastResult,
      });
    }

    case "SET_ACTIVE": {
      if (action.id === prev.activeDatasetId) return state;
      // Selection is navigation, not an edit: it is not undoable. A plan is
      // tied to the dataset it was generated for, so it is dropped.
      return { ...state, snapshot: { ...prev, activeDatasetId: action.id, plan: null } };
    }

    case "SET_PLAN":
      return { ...state, snapshot: { ...prev, plan: action.plan } };

    case "APPLY_RESULT":
      return commit(state, {
        ...prev,
        datasets: { ...prev.datasets, [action.result.dataset.id]: action.result.dataset },
        activeDatasetId: action.result.dataset.id,
        // The plan has been consumed; keeping it would invite applying it twice.
        plan: null,
        lastResult: action.result,
      });

    case "UNDO": {
      const previous = state.history[state.history.length - 1];
      if (!previous) return state;
      return {
        snapshot: previous,
        history: state.history.slice(0, -1),
        future: [...state.future, prev].slice(-LIMITS.MAX_UNDO_HISTORY),
      };
    }

    case "REDO": {
      const next = state.future[state.future.length - 1];
      if (!next) return state;
      return {
        snapshot: next,
        history: [...state.history, prev].slice(-LIMITS.MAX_UNDO_HISTORY),
        future: state.future.slice(0, -1),
      };
    }

    case "RESET":
      return INITIAL_STATE;
  }
}

export function WorkspaceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [state, dispatch] = React.useReducer(reducer, INITIAL_STATE);

  const addDataset = React.useCallback(
    (dataset: Dataset) => dispatch({ type: "ADD_DATASET", dataset }),
    [],
  );
  const removeDataset = React.useCallback(
    (id: string) => dispatch({ type: "REMOVE_DATASET", id }),
    [],
  );
  const setActiveDataset = React.useCallback(
    (id: string | null) => dispatch({ type: "SET_ACTIVE", id }),
    [],
  );
  const setPlan = React.useCallback(
    (plan: OperationPlan | null) => dispatch({ type: "SET_PLAN", plan }),
    [],
  );
  const applyResult = React.useCallback(
    (result: ProcessingResult) => dispatch({ type: "APPLY_RESULT", result }),
    [],
  );
  const undo = React.useCallback(() => dispatch({ type: "UNDO" }), []);
  const redo = React.useCallback(() => dispatch({ type: "REDO" }), []);
  const reset = React.useCallback(() => dispatch({ type: "RESET" }), []);

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      ...state.snapshot,
      addDataset,
      removeDataset,
      setActiveDataset,
      setPlan,
      applyResult,
      undo,
      canUndo: state.history.length > 0,
      redo,
      canRedo: state.future.length > 0,
      reset,
    }),
    [
      state,
      addDataset,
      removeDataset,
      setActiveDataset,
      setPlan,
      applyResult,
      undo,
      redo,
      reset,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = React.useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return ctx;
}
