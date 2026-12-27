import type { Config } from "./config.js";
import { compareFilters, type Filters, type Relation } from "./filters.js";
import { isGeneral, keyOf } from "./labels.js";
import { meaning, overlap, overlapIfCut, sameUnit, show, type Reading } from "./numbers.js";
import type { Found, Metric, Place, Status } from "./types.js";

/** A number that was read, with all that is needed to compare it. */
export interface Entry {
  page: string;
  /** Its place in the list of the page, for the picture. */
  index: number;
  found: Found;
  /** null when the page shows "—". */
  reading: Reading | null;
  filters: Filters;
}

type Outcome = { status: Exclude<Status, "changing">; reason: string };

const quoted = (reading: Reading, text: string): string => `${text} means ${meaning(reading)}`;

/** Why two numbers cannot be equal, in words that can be checked. */
function difference(a: Entry, b: Entry): string {
  const short = [a, b].filter(({ reading }) => reading!.short);
  if (short.length) return `Rounding cannot explain this: ${[...new Set(short.map(({ reading, found }) => quoted(reading!, found.text)))].join(", and ")}`;
  const [first, second] = [a.reading!, b.reading!].map(({ low, high }) => (low + high) / 2) as [number, number];
  const [apart, base] = [Math.abs(first - second), Math.max(Math.abs(first), Math.abs(second))];
  if (!Number.isFinite(apart)) return `${a.found.text} and ${b.found.text} cannot be the same number`;
  const part = (apart / base) * 100;
  return `The difference is ${show(Number(apart.toFixed(6)), a.reading!)} (${part < 0.1 ? "less than 0.1" : part.toFixed(1).replace(/\.0$/, "")}%)`;
}

function comparePair(a: Entry, b: Entry, relation: Relation): Outcome {
  const maybe = (reason: string): Outcome => ({ status: "check", reason });
  if (relation.same === false) return { status: "skipped", reason: `pages use ${relation.reason}`.replace(/^pages use (.*) is about/, "$1 is about") };
  if (!a.reading || !b.reading) {
    if (!a.reading && !b.reading) return { status: "skipped", reason: "no page shows a value" };
    const empty = a.reading ? b : a;
    const reason = `${empty.page} shows "${empty.found.text}" and no value`;
    return relation.same ? maybe(reason) : { status: "skipped", reason };
  }
  const units = sameUnit(a.reading.unit, b.reading.unit);
  if (units === false) return { status: "skipped", reason: `different units: ${a.found.text} and ${b.found.text}` };
  if (overlap(a.reading, b.reading)) return { status: "agrees", reason: "" };
  if (overlapIfCut(a.reading, b.reading)) return maybe("these fit only if a page cuts digits off instead of rounding");
  if (units === null) return maybe("only one of them has a unit");
  return relation.same ? { status: "differs", reason: difference(a, b) } : maybe(relation.reason);
}

const ORDER: Status[] = ["differs", "check", "changing", "agrees", "skipped"];

/** Compare every metric that is shown in at least two places. */
export function compareAll(entries: Entry[], config: Pick<Config, "same" | "different" | "filters">): Metric[] {
  const groups = new Map(config.same.flatMap((group) => group.map((label) => [keyOf(label), group[0]!] as const)));
  const different = new Map(config.different.map(({ label, reason }) => [keyOf(label), reason]));
  const [named, complete] = [Object.keys(config.filters ?? {}), config.filters !== undefined];
  const related = (a: Entry, b: Entry): Relation => compareFilters(a, b, named, complete);

  const byLabel = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = keyOf(entry.found.label);
    const group = keyOf(groups.get(key) ?? entry.found.label);
    byLabel.set(group, [...(byLabel.get(group) ?? []), entry]);
  }

  const metrics: Metric[] = [];
  for (const [key, all] of byLabel) {
    if (all.length < 2) continue;
    const label = groups.get(keyOf(all[0]!.found.label)) ?? all[0]!.found.label;
    const metric = (status: Status, reason: string, list: Entry[]): void => {
      const places: Place[] = list.map(({ page, found }) => ({ page, ...found }));
      // A page can show the same number twice, such as in a card and above a chart.
      const once = [...new Map(places.map((one) => [JSON.stringify([one.page, one.label, one.text, one.filters]), one])).values()];
      if (once.length > 1) places.splice(0, places.length, ...once);
      metrics.push({ label, status, reason, places });
    };
    const reason = all.map(({ found }) => different.get(keyOf(found.label))).find(Boolean) ?? different.get(key);
    if (reason) {
      metric("skipped", `different by your config file: ${reason}`, all);
      continue;
    }
    if (isGeneral(label) && !groups.has(key)) {
      if (new Set(all.map(({ page }) => page)).size > 1) metric("skipped", "the label is too general", all);
      continue;
    }
    // The same label twice on a page with other values is a list, such as the price of every product.
    const repeated = new Map<string, number>();
    for (const page of new Set(all.map(({ page }) => page))) {
      const here = all.filter((entry) => entry.page === page);
      const clash = here.some((a, i) => here.slice(i + 1).some((b) => related(a, b).same !== false && (!a.reading || !b.reading ? a.reading !== b.reading : !overlap(a.reading, b.reading))));
      if (clash) repeated.set(page, here.length);
    }
    const usable = all.filter(({ page }) => !repeated.has(page));
    const outcomes: { pair: [Entry, Entry]; outcome: Outcome; relation: Relation }[] = [];
    usable.forEach((a, i) => {
      for (const b of usable.slice(i + 1)) {
        if (a.page === b.page) continue;
        const relation = related(a, b);
        outcomes.push({ pair: [a, b], outcome: comparePair(a, b, relation), relation });
      }
    });
    if (!outcomes.length) {
      const [page, times] = [...repeated][0] ?? [];
      if (page !== undefined) metric("skipped", `${page} shows it ${times} times with different values`, all);
      continue;
    }
    const best = ORDER.find((status) => outcomes.some(({ outcome }) => outcome.status === status))!;
    const chosen = outcomes.filter(({ outcome }) => outcome.status === best);
    const places = new Set(chosen.flatMap(({ pair }) => pair));
    // Pages that agree with one side help to see which side is alone.
    if (best === "differs") for (const { pair, relation, outcome } of outcomes) if (relation.same && outcome.status === "agrees" && pair.some((one) => places.has(one))) pair.forEach((one) => places.add(one));
    metric(best, chosen[0]!.outcome.reason, usable.filter((entry) => places.has(entry)));
  }
  return metrics.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
}
