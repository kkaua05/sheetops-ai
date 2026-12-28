/**
 * Random pairs of files through compare, reconcile and join. The files have
 * repeated, empty, padded and differently-cased keys, and the two files order
 * their columns differently (so ids differ), like two exports of one sheet.
 * Whatever the data, a few promises must hold; the expected numbers come from
 * a brute-force oracle written independently of the implementations.
 */

import { describe, it, expect } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";
import { compareDatasets, normalizeKeyText, type Normalize } from "@/lib/compare/compare-datasets";
import { reconcileDatasets } from "@/lib/reconcile/reconcile-datasets";
import { joinDatasets } from "@/lib/merge/join-datasets";
import { cellToKey, isEmptyValue } from "@/lib/utils";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KEYS: Array<string | number | null> = [
  "1", "2", "3", " 1 ", "A", "a", "B", null, null, "", "   ", 1, 2, "529.982.247-25", "52998224725", "(11) 98888-7777", "11988887777",
];
const VALUES: Array<string | number | null> = ["10,00", "10.00", "R$ 10,00", "20,50", "x", null, "", 10, 20.5, "30,00"];

/** `Chave`, `Valor`, `Obs` in a random order and with ids that differ between files. */
function randomFile(random: () => number, prefix: string): Dataset {
  const base = [
    { name: "Chave", pool: KEYS },
    { name: "Valor", pool: VALUES },
    { name: "Obs", pool: ["a", "b", "", null, "c"] as Array<string | null> },
  ];
  const order = [...base].sort(() => random() - 0.5);
  const columns = order.map((c, i) => ({ id: `${prefix}${i}_${c.name}`, name: c.name }));
  const rowCount = Math.floor(random() * 14);
  const rows = Array.from({ length: rowCount }, () =>
    Object.fromEntries(order.map((c, i) => [columns[i].id, c.pool[Math.floor(random() * c.pool.length)] ?? null])),
  );
  return makeDataset(columns, rows);
}

function randomNormalize(random: () => number): Normalize {
  return {
    trim: random() < 0.6,
    caseInsensitive: random() < 0.5,
    normalizeDocuments: random() < 0.4,
    normalizePhone: random() < 0.4,
  };
}

const idOf = (dataset: Dataset, name: string) => dataset.columns.find((c) => c.name === name)!.id;

/** Brute-force key of a row, or null when the key is entirely empty. */
function oracleKey(dataset: Dataset, row: Dataset["rows"][number], normalize: Normalize): string | null {
  const value = row[idOf(dataset, "Chave")];
  return isEmptyValue(value) ? null : normalizeKeyText(cellToKey(value), normalize);
}

function groupByKey(dataset: Dataset, normalize: Normalize) {
  const groups = new Map<string, number>();
  let unkeyed = 0;
  for (const row of dataset.rows) {
    const key = oracleKey(dataset, row, normalize);
    if (key === null) unkeyed += 1;
    else groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return { groups, unkeyed };
}

const RUNS = 800;

describe("compare, reconcile and join over random files", () => {
  it("compare: counters add up, match an oracle, are symmetric and never mutate the input", () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = mulberry32(seed);
      const a = randomFile(random, "a");
      const b = randomFile(random, "b");
      const normalize = randomNormalize(random);
      const before = JSON.stringify([a, b]);
      const context = `seed ${seed}`;

      const result = compareDatasets(a, b, { keyColumns: ["Chave"], normalize });
      expect(JSON.stringify([a, b]), context).toBe(before);

      // Every row is accounted for exactly once on its own side.
      expect(result.identical + result.changed + result.onlyInA, context).toBe(a.rows.length);
      expect(result.identical + result.changed + result.onlyInB, context).toBe(b.rows.length);

      // Oracle: paired rows are min(countA, countB) per key; blank-key rows never pair.
      const ga = groupByKey(a, normalize);
      const gb = groupByKey(b, normalize);
      let paired = 0;
      for (const [key, count] of ga.groups) paired += Math.min(count, gb.groups.get(key) ?? 0);
      expect(result.identical + result.changed, context).toBe(paired);

      // Swapping the files swaps the "only in" sides and nothing else.
      const swapped = compareDatasets(b, a, { keyColumns: ["Chave"], normalize });
      expect(swapped.onlyInA, context).toBe(result.onlyInB);
      expect(swapped.onlyInB, context).toBe(result.onlyInA);
      expect(swapped.changed, context).toBe(result.changed);
      expect(swapped.identical, context).toBe(result.identical);

      // The per-column tally is the sum of the changed fields.
      const fields = result.differences.filter((d) => d.status === "changed").reduce((sum, d) => sum + (d.fields?.length ?? 0), 0);
      expect(Object.values(result.changedByColumn).reduce((x, y) => x + y, 0), context).toBe(fields);
    }
  });

  it("compare: a file against itself has no changes", () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = mulberry32(seed + 10_000);
      const a = randomFile(random, "a");
      const normalize = randomNormalize(random);
      const result = compareDatasets(a, a, { keyColumns: ["Chave"], normalize });
      const { unkeyed } = groupByKey(a, normalize);
      expect(result.changed, `seed ${seed}`).toBe(0);
      expect(result.identical, `seed ${seed}`).toBe(a.rows.length - unkeyed);
      expect(result.onlyInA, `seed ${seed}`).toBe(unkeyed);
      expect(result.onlyInB, `seed ${seed}`).toBe(unkeyed);
    }
  });

  it("reconcile: the detail list matches the counters, and swapping the files mirrors them", () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = mulberry32(seed + 20_000);
      const a = randomFile(random, "a");
      const b = randomFile(random, "b");
      const toleranceCents = Math.floor(random() * 3) * 5;
      const context = `seed ${seed}`;
      const before = JSON.stringify([a, b]);

      const result = reconcileDatasets(a, b, { keyColumns: ["Chave"], valueColumnA: "Valor", valueColumnB: "Valor", toleranceCents });
      expect(JSON.stringify([a, b]), context).toBe(before);

      expect(result.withinTolerance, context).toBeLessThanOrEqual(result.matched);
      expect(result.rows.length, context).toBe(
        result.matched + result.outsideTolerance + result.ambiguous + result.onlyInA + result.onlyInB,
      );

      const swapped = reconcileDatasets(b, a, { keyColumns: ["Chave"], valueColumnA: "Valor", valueColumnB: "Valor", toleranceCents });
      expect(swapped.onlyInA, context).toBe(result.onlyInB);
      expect(swapped.onlyInB, context).toBe(result.onlyInA);
      expect(swapped.matched, context).toBe(result.matched);
      expect(swapped.outsideTolerance, context).toBe(result.outsideTolerance);
      expect(swapped.ambiguous, context).toBe(result.ambiguous);
      expect(swapped.totalDifferenceCents, context).toBe(result.totalDifferenceCents);
    }
  });

  it("join: row counts follow the oracle, the left file is preserved and ids stay unique", () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const random = mulberry32(seed + 30_000);
      const left = randomFile(random, "l");
      const right = randomFile(random, "r");
      const normalize = randomNormalize(random);
      const type = random() < 0.5 ? "left" : "inner";
      const onMultiple = random() < 0.5 ? "first" : "all";
      const context = `seed ${seed} ${type}/${onMultiple}`;
      const before = JSON.stringify([left, right]);

      const result = joinDatasets(left, right, { leftKeys: ["Chave"], rightKeys: ["Chave"], type, onMultiple, normalize, bringColumns: ["Valor", "Obs"] });
      expect(JSON.stringify([left, right]), context).toBe(before);

      // Oracle.
      const gr = groupByKey(right, normalize);
      let matchedRows = 0;
      let expectedRows = 0;
      for (const row of left.rows) {
        const key = oracleKey(left, row, normalize);
        const hits = key === null ? 0 : (gr.groups.get(key) ?? 0);
        if (hits > 0) {
          matchedRows += 1;
          expectedRows += onMultiple === "all" ? hits : 1;
        } else if (type === "left") {
          expectedRows += 1;
        }
      }
      // Right rows that no left row used: unkeyed ones, and those whose key the left file lacks.
      const gl = groupByKey(left, normalize);
      let unusedRight = gr.unkeyed;
      for (const [key, count] of gr.groups) if (!gl.groups.has(key)) unusedRight += count;
      expect(result.unmatchedRight, context).toBe(unusedRight);
      expect(result.matched, context).toBe(matchedRows);
      expect(result.unmatchedLeft, context).toBe(left.rows.length - matchedRows);
      expect(result.rows, context).toBe(expectedRows);
      expect(result.dataset.rows.length, context).toBe(expectedRows);

      // Structure: ids and names unique, every row has exactly the columns of the file.
      const ids = result.dataset.columns.map((c) => c.id);
      expect(new Set(ids).size, context).toBe(ids.length);
      const names = result.dataset.columns.map((c) => c.name.toLowerCase());
      expect(new Set(names).size, context).toBe(names.length);
      result.dataset.columns.forEach((c, position) => expect(c.index, context).toBe(position));
      for (const row of result.dataset.rows) expect(Object.keys(row).sort(), context).toEqual([...ids].sort());

      // A "first" left join keeps every left row, in order, untouched.
      if (type === "left" && onMultiple === "first") {
        expect(result.dataset.rows.length, context).toBe(left.rows.length);
        left.rows.forEach((row, position) => {
          for (const column of left.columns) expect(result.dataset.rows[position][column.id], context).toBe(row[column.id]);
        });
      }
    }
  });
});
