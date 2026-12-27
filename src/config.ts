import { SetupError } from "./types.js";

export const CONFIG_FILE = "same-number.config.json";

export interface PageConfig {
  /** A path such as "/reports?range=30d", or a full address. */
  path: string;
  /** Filters that this page always has, but does not show: `{ "dateRange": "Last 30 days" }`. */
  shows: Record<string, string>;
}

export interface Config {
  baseUrl?: string;
  pages: PageConfig[];
  /** Labels that mean the same. */
  same: string[][];
  /** Labels that are the same and mean different things. */
  different: { label: string; reason: string }[];
  /** Where each filter is on the page, as a selector, or as "?store" for a part of the address. An empty object says that the app has no filters. */
  filters?: Record<string, string>;
  /** A file with a saved login, made by Playwright. */
  login?: string;
  /** Seconds to wait for a page. */
  timeout: number;
}

export const DEFAULTS: Config = { pages: [], same: [], different: [], timeout: 30 };

const filled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): value is Record<string, string> => isObject(value) && Object.values(value).every(filled);
export const isAddress = (text: string): boolean => /^https?:\/\//i.test(text) && URL.canParse(text);

export function parseConfig(text: string, file = CONFIG_FILE): Config {
  const bad = (problem: string): never => {
    throw new SetupError(`${file}: ${problem}`);
  };
  let given: unknown;
  try {
    given = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    return bad(`not valid JSON: ${(error as Error).message}`);
  }
  if (!isObject(given)) return bad("it must be an object");
  const config: Config = { ...DEFAULTS };
  for (const [key, value] of Object.entries(given)) {
    if (key === "$schema") continue;
    if (key === "baseUrl") {
      if (!filled(value) || !isAddress(value)) return bad('"baseUrl" must be an address such as "http://localhost:3000"');
      config.baseUrl = value;
    } else if (key === "pages") {
      if (!Array.isArray(value)) return bad('"pages" must be a list');
      config.pages = value.map((one: unknown) => {
        if (filled(one)) return { path: one, shows: {} };
        if (!isObject(one) || !filled(one.path) || (one.shows !== undefined && !isTexts(one.shows)) || Object.keys(one).some((name) => name !== "path" && name !== "shows")) {
          return bad('every page must be a path, or an object such as { "path": "/", "shows": { "dateRange": "Last 30 days" } }');
        }
        return { path: one.path, shows: one.shows ?? {} };
      });
    } else if (key === "same") {
      if (!Array.isArray(value) || !value.every((group) => Array.isArray(group) && group.length > 1 && group.every(filled))) return bad('"same" must be a list of groups, such as [["Revenue", "Total revenue"]]');
      config.same = value as string[][];
    } else if (key === "different") {
      if (!Array.isArray(value)) return bad('"different" must be a list');
      for (const one of value as unknown[]) {
        if (!isObject(one) || !filled(one.label)) return bad('every item in "different" needs a "label"');
        if (!filled(one.reason)) return bad(`"${one.label}" in "different" needs a "reason"`);
      }
      config.different = value as Config["different"];
    } else if (key === "filters") {
      if (!isTexts(value)) return bad('"filters" must be an object of selectors, such as { "dateRange": "#range" }');
      config.filters = value;
    } else if (key === "login") {
      if (!filled(value)) return bad('"login" must be the path of a file');
      config.login = value;
    } else if (key === "timeout") {
      if (typeof value !== "number" || !(value > 0)) return bad('"timeout" must be a number of seconds');
      config.timeout = value;
    } else return bad(`unknown setting "${key}"`);
  }
  return config;
}
