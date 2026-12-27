import { readCount, type Count } from "./counts.js";
import { parseNumber, type NumberFormat, type Reading } from "./numbers.js";
import { parsePeriod, type Period } from "./periods.js";

/**
 * What a short text on a page is:
 * - `number`: only a number
 * - `minus`: a negative percentage, which is a value or a change
 * - `change`: "+12%" or "▲ 3"
 * - `missing`: "—" or "N/A"
 * - `pair`: a label and a number in one text, "Orders: 12"
 * - `period`: "Last 30 days"
 * - `versus`: "from last month"
 * - `opaque`: a value that is not a number, such as "12:30", "3 / 10" or a date
 * - `noise`: says nothing, such as "/" or a long sentence
 */
export type Kind = "number" | "minus" | "change" | "missing" | "pair" | "period" | "opaque" | "versus" | "noise" | "text";
export interface Word {
  kind: Kind;
  /** "7D" is a number of days in a card, and a period on a button. */
  period: boolean;
}

const MISSING = /^(?:[-–—―]{1,3}|n\/?a|null|nan|undefined|not available|no data|\$?-?nan%?|-?infinity%?)$/i;
const ARROW = "[▲▼△▽↑↓⬆⬇↗↘⇧⇩]\\ufe0f?";
const CHANGE = new RegExp(`^\\(?(?:${ARROW}\\s*[-+−]?|\\+)\\s*(.+?)\\)?$|^(.+?)\\s*${ARROW}$`, "u");
const VERSUS = /^(?:vs\.?|versus|compared|from|since|than|over|against)\b|\b(?:vs\.?|versus|compared (?:to|with)|(?:from|than|since|over) (?:last|previous|yesterday))\b/i;
const PAIR = /^(\p{L}[^:]{0,38}[^:\d]):\s*(\S.*)$/u;
/** What a link or a button does. */
const ACTION = /^(?:(?:view|see|show|read|load|learn) (?:all|more|less|details?|report|full .*)|view|details|more( info)?|edit|open|close|download|export|refresh|share|copy|back|next|previous|save|cancel|sign (?:in|up)|log ?in)\b\W*$/i;
/** Starts like a value, and has no real word in it. */
const OPAQUE = /^[\p{Sc}#(~≈<>+−-]*\s*\d/u;
const NO_WORD = /^(?:[^\p{L}]|\p{L}{1,2}(?!\p{L})|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun)[a-z]*|(?:sec|min|hour|day|week|month|year)[a-z]*|ago|utc|gmt|ist)+$/iu;
/** Longer texts are sentences. */
const LONGEST_LABEL = 60;

/** Languages that write 1,234.5 as 1.234,5. */
const COMMA = new Set("de es it pt nl da nb no sv fi pl cs sk tr ru uk fr id vi el hu ro bg hr sl sr et lv lt ca eu gl is".split(" "));
const POINT = /^(?:es-(?:mx|us|gt|hn|ni|pa|pe|pr|sv|do)|de-(?:ch|li)|it-ch)$/i;

/** Reads the texts of one page. */
export class Words {
  /** Numbers that can be read in two ways. */
  readonly unsure = new Set<string>();
  readonly #comma: boolean;

  constructor(
    private readonly formats: NumberFormat[],
    lang: string,
  ) {
    this.#comma = COMMA.has(lang.split("-")[0]!.toLowerCase()) && !POINT.test(lang);
  }

  number(text: string): Reading | null {
    const reading = this.#read(text);
    if (reading !== "unsure") return reading;
    this.unsure.add(text);
    return null;
  }

  /** How long a list is: "12 hosts" or "1–20 of 134". */
  count(text: string): Count | null {
    // "45 sec" is a number with a unit.
    if (this.#read(text)) return null;
    return readCount(text, (one) => {
      const reading = this.#read(one);
      return reading === "unsure" ? null : reading;
    });
  }

  /** The number in a text that someone marked with data-metric: "You have 12 new orders". Null when there are several. */
  inside(text: string): Reading | null {
    const count = this.count(text);
    if (count) return count.readings.length === 1 ? count.readings[0]! : null;
    const [one, ...more] = text.matchAll(/\d(?:[\d.,:/'’\u00a0\u202f\u2009-]*\d)?/g);
    if (!one || more.length) return null;
    const [before, after] = [text.slice(0, one.index), text.slice(one.index + one[0].length)];
    if (/[\p{L}\d]$/u.test(before) && !/\bRs$/i.test(before)) return null;
    const sign = /(?:\p{Sc}|\bRs\.?)\s?$/iu.exec(before)?.[0] ?? "";
    const scale = /^(?:\s?(?:[KMBLk]|Cr|lakhs?|crores?|thousand|million|billion)(?!\p{L}))?(?:\s?%|\+)?/u.exec(after)?.[0] ?? "";
    if (!scale && /^\p{L}/u.test(after)) return null;
    const reading = this.#read(`${sign}${one[0]}${scale}`);
    return reading === "unsure" ? null : reading;
  }

  #read(text: string): Reading | "unsure" | null {
    for (const format of this.formats) {
      const given = format.parse(text);
      if (given) return { low: given.low, high: given.high, short: given.high - given.low > 1, indian: false, ...(given.unit && { unit: given.unit }) };
    }
    const reading = parseNumber(text);
    return reading && this.#comma && /^[^\d.,]*\d{1,3}[.,]\d{3}[^\d.,]*$/.test(text) ? "unsure" : reading;
  }

  period = (text: string): Period | null => parsePeriod(text);

  /** The two parts of "Orders: 12". */
  pair(text: string): { label: string; number: string } | null {
    const [, label, number] = PAIR.exec(text) ?? [];
    return label && number && (MISSING.test(number) || this.number(number)) ? { label, number } : null;
  }

  isMissing = (text: string): boolean => MISSING.test(text);

  word(text: string): Word {
    const period = this.period(text) !== null;
    const word = (kind: Kind): Word => ({ kind, period });
    if (MISSING.test(text)) return word("missing");
    const number = this.number(text);
    if (number) return word(number.unit === "%" && number.high <= 0 ? "minus" : "number");
    const change = CHANGE.exec(text);
    if (change && this.number((change[1] ?? change[2])!)) return word("change");
    if (period) return word("period");
    if (this.pair(text)) return word("pair");
    if (VERSUS.test(text)) return word("versus");
    if (OPAQUE.test(text) && NO_WORD.test(text)) return word("opaque");
    return word(text.length > LONGEST_LABEL || ACTION.test(text) || !/\p{L}{2}|\p{Lo}|^#$/u.test(text) ? "noise" : "text");
  }
}
