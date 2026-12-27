import type { Entry } from "./compare.js";
import { filtersIn, sameAddress, type Filters } from "./filters.js";
import { keyOf } from "./labels.js";
import { overlap, type Reading } from "./numbers.js";
import type { Found } from "./types.js";

/** How long a list is, as its page says it: "12 hosts", "1–20 of 134" or "No hosts found". */
export interface Count {
  /** Usually one. "12 of 134 hosts" can mean both. */
  readings: Reading[];
  /** What is counted, such as "failed orders". Empty in "1–20 of 134". */
  of: string;
  /** Said in words: "No hosts found". */
  empty: boolean;
  /** "4 of 134 orders" must be read as a whole, because "134 orders" alone would be wrong. */
  whole: boolean;
}

const N = "(\\d(?:[\\d.,'’\\u202f\\u2009]*\\d)?(?:\\u00a0\\d{3})*(?:[KMk](?!\\p{L}))?\\+?)";
const WORD = "[\\p{L}][\\p{L}'’-]*";
const PHRASE = `(${WORD}(?: ${WORD}){0,4})`;
const OF = "(?:of|out of|\\/|von|sur|de|di|van|av|af)";
const SHOWS = "(?:showing|displaying|viewing|found|total(?: of)?|all|there (?:are|is)|you have)";
const pattern = (source: string): RegExp => new RegExp(`^${source}$`, "iu");

/** "1–20 of 134", "Showing 1 to 10 of 57 entries", "Displaying orders 1 - 25 of 134 in total" */
const SPAN = pattern(`(?:${WORD}:? ){0,3}${N} ?(?:-|–|—|to|bis|à) ?${N} ${OF} ${N}(?: ${PHRASE})?`);
/** "Showing 20 of 134", "12 of 134 hosts" */
const PART = pattern(`(${SHOWS}:? )?${N} ${OF} ${N}(?: ${PHRASE})?`);
/** "12 hosts", "Total: 12 items", "12 results found" */
const ONE = pattern(`(?:${SHOWS}:? )*${N} ${PHRASE}`);
/** "Showing 12", and what is left of "12 in total" */
const BARE = pattern(`(${SHOWS}:? )*${N}`);
/** "Hosts (12)" */
const NAMED = pattern(`${PHRASE} \\(${N}\\)`);
const EMPTY = pattern(`(?:there (?:are|is) |you have |sorry,? )?no ${PHRASE}`);
const NOTHING = /^nothing (?:found|here|yet|to (?:show|display|see))\b\D*$/i;
/** Parts of a text that say nothing about what is counted. */
const TAIL = /\s*(?:\(filtered from .*\)|\b(?:were |was )?(?:found|available|yet|here|shown|displayed|returned)|\b(?:in )?total|\bto (?:show|display)|\bmatch(?:es|ed|ing)? .*|[.!])$/i;
const NOT_A_COUNT = /^(?:page|step|slide|question)\b|\bper page\b|\bselected\b|\bago\b/i;

/** Money, percentages and 3.5 are not the length of a list. */
const isWhole = ({ low, high, unit }: { low: number | null; high: number | null; unit?: string | null }): boolean => !unit && low !== null && (high ?? Infinity) >= 0 && (high ?? Infinity) - low > 0.99;

/** `number` reads a text that is only a number. */
export function readCount(given: string, number: (text: string) => Reading | null): Count | null {
  let text = given.replace(/(?<!\d)\u00a0|\u00a0(?!\d{3})/g, " ").replace(/ +/g, " ").trim();
  if (NOT_A_COUNT.test(text)) return null;
  const full = text;
  for (let before = ""; before !== text; ) [before, text] = [text, text.replace(TAIL, "")];
  const count = (numbers: string[], of = "", empty = false, whole = false): Count | null => {
    const readings = numbers.map(number);
    return readings.every((one) => one !== null && isWhole(one)) ? { readings: readings as Reading[], of, empty, whole } : null;
  };
  if (NOTHING.test(full)) return count(["0"], "", true);
  const span = SPAN.exec(text);
  if (span) return count([span[3]!], span[4], false, true);
  const part = PART.exec(text);
  // "3 of 10" alone says nothing.
  if (part) return part[1] || part[4] ? count([part[2]!, part[3]!], part[4], false, true) : null;
  const one = ONE.exec(text);
  if (one) return count([one[1]!], one[2]);
  const bare = BARE.exec(text);
  if (bare) return bare[1] || full !== text ? count([bare[2]!]) : null;
  const named = NAMED.exec(text);
  if (named) return count([named[2]!], named[1]);
  const none = EMPTY.exec(text);
  return none && !/\d/.test(text) ? count(["0"], none[1], true) : null;
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/\p{L}+/gu) ?? [];
/** "host" and "hosts", "query" and "queries" */
function sameWord(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short === long || long === `${short}s` || long === `${short}es` || (short.endsWith("y") && long === `${short.slice(0, -1)}ies`);
}
const has = (list: string[], word: string): boolean => list.some((one) => sameWord(one, word));

const ANYTHING = "result entry item row record match object data element".split(" ");
/** "12 results" and "57 in total" do not say what is counted. */
const isAnything = (of: string): boolean => !wordsOf(of).length || has(ANYTHING, wordsOf(of).at(-1)!);
const FILLER = "total all number count no of the a an in on at by to for with and or matching filtered".split(" ");
/** These are calculated from a list, and are not how long it is. */
const CALCULATED = "average avg mean median per rate ratio revenue value amount cost price spend income profit time duration score percent percentage share size change growth".split(" ");

/**
 * Does a card with this label count what is in the list behind its link?
 * "New customers" often links to the list of all customers, so every word of the label must be found in the link or in the list.
 * `null` when it does not, and "maybe" when a link has a filter that the label does not name.
 */
export function counts(label: string, link: string, heading: string, of: string, own?: Filters): "same" | "maybe" | null {
  const [its, kind] = [wordsOf(label).filter((word) => !FILLER.includes(word)), wordsOf(of).filter((word) => !FILLER.includes(word))];
  if (!its.length || its.some((word) => CALCULATED.includes(word))) return null;
  const { path, filters } = filtersIn(link, own);
  const place = [...wordsOf(path), ...wordsOf(heading)];
  const asked = filters.flatMap(wordsOf);
  const thing = kind.at(-1);
  const general = !thing || has(ANYTHING, thing);
  if (!general && !has([...its, ...place], thing)) return null;
  // "3 failed orders" is not the length of a list of pending orders.
  if (!kind.slice(0, -1).every((word) => has([...its, ...place, ...asked], word))) return null;
  const known = [...place, ...asked, ...(general ? [] : [thing])];
  if (its.every((word) => has(known, word))) return "same";
  return filters.length && its.some((word) => has(known, word)) ? "maybe" : null;
}

/** A link with a filter that clearly leads to the list of what this number counts. */
export const leadsToList = (found: Found, link: string): boolean => isWhole(found) && filtersIn(link).filters.some(Boolean) && counts(found.label, link, "", "") === "same";

/** A page with what it says about the length of its list. */
export interface ListPage {
  page: string;
  /** The address that was opened, and the one it led to. */
  at: string[];
  heading: string;
  counts: (Count & { text: string; index: number; filters: Filters })[];
}

export const leadsTo = (link: string | undefined, at: string[] | undefined): boolean => link !== undefined && (at ?? []).some((one) => sameAddress(link, one));

/** For every card that links to a list on another page: the length of that list, under the label of the card. */
export function listEntries(entries: Entry[], pages: ListPage[]): Entry[] {
  const made = new Map<string, Entry>();
  for (const { page, at, heading, counts: all } of pages) {
    for (const { page: from, link, reading, found, filters: own } of entries) {
      const key = keyOf(found.label);
      if (from === page || !reading || !leadsTo(link, at) || made.has(`${page} ${key}`)) continue;
      if (!isWhole(reading)) continue;
      if (entries.some((one) => one.page === page && keyOf(one.found.label) === key)) continue;
      const tied = all.flatMap((count) => {
        const tie = counts(found.label, link!, heading, count.of, own);
        return tie ? count.readings.map((one) => ({ count, tie, reading: one })) : [];
      });
      const options = tied.some(({ count }) => !count.empty) ? tied.filter(({ count }) => !count.empty) : tied;
      const fits = options.find((one) => overlap(one.reading, reading));
      const { count, tie, reading: its } = fits ?? options[0] ?? {};
      if (!count || !its) continue;
      const [texts, values] = [new Set(options.map((one) => one.count.text)), new Set(options.map((one) => `${one.reading.low} ${one.reading.high}`))];
      const entry: Entry = {
        page,
        index: count.index,
        at,
        found: { label: found.label, text: count.text, how: "count", low: its.low, high: Number.isFinite(its.high) ? its.high : null, unit: null, missing: false, link: null, filters: Object.fromEntries([...count.filters].map(([name, { shown }]) => [name, shown])) },
        reading: its,
        filters: count.filters,
      };
      if (!fits && values.size > 1) {
        if (texts.size > 1) entry.skip = `${page} shows several counts: ${[...texts].slice(0, 3).join(", ")}`;
        else entry.unsure = `"${count.text}" on ${page} can mean both numbers`;
      } else if (!fits && count.empty && isAnything(count.of)) entry.unsure = `"${count.text}" on ${page} can be about another part of the page`;
      else if (tie === "maybe") entry.unsure = `${from} links to this list, but it is not certain that both count the same`;
      made.set(`${page} ${key}`, entry);
    }
  }
  return [...made.values()];
}
