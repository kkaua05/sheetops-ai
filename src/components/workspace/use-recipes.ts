"use client";

/**
 * Reactive access to the saved recipes (localStorage).
 *
 * Built on `useSyncExternalStore`: the server (and the hydration pass) see an
 * empty list, the client then switches to the stored one, so there is no
 * hydration mismatch. Changes made in another tab arrive through the
 * `storage` event. Every storage access is guarded: private mode or a full
 * quota must degrade to "recipes are not saved", never to a crash.
 */

import * as React from "react";
import {
  RECIPES_STORAGE_KEY,
  addRecipe,
  createRecipe,
  parseRecipes,
  removeRecipe,
  serializeRecipes,
  type Recipe,
} from "@/lib/recipes/recipes";
import { mergeImportedRecipes } from "@/lib/recipes/share";
import type { Operation } from "@/types/operations";

const EMPTY: Recipe[] = [];
const listeners = new Set<() => void>();

// Snapshots must be referentially stable while the stored text is unchanged.
let cachedRaw: string | null | undefined;
let cachedValue: Recipe[] = EMPTY;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(RECIPES_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getSnapshot(): Recipe[] {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedValue = parseRecipes(raw);
  }
  return cachedValue;
}

const getServerSnapshot = (): Recipe[] => EMPTY;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === RECIPES_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function persist(recipes: Recipe[]): boolean {
  try {
    window.localStorage.setItem(RECIPES_STORAGE_KEY, serializeRecipes(recipes));
  } catch {
    return false;
  }
  for (const listener of listeners) listener();
  return true;
}

export type SaveRecipeResult = { ok: true; recipe: Recipe } | { ok: false; error: string };

export type ImportRecipesResult =
  | { ok: true; added: number; replaced: number }
  | { ok: false; error: string };

export function useRecipes() {
  const recipes = React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const saveRecipe = React.useCallback((name: string, operations: Operation[]): SaveRecipeResult => {
    const created = createRecipe(name, operations);
    if (!created.ok) return created;
    const saved = persist(addRecipe(getSnapshot(), created.recipe));
    return saved
      ? created
      : { ok: false, error: "Não foi possível salvar: o armazenamento do navegador está indisponível." };
  }, []);

  const deleteRecipe = React.useCallback((id: string): void => {
    persist(removeRecipe(getSnapshot(), id));
  }, []);

  /** Add recipes read from a shared file (already validated by `parseRecipeFile`). */
  const importRecipes = React.useCallback((imported: Recipe[]): ImportRecipesResult => {
    const merged = mergeImportedRecipes(getSnapshot(), imported);
    if (!merged.ok) return merged;
    if (!persist(merged.recipes)) {
      return { ok: false, error: "Não foi possível salvar: o armazenamento do navegador está indisponível." };
    }
    return { ok: true, added: merged.added, replaced: merged.replaced };
  }, []);

  return { recipes, saveRecipe, deleteRecipe, importRecipes };
}
