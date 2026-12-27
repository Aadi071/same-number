import { leadsToList } from "./counts.js";
import { sameAddress } from "./filters.js";
import type { Found, Metric, Report, Status } from "./types.js";

export const FORMATS = ["text", "json", "github"] as const;
export type Format = (typeof FORMATS)[number];

/** Long lists hide what matters. */
const SHOWN: Partial<Record<Status, number>> = { check: 15, agrees: 10, skipped: 10 };

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** Make characters visible that cannot be seen, or that change how the text around them is shown. */
export const visible = (text: string): string => text.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, (char) => (/[\t\n]/.test(char) ? " " : `\\u{${char.codePointAt(0)!.toString(16)}}`));
export const sentence = (text: string): string => (/^[a-z]+[ ,:]/.test(text) && !/^https?:/.test(text) ? text[0]!.toUpperCase() + text.slice(1) : text);

export const withStatus = ({ metrics }: Report, status: Status): Metric[] => metrics.filter((one) => one.status === status);
export const pagesOf = ({ places }: Metric): string[] => [...new Set(places.map(({ page }) => page))];
export const filtersOf = ({ filters }: Found): string => Object.entries(filters).map(([name, value]) => `${name}: ${value}`).join(", ");
const texts = ({ places }: Metric): string => [...new Set(places.map(({ text }) => text))].slice(0, 3).join(" and ");

/** The same in one line, for metrics without a finding. */
export function brief(metric: Metric): string {
  if (metric.status === "agrees") return `agrees on ${count(pagesOf(metric).length, "page")} (${texts(metric)})`;
  return metric.status === "changing" ? `changing: ${metric.reason}` : `not compared: ${metric.reason}`;
}

/** One line with the result. */
export function headline(report: Report): string {
  if (report.pages.every(({ problem }) => problem)) return "No page could be read";
  const [wrong, open] = [withStatus(report, "differs").length, withStatus(report, "check").length];
  return `${wrong ? `${count(wrong, "metric does", "metrics do")} not agree` : "No metric disagrees"}${open ? `, ${count(open, "metric")} to check` : ""}`;
}

export function coverage(report: Report): string {
  const read = report.pages.filter(({ problem }) => !problem);
  const lists = new Set(report.metrics.flatMap(({ places }) => places.filter(({ how }) => how === "count").map(({ page }) => page)));
  const numbers = read.reduce((sum, page) => sum + page.numbers.length, lists.size);
  const lost = read.reduce((sum, page) => sum + page.unlabelled.length, 0);
  const [agree, changing, skipped] = (["agrees", "changing", "skipped"] as const).map((status) => withStatus(report, status).length) as [number, number, number];
  const rest = [agree && `${agree.toLocaleString("en-US")} ${agree === 1 ? "agrees" : "agree"}`, changing && `${changing} changing`, skipped && `${skipped.toLocaleString("en-US")} not compared`].filter(Boolean);
  return `Read ${count(numbers, "number")} on ${count(read.length, "page")}.${rest.length ? ` ${rest.join(", ")}.` : ""}${lost ? ` ${count(lost, "number")} without a clear label (see --list).` : ""}`;
}

/** What makes an uncertain result certain. */
export function tip(report: Report): string {
  return withStatus(report, "check").some(({ reason }) => /date range of .* not known/.test(reason)) ? 'Name the date range of your app under "filters", or what a page always shows under "shows", in same-number.config.json. Then these checks become certain.' : "";
}

/** Links to the list of what a number counts, when that page was not given. */
export function unlisted({ pages }: Report): string[] {
  const links = pages.flatMap(({ url, numbers }) =>
    numbers.flatMap((one) => {
      if (one.link === null || !URL.canParse(one.link, url)) return [];
      const { href, origin } = new URL(one.link, url);
      return origin === new URL(url).origin && leadsToList(one, href) && !pages.some((page) => sameAddress(page.url, href)) ? [one.link] : [];
    }),
  );
  return [...new Set(links)];
}

const linkTip = (report: Report): string => {
  const [first, ...more] = unlisted(report);
  return first === undefined ? "" : `A number links to ${visible(first)}${more.length ? `, and ${count(more.length, "more link")} like this` : ""}. Add that page, and its list is compared with the number.`;
};

function table(rows: string[][], indent: string): string[] {
  const widths = rows[0]?.map((_, i) => Math.max(...rows.map((row) => row[i]!.length))) ?? [];
  return rows.map((row) => `${indent}${row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ")}`.trimEnd());
}

export function text(report: Report, verbose = false): string {
  const lines: string[] = [];
  const names = report.metrics.map(({ label }) => visible(label).length);
  const width = Math.min(Math.max(16, ...names), 40);
  const title = (metric: Metric, rest: string): string => `${visible(metric.label).padEnd(width)}  ${visible(rest)}`;
  const more = (all: Metric[], status: Status, what: string): Metric[] => {
    const most = verbose ? Infinity : (SHOWN[status] ?? Infinity);
    if (all.length > most) hidden.push(`... and ${count(all.length - most, `more ${what}`, `more ${what}`)} (see --verbose)`);
    return all.slice(0, most);
  };
  let hidden: string[] = [];
  const flush = (): void => {
    lines.push(...hidden);
    hidden = [];
  };
  for (const [status, word] of [["differs", "does not agree"], ["check", "check"]] as const) {
    for (const metric of more(withStatus(report, status), status, "to check")) {
      const rows = metric.places.map((place) => [visible(place.page), visible(place.text), visible(filtersOf(place))]);
      lines.push(title(metric, word), ...table(rows, "  "), `  ${visible(sentence(metric.reason))}`, "");
    }
    if (hidden.length) lines.push(...hidden.splice(0), "");
  }
  for (const [status, what] of [["changing", "changing"], ["agrees", "that agree"], ["skipped", "not compared"]] as const) {
    lines.push(...more(withStatus(report, status), status, what).map((metric) => title(metric, brief(metric))));
    flush();
  }
  if (lines.length && lines.at(-1) !== "") lines.push("");
  const said = [...report.pages.filter(({ problem }) => problem).map(({ page, problem }) => `Not read: ${visible(page)}, ${visible(problem!)}`), ...report.notes.map((note) => `Note: ${visible(note)}`)];
  if (said.length) lines.push(...said, "");
  for (const one of [tip(report), linkTip(report)]) if (one) lines.push(`Tip: ${one}`, "");
  return [...lines, `${headline(report)}. ${coverage(report)}`].join("\n");
}

/** Everything that was read, page by page. */
export function list(report: Report): string {
  const lines: string[] = [];
  for (const { page, problem, numbers, unlabelled, counts } of report.pages) {
    lines.push(visible(page));
    if (problem) lines.push(`  Not read: ${visible(problem)}`);
    else if (!numbers.length) lines.push("  No numbers with a label");
    lines.push(...table(numbers.map((one) => [visible(one.label), visible(one.text), one.how, visible(filtersOf(one)), one.link === null ? "" : `links to ${visible(one.link)}`]), "  "));
    if (counts.length) lines.push(`  Length of a list: ${visible(counts.slice(0, 5).join(", "))}${counts.length > 5 ? ` and ${counts.length - 5} more` : ""}`);
    if (unlabelled.length) lines.push(`  Without a clear label: ${visible(unlabelled.slice(0, 20).join(", "))}${unlabelled.length > 20 ? ` and ${unlabelled.length - 20} more` : ""}`);
    lines.push("");
  }
  return [...lines, ...report.notes.map((note) => `Note: ${visible(note)}`), ...(report.notes.length ? [""] : []), ...(linkTip(report) ? [`Tip: ${linkTip(report)}`, ""] : []), "The third column says how the label was found."].join("\n");
}

/** Text from the pages goes into code marks, so it cannot add links, mentions or markup to a comment. */
function code(value: string): string {
  const flat = visible(value) || " ";
  const longest = Math.max(0, ...[...flat.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  // Markdown takes one space away at each end, but only when both ends have one.
  const space = longest || /^ .* $/.test(flat) ? " " : "";
  return `${fence}${space}${flat}${space}${fence}`;
}

const fold = (summary: string, lines: string[]): string[] => ["<details>", `<summary>${summary}</summary>`, "", ...lines, "", "</details>", ""];
const item = (metric: Metric): string[] => [
  `**${code(metric.label)}**`,
  "",
  ...metric.places.map((place) => `- ${code(place.page)} shows ${code(place.text)}${filtersOf(place) ? `, ${code(filtersOf(place))}` : ""}`),
  "",
  code(sentence(metric.reason)),
  "",
];
const MOST = 10;

/** A comment for the pull request. `limit` keeps it below the size that GitHub accepts. */
export function markdown(report: Report, limit = 60_000): string {
  const [wrong, open] = [withStatus(report, "differs"), withStatus(report, "check")];
  const lines = ["### same-number", "", `${headline(report)}.`, "", ...wrong.slice(0, MOST).flatMap(item)];
  if (wrong.length > MOST) lines.push(...fold(`${wrong.length - MOST} more`, wrong.slice(MOST).flatMap(item)));
  if (open.length) lines.push(...fold(`${count(open.length, "metric")} to check`, open.flatMap(item)));
  const unread = report.pages.filter(({ problem }) => problem);
  if (unread.length) lines.push(...unread.map(({ page, problem }) => `- Not read: ${code(page)}, ${code(problem!)}`), "");
  if (report.notes.length) lines.push(...report.notes.map((note) => `- Note: ${code(note)}`), "");
  lines.push(`<sub>${coverage(report)}</sub>`);
  const full = lines.join("\n");
  if (full.length <= limit) return full;
  // Cutting inside a fold would break the page, so give the short version.
  return [...lines.slice(0, 3), "", "The full list is too long for a comment. It is in the log of this job."].join("\n");
}
