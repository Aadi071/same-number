import type { PageConfig } from "./config.js";
import type { Label } from "./labels.js";
import { parsePeriod, samePeriod, type Period } from "./periods.js";
import type { RawNumber } from "./extract.js";

export interface Filter {
  shown: string;
  /** Only for the date range. */
  period?: Period;
  /** What a page is about, from its address: `/clients/7`. */
  item?: true;
}
export type Filters = Map<string, Filter>;

const RANGE = "range";
const isRange = (name: string): boolean => /date|range|period|time/i.test(name);
const asRange = (shown: string): Filter => ({ shown, period: parsePeriod(shown) ?? `? ${shown.toLowerCase()}` });
const filter = (name: string, shown: string): [string, Filter] => (isRange(name) ? [RANGE, asRange(shown)] : [name, { shown }]);

/** Parts of an address that do not change the numbers. */
const NOISE = /^(utm_.*|page|p|sort.*|order.*|dir|direction|tab|view|lang|locale|theme|limit|per_?page|page_?size|size|offset|interval|granularity|ref|fbclid|gclid|v|embed|debug|_.*)$/i;
const FROM = /^(from|start|since|after|start_?(date|time)|(date|time)_?(from|start))$/i;
const TO = /^(to|end|until|before|end_?(date|time)|(date|time)_?(to|end))$/i;
const ID = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|(?=[^\d]*\d)[\w-]{20,})$/i;

/** The value of `?store=5`, also when it is after the `#`. */
export function parameter(address: string, name: string): string | null {
  if (!URL.canParse(address)) return null;
  const { searchParams, hash } = new URL(address);
  return new URLSearchParams(hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "").get(name) || searchParams.get(name) || null;
}

/** Parts of an address that only say how a list is shown. */
const SHOWN = /^(utm_.*|page|p|sort.*|order.*|dir|direction|limit|per_?page|page_?size|size|offset|ref|fbclid|gclid)$/i;

/** The path of an address, and its filters without the date range and without those that the page of the link has too. */
export function filtersIn(address: string, own?: Filters): { path: string; filters: string[] } {
  const filters = [...fromAddress(address)].filter(([name, { shown }]) => name !== RANGE && own?.get(name)?.shown !== shown).map(([name, { shown, item }]) => (item ? "" : `${name} ${shown}`));
  if (!URL.canParse(address)) return { path: "", filters };
  const { pathname, hash } = new URL(address);
  return { path: `${pathname} ${/^#!?\//.test(hash) ? hash.split("?")[0] : ""}`, filters };
}

const read = new Map<string, string>();
/** The same page of the app, also when the parts are in another order. */
export function sameAddress(a: string, b: string): boolean {
  const parts = (address: string): string => {
    const known = read.get(address);
    if (known !== undefined) return known;
    if (!URL.canParse(address)) return "";
    const { origin, pathname, searchParams, hash } = new URL(address);
    const [route, inHash = ""] = /^#!?\//.test(hash) ? hash.split("?") : [""];
    const asked = [...searchParams, ...new URLSearchParams(inHash)].filter(([name, value]) => value && !SHOWN.test(name)).map(String);
    const text = JSON.stringify([origin, pathname.replace(/\/$/, ""), route!.replace(/\/$/, ""), asked.sort()]);
    read.set(address, text);
    return text;
  };
  return parts(a) !== "" && parts(a) === parts(b);
}

/** What the address says: `/clients/7?range=30d` is about client 7 and the last 30 days. With `complete`, only dates and items count. */
export function fromAddress(address: string, complete = false): Filters {
  const filters: Filters = new Map();
  if (!URL.canParse(address)) return filters;
  const url = new URL(address);
  const inHash = url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?") + 1) : "";
  const parts = `${url.pathname}/${/^#!?\//.test(url.hash) ? url.hash.replace(/^#!?/, "").split("?")[0] : ""}`.split("/").filter(Boolean);
  parts.forEach((part, i) => {
    if (ID.test(part)) filters.set(parts[i - 1] ?? "item", { shown: part, item: true });
  });
  let [from, to] = ["", ""];
  for (const [name, value] of [...url.searchParams, ...new URLSearchParams(inHash)]) {
    if (!value || NOISE.test(name)) continue;
    if (FROM.test(name)) from = value;
    else if (TO.test(name)) to = value;
    else if (/^days$/i.test(name)) filters.set(RANGE, asRange(`${value} days`));
    else if (!complete || isRange(name)) filters.set(...filter(name, value));
  }
  if (from || to) filters.set(RANGE, asRange(`${from || "?"} – ${to || "now"}`));
  return filters;
}

export interface PageFilters {
  address: Filters;
  /** From the config file: null when the filter is not on the page. */
  named: Record<string, string | null>;
  shows: PageConfig["shows"];
  /** The config file names all filters of the app. */
  complete: boolean;
}

/** The filters of one number. What is closest to it wins. */
export function filtersOf(raw: Pick<RawNumber, "range" | "filters">, label: Pick<Label, "period" | "shown">, page: PageFilters): Filters {
  const all: Filters = new Map(page.address);
  if (!page.complete) for (const [name, shown] of raw.filters) all.set(...filter(name, shown));
  const own = raw.range !== "several" && raw.range ? raw.range : null;
  if (raw.range === "several") all.delete(RANGE);
  if (own) all.set(RANGE, asRange(own.text));
  const said = [...Object.entries(page.named).filter((one): one is [string, string] => one[1] !== null), ...Object.entries(page.shows)];
  for (const [name, shown] of said) all.set(...filter(name, shown));
  // "in the last 7 days" inside a card is about that card, whatever the page as a whole shows.
  if (own && !own.control && !own.whole) all.set(RANGE, asRange(own.text));
  if (label.period) all.set(RANGE, { shown: label.shown ?? label.period, period: label.period });
  return all;
}

export interface Relation {
  same: boolean | null;
  /** Why the filters are different, or why it is not certain. */
  reason: string;
}

/** The same filters, other filters, or not certain. */
export function compareFilters(a: { page: string; filters: Filters }, b: { page: string; filters: Filters }, named: string[], complete: boolean): Relation {
  let open = "";
  const names = new Set([...a.filters.keys(), ...b.filters.keys()]);
  for (const name of names) {
    const [first, second] = [a.filters.get(name), b.filters.get(name)];
    if (first && second) {
      const same = first.period && second.period ? samePeriod(first.period, second.period) : first.shown.toLowerCase() === second.shown.toLowerCase();
      if (same === false) return { same, reason: name === RANGE ? "different date ranges" : `different filters (${name}: ${first.shown}, ${second.shown})` };
      if (same === null) open ||= `"${first.shown}" and "${second.shown}" may be different ranges`;
      continue;
    }
    const [has, lacks] = first ? [a, b] : [b, a];
    const { shown, item } = (first ?? second)!;
    if (item) return { same: false, reason: `${has.page} is about one item (${name}: ${shown})` };
    open ||= name === RANGE ? `the date range of ${lacks.page} is not known, so it may be a different range` : `only ${has.page} has the filter "${name}: ${shown}"`;
  }
  // Without any help, a page without a date range could still have one that was not seen.
  if (!complete && !names.has(RANGE)) open ||= `the date range of ${a.page} and ${b.page} is not known, so they may be different ranges`;
  if (complete) {
    const lost = named.find((name) => !names.has(isRange(name) ? RANGE : name));
    if (lost) open ||= `the filter "${lost}" was not found on ${a.page} and ${b.page}`;
  }
  return open ? { same: null, reason: open } : { same: true, reason: "" };
}
