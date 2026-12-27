import { parsePeriod, splitPeriod, type Period } from "./periods.js";

/** Words that say too little on their own: "Total" is something else on every page. */
const GENERAL = new Set(
  "total|totals|grand total|subtotal|sub total|sum|count|value|values|amount|number|average|avg|mean|median|all|other|others|new|score|min|max|minimum|maximum|current|previous|change|difference|name|status|price|quantity|qty|rate|result|results|items|page|pages|per page|rows|showing|selected|active|inactive|open|closed|pending|completed|overview|summary|dashboard|details|statistics|stats|data|report|n|no|yes|on|off|live|today|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun".split("|"),
);
/** Columns that number things and do not measure them. */
const NOT_A_METRIC = /^(#|no\.?|s\.? ?no\.?|sr\.? ?no\.?|ids?|index|sku|asin|zip|zip code|postcode|pin code|phone|phone number|year|rank|position|version|port|order #|invoice #|code)$|\b(id|sku|code|phone)$/i;
const TOTAL_ROW = /^(grand |sub)?totals?:?$|^sum:?$/i;
const PLAIN_COLUMN = /^(value|values|amount|count|total|number|result|figure|#)$/i;

/** How a label was found. */
export type How = "attribute" | "linked" | "table" | "text" | "nearby" | "plugin" | "count";
export interface RawLabel {
  how: How;
  text?: string | null;
  row?: string | null;
  column?: string | null;
  /** The period above a group of columns. */
  period?: string;
}
export interface Label {
  text: string;
  period?: Period;
  /** The period as the page writes it. */
  shown?: string;
}

/** Take away what is around a label: colons, icons, and the unit in brackets. */
export const clean = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/\s*[([]\s*(?:\p{Sc}|%|INR|USD|EUR|GBP|Rs\.?|in (?:\p{Sc}|lakhs?|crores?|thousands?|millions?|%))\s*[)\]]/giu, "")
    .replace(/^[^\p{L}\p{N}#%]+|[^\p{L}\p{N}%)\]#.]+$/gu, "")
    .replace(/\s+/g, " ");

/** Labels that differ only in capitals, dashes or spaces are the same. */
export const keyOf = (label: string): string => clean(label).toLowerCase().replace(/[\s_-]+/g, " ").replace(/\.$/, "").trim();

export function isGeneral(label: string): boolean {
  const key = keyOf(label);
  return GENERAL.has(key.replace(/^(grand )?total /, "")) || !/\p{L}{2}/u.test(key);
}

/** The label of a number, or null when it has none that says something. */
export function readLabel({ text, row, column, period: above }: RawLabel): Label | null {
  if (column && NOT_A_METRIC.test(clean(column))) return null;
  let whole = text ?? "";
  const over = above && parsePeriod(above);
  let extra: Label = { text: "", ...(over && { period: over, shown: above }) };
  if (row || column) {
    const line = row ? splitPeriod(clean(row)) : { rest: "" };
    if (line.period) extra = { text: "", period: line.period, ...(line.shown && { shown: line.shown }) };
    const name = clean(line.rest);
    if (!column) whole = name;
    else if (!name) whole = column;
    else if (TOTAL_ROW.test(name)) whole = /^total\b/i.test(clean(column)) ? column : `Total ${clean(column)}`;
    else whole = PLAIN_COLUMN.test(clean(column)) ? name : `${name} / ${clean(column)}`;
  }
  const { rest, period, shown } = splitPeriod(whole);
  const label = clean(rest).replace(/\s+(?:in|for|over|during|of)(?:\s+the)?$/i, "");
  if (!label) return null;
  return { ...extra, text: label, ...(period && { period }), ...(shown && { shown }) };
}
