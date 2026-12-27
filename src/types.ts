import type { Page } from "@playwright/test";
import type { How } from "./labels.js";

export type { NumberFormat } from "./numbers.js";
export type { How } from "./labels.js";

/**
 * - `differs`: the same metric with the same filters, and the numbers cannot be equal
 * - `check`: the numbers cannot be equal, but it is not certain that they should be
 * - `changing`: the number moved while the pages were read
 * - `agrees`: the numbers are equal, or can be equal before rounding
 * - `skipped`: not compared
 */
export type Status = "differs" | "check" | "changing" | "agrees" | "skipped";

/** A number on a page. */
export interface Found {
  label: string;
  /** The number as the page shows it. */
  text: string;
  /** How the label was found. */
  how: How;
  /** The lowest value that this text can stand for. null when the page shows no value, or when there is no end. */
  low: number | null;
  high: number | null;
  unit: string | null;
  /** The page shows "—" or "N/A" instead of a number. */
  missing: boolean;
  /** Such as `{ "range": "Last 30 days" }`. */
  filters: Record<string, string>;
  /** Where the number links to. It is never opened. */
  link: string | null;
}

export interface Place extends Found {
  page: string;
  /** With the option `pictures`: this place on the page, as PNG files in base64. */
  pictures?: string[];
}

export interface Metric {
  label: string;
  status: Status;
  /** Why it has this status. Empty when it agrees. */
  reason: string;
  places: Place[];
}

export interface PageReport {
  /** The page as it was given, such as "/reports". */
  page: string;
  url: string;
  /** Why the page could not be read, or null. */
  problem: string | null;
  numbers: Found[];
  /** Numbers without a label that says something. */
  unlabelled: string[];
  /** Texts that say how long a list is, such as "12 hosts". They are compared with a number that links to this page. */
  counts: string[];
}

export interface Report {
  pages: PageReport[];
  /** Every metric that is shown in at least two places. */
  metrics: Metric[];
  notes: string[];
}

/** Reads numbers that are not plain text, such as those in a chart. */
export interface Reader {
  name: string;
  /** Only look at the page. Do not click or type. */
  read(page: Page): Promise<{ label: string; text: string; filters?: Record<string, string> }[]>;
}

/** A problem the user can fix. Shown without a stack trace. */
export class SetupError extends Error {}
