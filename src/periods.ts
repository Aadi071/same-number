/**
 * A range of dates that a page shows, as a key that can be compared:
 * `last 30 day`, `this month`, `2026-12-01/2026-12-27`, or `? some text`.
 */
export type Period = string;

const UNITS: Record<string, [name: string, times: number]> = {
  h: ["hour", 1], hour: ["hour", 1], hr: ["hour", 1],
  d: ["day", 1], day: ["day", 1],
  w: ["day", 7], wk: ["day", 7], week: ["day", 7],
  m: ["month", 1], mo: ["month", 1], month: ["month", 1],
  q: ["month", 3], quarter: ["month", 3],
  y: ["month", 12], yr: ["month", 12], year: ["month", 12],
};
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const WORDS: Record<string, string> = {
  today: "today", yesterday: "yesterday",
  wtd: "this week", "week to date": "this week", "this week": "this week", "current week": "this week",
  mtd: "this month", "month to date": "this month", "this month": "this month", "current month": "this month",
  qtd: "this quarter", "quarter to date": "this quarter", "this quarter": "this quarter", "current quarter": "this quarter",
  ytd: "this year", "year to date": "this year", "this year": "this year", "current year": "this year",
  "all time": "all time", "all-time": "all time", alltime: "all time", lifetime: "all time",
  "last week": "previous week", "last month": "previous month", "last quarter": "previous quarter", "last year": "previous year",
  "previous week": "previous week", "previous month": "previous month", "previous quarter": "previous quarter", "previous year": "previous year",
};
const NUMBERS: Record<string, number> = { two: 2, three: 3, six: 6, seven: 7, twelve: 12, thirty: 30, ninety: 90 };
const WORD = Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|");
const ROLLING = `(?:last|past|trailing|rolling)\\s+(?:\\d+|${Object.keys(NUMBERS).join("|")})[\\s-]+(?:hours?|days?|weeks?|months?|quarters?|years?)`;

function rolling(count: number, unit: string): Period {
  const [name, times] = UNITS[unit]!;
  const all = count * times;
  return name === "hour" && all % 24 === 0 ? `last ${all / 24} day` : `last ${all} ${name}`;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const lastDay = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** One date as `2026-12-27`. The year can be missing. */
function day(text: string, year?: string, order?: "day" | "month"): { date: string; year?: string } | null {
  const iso = /^(\d{4})-(\d\d)-(\d\d)(?:[T ]\d\d:\d\d(?::\d\d)?.*)?$/.exec(text);
  if (iso) return { date: `${iso[1]}-${iso[2]}-${iso[3]}`, year: iso[1]! };
  const named = new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\\s+)?(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}|${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(\\d{4}))?$`, "i").exec(text);
  if (named) {
    const month = MONTHS.indexOf((named[2] ?? named[3])!.slice(0, 3).toLowerCase()) + 1;
    const its = named[5] ?? year;
    return { date: `${its ?? "????"}-${pad(month)}-${pad(Number(named[1] ?? named[4]))}`, ...(its && { year: its }) };
  }
  const slashed = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(text);
  if (!slashed) return null;
  const [first, second] = [Number(slashed[1]), Number(slashed[2])];
  const [its, month] = order === "day" ? [first, second] : order === "month" ? [second, first] : [0, 0];
  return month >= 1 && month <= 12 ? { date: `${slashed[3]}-${pad(month)}-${pad(its)}`, year: slashed[3]! } : null;
}

/** 03/04/2026 is in March or in April. Only a number above 12 tells what comes first. */
function orderOf(parts: string[]): "day" | "month" | undefined {
  const pairs = parts.map((part) => /^(\d{1,2})[/.](\d{1,2})[/.]\d{4}$/.exec(part));
  return pairs.some((one) => Number(one?.[1]) > 12) ? "day" : pairs.some((one) => Number(one?.[2]) > 12) ? "month" : undefined;
}

/** The period in a text that is only a period, or null. */
export function parsePeriod(given: string): Period | null {
  const text = given.trim().toLowerCase().replace(/\s+/g, " ").replace(/^(?:(?:in|for|over|during) )?(?:the )?(?=last|past|this|current|previous)/, "").replace(/^(?:date )?(?:range|period): ?/, "");
  if (WORDS[text]) return WORDS[text];
  const many = new RegExp(`^(?:last|past|trailing|rolling) (\\d+|[a-z]+)[ -]?(hour|hr|day|week|wk|month|quarter|year|yr|[hdwmqy])s?$`).exec(text) ?? /^(\d+)[ -]?(hour|hr|day|week|wk|month|mo|quarter|year|yr|[hdwmqy])s?$/.exec(text);
  if (many) {
    const count = NUMBERS[many[1]!] ?? Number(many[1]);
    return Number.isFinite(count) && count > 0 ? rolling(count, many[2]!) : null;
  }
  const month = new RegExp(`^${MONTH} (\\d{4})$`).exec(text);
  if (month) {
    const its = MONTHS.indexOf(month[1]!.slice(0, 3)) + 1;
    return `${month[2]}-${pad(its)}-01/${month[2]}-${pad(its)}-${lastDay(Number(month[2]), its)}`;
  }
  const quarter = /^(q[1-4]|h[12]|fy) ?'?(\d{4}|\d\d(?:-\d\d)?)$/.exec(text);
  if (quarter) return `${quarter[1]} ${quarter[2]}`;
  const parts = text.split(/\s+(?:[-–—→~]|to|until)\s+|\s*[–—→]\s*|(?<=\d{4})-(?=\d{1,2}[/.])/);
  if (parts.length !== 2) return null;
  const order = orderOf(parts);
  const end = day(parts[1]!, day(parts[0]!)?.year, order);
  const start = day(parts[0]!, end?.year, order);
  if (start && end) return `${start.date}/${end.date}`;
  // "Dec 1 – 27, 2026"
  const short = new RegExp(`^${MONTH} (\\d{1,2})$`).exec(parts[0]!);
  const rest = /^(\d{1,2}),? (\d{4})$/.exec(parts[1]!);
  if (short && rest) return `${day(`${parts[0]} ${rest[2]}`)!.date}/${day(`${short[1]} ${rest[1]} ${rest[2]}`)!.date}`;
  return parts.every((part) => /^\d{1,2}[/.]\d{1,2}[/.]\d{4}$/.test(part)) ? `? ${text}` : null;
}

/** Short forms that are clear inside a label, as in "Volume 24h". "3D" and "5M" are not. */
const SHORT = "(?:1|7|14|28|30|60|90|180|365)d|(?:1|6|12|24|48|72)h|1w|1y";
const INSIDE = new RegExp(`[(\\[·|,–—-]?\\s*(?:\\b(?:in|for|over|during|of)\\s+)?(?:\\bthe\\s+)?(?:\\b(${ROLLING}|${WORD}|${SHORT})\\b|\\((\\d+\\s?[hdwmy])\\))(?:'s\\b)?\\s*[)\\]]?`, "i");

/** Take a period out of a label: "Orders (last 7 days)" becomes "Orders" and `last 7 day`. */
export function splitPeriod(text: string): { rest: string; period?: Period; shown?: string } {
  const found = INSIDE.exec(text);
  const shown = found?.[1] ?? found?.[2];
  const period = shown && parsePeriod(shown);
  if (!found || !period) return { rest: text };
  return { rest: `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.replace(/\s+/g, " ").trim(), period, shown };
}

/** The same dates, other dates, or not certain. "Last 30 days" and "Dec 1 – Dec 30" could be the same. */
export function samePeriod(a: Period, b: Period): boolean | null {
  if (a === b) return true;
  const [first, second] = [a, b].map((one) => (one.startsWith("?") ? "unknown" : /^[\d?]{4}-/.test(one) ? "dates" : /^(q|h|fy)/.test(one) ? "named" : "words"));
  if (first === "unknown" || second === "unknown" || a.includes("????") || b.includes("????")) return null;
  return first === second ? false : null;
}
