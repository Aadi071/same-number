/** Reads the numbers of one more country or style. */
export interface NumberFormat {
  name: string;
  /** Return null if this text is not in this format. Shortened numbers must return a range. */
  parse(text: string): { low: number; high: number; unit?: string } | null;
}

/** Every number is a range: `₹4.3L` can be anything from 4,25,000 to 4,35,000. */
export interface Reading {
  low: number;
  high: number;
  unit?: string;
  /** The range if the page cuts digits off instead of rounding: 1,259 shown as `1.2K`. */
  cut?: { low: number; high: number };
  /** The page shows fewer digits than the value has, such as `1.2K` or `12%`. */
  short: boolean;
  /** Write large numbers as 4,20,000 and not as 420,000. */
  indian: boolean;
}

const CODES = "USD EUR GBP INR JPY CNY AUD CAD CHF SGD HKD NZD SEK NOK DKK PLN CZK HUF RON BRL MXN CLP COP ARS ZAR AED SAR QAR KRW IDR MYR THB PHP VND TRY ILS EGP NGN KES PKR BDT LKR NPR".split(" ");
const DOLLARS = new Set(["USD", "AUD", "CAD", "SGD", "HKD", "NZD", "MXN", "CLP", "COP", "ARS"]);
const SYMBOLS: Record<string, string> = { "₹": "INR", RS: "INR", "RS.": "INR", "€": "EUR", "£": "GBP", US$: "USD", A$: "AUD", C$: "CAD", CA$: "CAD", AU$: "AUD", NZ$: "NZD", HK$: "HKD", S$: "SGD", R$: "BRL", "₩": "KRW", "₺": "TRY", "₪": "ILS", "₫": "VND", "฿": "THB", "₦": "NGN", "₱": "PHP", ZŁ: "PLN", KČ: "CZK" };

const SCALES: [RegExp, number][] = [
  [/^(k|thousand)$/i, 1e3],
  [/^(M|mn|mio|million)$/i, 1e6],
  [/^(B|bn|billion|G)$/i, 1e9],
  [/^(T|tn|trillion)$/i, 1e12],
  [/^(L|lakhs?|lacs?)$/i, 1e5],
  [/^(cr|crores?)$/i, 1e7],
];
const UNITS: [RegExp, string][] = [
  [/^(s|secs?|seconds?)$/i, "s"],
  [/^(mins?|minutes?)$/i, "min"],
  [/^(h|hrs?|hours?)$/i, "h"],
  [/^(d|days?)$/i, "d"],
  [/^weeks?$/i, "weeks"],
  [/^months?$/i, "months"],
  [/^(years?|yrs?)$/i, "years"],
  [/^lbs?$/i, "lb"],
  [/^(pts?|points?)$/i, "points"],
];

const CURRENCY = `(?:(?:US|A|AU|C|CA|NZ|HK|S|R)\\$|\\p{Sc}|Rs\\.?|zł|Kč|${CODES.join("|")})`;
const DIGITS = [
  "\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?", // 123,456.78
  "\\d{1,2}(?:,\\d{2})+,\\d{3}(?:\\.\\d+)?", // 1,23,456.78
  "\\d{1,3}(?:[\\u00a0\\u202f\\u2009'’]\\d{3})+(?:[.,]\\d+)?", // 1 234 567,89 and 1'234.50
  "\\d+(?:\\.\\d+)?|\\.\\d+",
].join("|");
const SCALE = "thousand|million|billion|trillion|lakhs?|lacs?|crores?|mio|mn|bn|tn|cr|[KMBGTL]";
const UNIT =
  "%|‰|°[CF]?|ms|secs?|seconds?|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?|yrs?|[smhd]|[KMGTP]i?B|kg|g|km|cm|mm|mi|ft|lbs?|oz|k?Wh|MWh|[kM]?W|x|bps|rpm|pts?|points?|pp|[\\p{L}°]{1,6}/[\\p{L}]{1,6}";
const NUMBER = new RegExp(
  `^(?<about>[~≈])?\\s*(?<bound>[<>≤≥])?\\s*(?<sign>[-−–])?\\s*(?<before>${CURRENCY})?\\s*(?<minus>[-−–])?\\s*(?<digits>${DIGITS})\\s*(?<scale>${SCALE})??\\s*(?<plus>\\+)?\\s*(?:(?<unit>${UNIT})|(?<after>${CURRENCY}))?$`,
  "iu",
);

const canonical = (text: string): string => SYMBOLS[text.toUpperCase()] ?? (CODES.includes(text.toUpperCase()) ? text.toUpperCase() : text);

const LASTS = [["d(?:ays?)?", 86400], ["h(?:(?:ou)?rs?)?", 3600], ["m(?:in(?:ute)?s?)?", 60], ["s(?:ec(?:ond)?s?)?", 1]] as const;
const DURATION = new RegExp(`^${LASTS.map(([name]) => `(?:(\\d+) ?${name})?`).join(",? ?")}$`, "i");

/** "3m 52s" as seconds. One part alone, such as "5m", is a normal number with a unit. */
function parseDuration(text: string): Reading | null {
  const parts = DURATION.exec(text)?.slice(1) ?? [];
  if (parts.filter(Boolean).length < 2) return null;
  const value = parts.reduce((sum, part, i) => sum + Number(part ?? 0) * LASTS[i]![1], 0);
  const step = LASTS[parts.findLastIndex(Boolean)]![1];
  return { low: value - step / 2, high: value + step / 2, cut: { low: value, high: value + step }, unit: "s", short: step > 1, indian: false };
}

/** The number in a text that is only a number, or null. */
export function parseNumber(text: string): Reading | null {
  let given = text.trim();
  const lasts = parseDuration(given);
  if (lasts) return lasts;
  // Accountants write a loss as (1,234).
  const inBrackets = /^\((.+)\)$/.exec(given) ?? /^(\p{Sc}\s*)\((.+)\)$/u.exec(given);
  if (inBrackets) given = inBrackets.slice(1).join("");
  const found = NUMBER.exec(given)?.groups;
  if (!found?.digits) return null;
  const { about, bound, digits, plus } = found;
  const currency = found.before ?? found.after;
  const grouped = /[\u00a0\u202f\u2009'’]/.test(digits);
  const plain = grouped ? digits.replace(/[\u00a0\u202f\u2009'’]/g, "").replace(",", ".") : digits.replaceAll(",", "");
  const [whole = "", decimals = ""] = plain.split(".");
  // Numbers such as 007 and 8412039481203948 are names of things.
  if (/^0\d/.test(whole) || whole.length > 15) return null;
  // "5m" is minutes, metres or millions. Next to a currency it can only be millions.
  let [times, unit] = [1, found.unit];
  let scale = found.scale;
  if (!scale && /^[MG]$/.test(unit ?? "")) [scale, unit] = [unit, undefined];
  if (scale) {
    if (scale === "m" && !currency) unit = "m";
    // "1.2B" is billions, and "512 B" is bytes.
    else if (scale === "B" && !currency && /\sB$/.test(given)) unit = "B";
    else if (/^[bgtl]$/.test(scale) && !currency) return null;
    else times = SCALES.find(([pattern]) => pattern.test(scale))![1];
  } else if (unit === "m" && currency) [times, unit] = [1e6, undefined];
  const step = times / 10 ** decimals.length;
  const size = Number(`${whole}${decimals}`) * step;
  const negative = Boolean(found.sign ?? found.minus ?? inBrackets);
  const value = negative ? -size : size;
  const name = currency ? canonical(currency) : unit && (UNITS.find(([pattern]) => pattern.test(unit))?.[1] ?? unit);
  const reading: Reading = {
    low: value - step / 2,
    high: value + step / 2,
    cut: negative ? { low: value - step, high: value } : { low: value, high: value + step },
    short: times > 1 || (step < 1 && !currency) || name === "%",
    indian: /^(L|lakhs?|lacs?|cr|crores?)$/i.test(scale ?? "") || /^\d{1,2}(,\d{2})+,\d{3}/.test(digits) || (name === "INR" && !/\d{3},\d{3}/.test(digits)),
    ...(name && { unit: name }),
  };
  if (bound || plus) {
    delete reading.cut;
    if (plus || />|≥/.test(bound!)) [reading.low, reading.high] = [value, Infinity];
    else [reading.low, reading.high] = [-Infinity, value];
  } else if (about) return null;
  return reading;
}

/** Two units that can be compared: the same one, or "$" with one of the dollars. `null` when only one of them has a unit. */
export function sameUnit(a: string | undefined, b: string | undefined): boolean | null {
  if (a === b) return true;
  if (!a || !b) return null;
  return (a === "$" && DOLLARS.has(b)) || (b === "$" && DOLLARS.has(a));
}

type Span = Pick<Reading, "low" | "high">;

/** Ranges that only touch do not overlap: 1,204 and 1,205 are different numbers. */
export function overlap(a: Span, b: Span): boolean {
  const room = Math.min(a.high, b.high) - Math.max(a.low, b.low);
  const size = Math.max(...[a.low, a.high, b.low, b.high].filter(Number.isFinite).map(Math.abs), 0);
  // A plugin can return an exact number, so a range of one point also counts.
  return room > size * 1e-12 || (room >= 0 && (a.low === a.high || b.low === b.high));
}

/** The numbers fit when one page cuts digits off, as in 1,259 and `1.2K`. */
export const overlapIfCut = (a: Reading, b: Reading): boolean => (a.cut !== undefined && a.short && overlap(a.cut, b)) || (b.cut !== undefined && b.short && overlap(b.cut, a));

const SIGNS: Record<string, string> = { INR: "₹", EUR: "€", GBP: "£", USD: "$" };

/** Write a value in the style of the page. */
export function show(value: number, { unit, indian }: Pick<Reading, "unit" | "indian">): string {
  const text = Math.abs(value).toLocaleString(indian ? "en-IN" : "en-US", { maximumFractionDigits: 6 });
  const minus = value < 0 ? "-" : "";
  if (!unit) return minus + text;
  if (/^\p{Sc}$/u.test(unit) || SIGNS[unit]) return `${minus}${SIGNS[unit] ?? unit}${text}`;
  return CODES.includes(unit) ? `${minus}${unit} ${text}` : `${minus}${text}${/^[%‰°x]/.test(unit) ? "" : " "}${unit}`;
}

/** What a shortened number can stand for, such as "₹4,25,000 to ₹4,35,000". */
export const meaning = (reading: Reading): string =>
  reading.high === Infinity ? `${show(reading.low, reading)} or more` : reading.low === -Infinity ? `less than ${show(reading.high, reading)}` : `${show(reading.low, reading)} to ${show(reading.high, reading)}`;
