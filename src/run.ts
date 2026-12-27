import type { Browser, BrowserContext, Page } from "@playwright/test";
import { compareAll, type Entry } from "./compare.js";
import { DEFAULTS, isAddress, type Config, type PageConfig } from "./config.js";
import { listEntries, type ListPage } from "./counts.js";
import { filtersOf, fromAddress, type PageFilters } from "./filters.js";
import { readLabel, type How } from "./labels.js";
import type { NumberFormat, Reading } from "./numbers.js";
import { SetupError, type Found, type Metric, type PageReport, type Reader, type Report } from "./types.js";
import { openBrowser, openContext, pictures, visit, type Visit } from "./visit.js";
import { Words } from "./words.js";

export interface Options extends Partial<Config> {
  formats?: NumberFormat[];
  readers?: Reader[];
  /** Add a picture of every place of a finding. */
  pictures?: boolean;
  /** Where to look for Playwright. Default: the current folder. */
  dir?: string;
  /** Use this browser, and do not close it. */
  browser?: Browser;
}

/** Pages that are open at the same time. */
const AT_ONCE = 4;

async function eachOf<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        results[at] = await work(items[at]!);
      }
    }),
  );
  return results;
}

/** The full address of a page. Only addresses that the user wrote are opened. */
function address({ path }: PageConfig, baseUrl: string | undefined): string {
  if (isAddress(path)) return path;
  if (!baseUrl) throw new SetupError(`"${path}" needs "baseUrl" in the config file, or write the full address, such as http://localhost:3000${path.startsWith("/") ? path : "/"}`);
  // A base such as http://localhost/app keeps its folder.
  return new URL(path.replace(/^\//, ""), baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`).href;
}

interface PageResult {
  report: PageReport;
  entries: Entry[];
  notes: string[];
  visit: Visit;
  list: ListPage;
}

/** Where a link leads, as short as the names of the pages. */
const short = (link: string | null, from: string): string | null => (link && URL.canParse(from) && new URL(link).origin === new URL(from).origin ? link.slice(new URL(link).origin.length) || "/" : link);

const bound = (value: number | undefined): number | null => (value === undefined || !Number.isFinite(value) ? null : Number(value.toPrecision(15)));

async function readPage(page: Page, given: PageConfig, config: Config, { formats = [], readers = [] }: Options): Promise<PageResult> {
  let words = new Words(formats, "");
  const url = address(given, config.baseUrl);
  const seen = await visit(page, url, { timeout: config.timeout, filters: config.filters ?? {}, words: (lang) => (words = new Words(formats, lang)) });
  const name = given.path;
  const report: PageReport = { page: name, url: seen.url, problem: seen.problem, numbers: [], unlabelled: [], counts: seen.raw.counts };
  const [entries, notes]: [Entry[], string[]] = [[], []];
  const list: ListPage = { page: name, at: [url, seen.url], heading: seen.raw.heading, counts: [] };
  if (seen.problem) return { report, entries, notes, visit: seen, list };

  const filters: PageFilters = { address: fromAddress(seen.url, config.filters !== undefined), named: seen.named, shows: given.shows, complete: config.filters !== undefined };
  const add = (index: number, how: How, label: ReturnType<typeof readLabel>, text: string, raw: Parameters<typeof filtersOf>[0] & { link?: string | null }): void => {
    const reading: Reading | null = words.number(text) ?? (how === "attribute" ? words.inside(text) : null);
    const link = raw.link ?? null;
    if (!label) return void (reading && report.unlabelled.push(text));
    if (!reading && !words.isMissing(text)) return;
    const its = filtersOf(raw, label, filters);
    const found: Found = {
      label: label.text,
      text,
      how,
      low: bound(reading?.low),
      high: bound(reading?.high),
      unit: reading?.unit ?? null,
      missing: !reading,
      filters: Object.fromEntries([...its].map(([key, { shown }]) => [key, shown])),
      link: short(link, seen.url),
    };
    report.numbers.push(found);
    entries.push({ page: name, index, found, reading, filters: its, at: list.at, ...(link !== null && { link }) });
  };
  seen.raw.numbers.forEach((raw, index) => {
    const pair = raw.label?.how === "text" ? words.pair(raw.text) : null;
    if (raw.side) return;
    if (pair) add(index, "text", readLabel({ how: "text", text: pair.label }), pair.number, raw);
    else add(index, raw.label?.how ?? "nearby", raw.label && readLabel(raw.label), raw.text, raw);
  });
  seen.raw.counts.forEach((text, i) => {
    const count = words.count(text);
    if (count && !(count.empty && seen.raw.filled)) list.counts.push({ ...count, text, index: seen.raw.numbers.length + i, filters: filtersOf({ range: seen.raw.range, filters: [] }, {}, filters) });
  });
  for (const reader of readers) {
    let all: Awaited<ReturnType<Reader["read"]>>;
    try {
      all = await reader.read(page);
    } catch (error) {
      throw new SetupError(`The reader "${reader.name}" failed on ${name}: ${(error as Error).message.split("\n")[0]}`);
    }
    for (const { label, text, filters: own = {} } of all) {
      const range = Object.entries(own).find(([key]) => /date|range|period/i.test(key));
      add(-1, "plugin", readLabel({ how: "plugin", text: label }), text, { range: range ? { text: range[1], control: false, whole: false } : null, filters: Object.entries(own).filter((one) => one !== range) });
    }
  }
  for (const [metric, text] of seen.raw.unread) notes.push(`data-metric="${metric}" on ${name} was not read, because its text is "${text}". Put it around one number.`);
  if (words.unsure.size) notes.push(`${name} is in a language that writes 1.234,5, so ${[...words.unsure].slice(0, 3).join(", ")} can be read in two ways and was left out. A number format plugin can read it.`);
  if (seen.late) notes.push(`${name} still waited for data after ${Math.max(config.timeout, 10)} seconds, so numbers can be missing. A longer "timeout" in the config file helps.`);
  if (!report.numbers.length && !report.counts.length) notes.push(`${name} shows no number with a label. See --list, or add data-metric to the page.`);
  return { report, entries, notes, visit: seen, list };
}

/** The numbers of one metric on one page, to see if they moved. */
const textsOf = (entries: Entry[], label: string): string =>
  entries
    .filter(({ found }) => found.label === label)
    .map(({ found }) => found.text)
    .join("|");
/** What a text says about, without its numbers: "12 hosts" and "13 hosts" are the same. */
const without = (text: string): string => text.replace(/\d[\d.,]*/g, "0");

/** Read the pages of the findings once more. A number that moved is not a finding. */
async function confirm(context: BrowserContext, metrics: Metric[], first: Map<string, PageResult>, config: Config, pages: PageConfig[], options: Options): Promise<void> {
  const open = metrics.filter(({ status }) => status === "differs" || status === "check");
  const names = new Set(open.flatMap(({ places }) => places.map(({ page }) => page)));
  await eachOf(
    pages.filter(({ path }) => names.has(path)),
    async (given) => {
      const page = await context.newPage();
      const again = await readPage(page, given, config, options);
      for (const metric of open) {
        for (const place of metric.places) {
          if (place.page !== given.path || metric.status === "changing") continue;
          if (again.report.problem) {
            Object.assign(metric, { status: "check", reason: `${given.path} could not be read a second time: ${again.report.problem}` });
          } else if (place.how === "count" ? !again.report.counts.includes(place.text) : textsOf(again.entries, place.label) !== textsOf(first.get(given.path)!.entries, place.label)) {
            const now = place.how === "count" ? again.report.counts.find((one) => without(one) === without(place.text)) : again.entries.find(({ found }) => found.label === place.label)?.found.text;
            Object.assign(metric, { status: "changing", reason: `the number on ${given.path} moved from ${place.text} to ${now ?? "nothing"} while the pages were read` });
          } else if (options.pictures && again.visit.marks) {
            const same = place.how === "count" ? again.list.counts : again.entries.filter(({ found, index }) => index >= 0 && found.label === place.label).map(({ found, index }) => ({ text: found.text, index }));
            const entry = same.find(({ text }) => text === place.text);
            if (entry) place.pictures = await pictures(page, again.visit.marks, entry.index);
          }
        }
      }
      await page.close();
    },
  );
}

/** Open all pages, read their numbers and compare them. With `compare: false`, only read them. */
export async function check(options: Options, { compare = true } = {}): Promise<Report> {
  const config: Config = { ...DEFAULTS, ...options };
  const pages = [...new Map(config.pages.map((page) => [page.path, page])).values()];
  if (!pages.length) throw new SetupError("No pages given. Name them on the command line, or as \"pages\" in the config file");
  for (const page of pages) address(page, config.baseUrl);

  const browser = options.browser ?? (await openBrowser(options.dir ?? process.cwd()));
  let context: BrowserContext | undefined;
  try {
    const its = (context = await openContext(browser, config.login));
    const results = await eachOf(pages, async (given) => {
      const page = await its.newPage();
      const result = await readPage(page, given, config, options);
      await page.close();
      return result;
    });
    const notes = results.flatMap((one) => one.notes);
    const reached = new Map<string, string>();
    for (const { report } of results) {
      if (report.problem) continue;
      // Two pages that lead to the same address would always agree.
      const other = reached.get(report.url);
      if (other !== undefined) report.problem = `leads to the same address as ${other}`;
      else reached.set(report.url, report.page);
    }
    const good = results.filter(({ report }) => !report.problem);
    const entries = good.flatMap((one) => one.entries);
    const metrics = compare ? compareAll([...entries, ...listEntries(entries, good.map(({ list }) => list))], config) : [];
    if (compare) await confirm(its, metrics, new Map(good.map((one) => [one.report.page, one])), config, pages, options);
    const order = ["differs", "check", "changing", "agrees", "skipped"];
    metrics.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    return { pages: results.map(({ report }) => report), metrics, notes };
  } finally {
    await context?.close();
    if (!options.browser) await browser.close();
  }
}
