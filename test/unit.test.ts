import { expect, test } from "vitest";
import { compareAll, type Entry } from "../dist/compare.js";
import { parseConfig } from "../dist/config.js";
import { counts } from "../dist/counts.js";
import { compareFilters, filtersOf, fromAddress, parameter, sameAddress } from "../dist/filters.js";
import { isGeneral, keyOf, readLabel } from "../dist/labels.js";
import { meaning, overlap, overlapIfCut, parseNumber, sameUnit } from "../dist/numbers.js";
import { parsePeriod, samePeriod } from "../dist/periods.js";
import { Words } from "../dist/words.js";

test.for([
  ["₹4,20,000", 419999.5, 420000.5, "INR"],
  ["₹4.3L", 425000, 435000, "INR"],
  ["₹ 4.2 Cr", 41500000, 42500000, "INR"],
  ["Rs. 4,20,000", 419999.5, 420000.5, "INR"],
  ["4.2 lakh", 415000, 425000, undefined],
  ["1,23,456", 123455.5, 123456.5, undefined],
  ["123,456", 123455.5, 123456.5, undefined],
  ["1.2K", 1150, 1250, undefined],
  ["1.2M", 1150000, 1250000, undefined],
  ["£1.2m", 1150000, 1250000, "GBP"],
  ["5m", 4.5, 5.5, "m"],
  ["12%", 11.5, 12.5, "%"],
  ["19.1 G", 19050000000, 19150000000, undefined],
  ["14,596 GH/s", 14595.5, 14596.5, "GH/s"],
  ["$1,250.00", 1249.995, 1250.005, "$"],
  ["1,250 USD", 1249.5, 1250.5, "USD"],
  ["(1,234)", -1234.5, -1233.5, undefined],
  ["-₹4,000", -4000.5, -3999.5, "INR"],
  ["−12", -12.5, -11.5, undefined],
  ["99+", 99, Infinity, undefined],
  ["<1%", -Infinity, 1, "%"],
  ["1\u202f234\u202f567,89", 1234567.885, 1234567.895, undefined],
  ["1'234", 1233.5, 1234.5, undefined],
  ["512 B", 511.5, 512.5, "B"],
  ["3 days", 2.5, 3.5, "d"],
  ["3m 52s", 231.5, 232.5, "s"],
  ["3 min 1s", 180.5, 181.5, "s"],
  ["2h 15m", 8070, 8130, "s"],
] as const)("%s is a number", ([text, low, high, unit]) => {
  const reading = parseNumber(text)!;
  expect(reading.low).toBeCloseTo(low, 4);
  expect(reading.high).toBeCloseTo(high, 4);
  expect(reading.unit).toBe(unit);
});

test.for(["12 orders", "007", "12:30", "1.2.3", "4.5/5", "12,34", "1.234,56 €", "TOP 10", "#12", "27 Dec 2026", "8412039481203948123", "", "K", "~1.2K"])("%s is not a number", (text) => {
  expect(parseNumber(text)).toBeNull();
});

const fits = (a: string, b: string): boolean => overlap(parseNumber(a)!, parseNumber(b)!);
test("F2: rounding is not a difference", () => {
  expect(fits("₹4,20,000", "₹4.2L")).toBe(true);
  expect(fits("₹4,20,000", "₹4.3L")).toBe(false);
  expect(fits("1,204", "1.2K")).toBe(true);
  expect(fits("1,204", "1,205")).toBe(false);
  expect(fits("0.1", "0.2")).toBe(false);
  expect(fits("₹4,20,000", "₹4,20,000.49")).toBe(true);
  expect(fits("1.2M", "1,234,567")).toBe(true);
  expect(fits("99+", "140")).toBe(true);
  expect(fits("99+", "12")).toBe(false);
  expect(overlapIfCut(parseNumber("1,259")!, parseNumber("1.2K")!)).toBe(true);
  expect(overlapIfCut(parseNumber("1,204")!, parseNumber("1,205")!)).toBe(false);
  expect(meaning(parseNumber("₹4.3L")!)).toBe("₹4,25,000 to ₹4,35,000");
  expect(meaning(parseNumber("1.2K")!)).toBe("1,150 to 1,250");
  expect(meaning(parseNumber("12%")!)).toBe("11.5% to 12.5%");
});

test("a dollar sign fits every dollar, and a missing unit is not certain", () => {
  expect([sameUnit("$", "USD"), sameUnit("$", "CAD"), sameUnit("USD", "CAD"), sameUnit("INR", "%"), sameUnit("INR", undefined)]).toEqual([true, true, false, false, null]);
});

test.for([
  ["Last 30 days", "30D", true],
  ["last 7 days", "Past week", null],
  ["Last 7 days", "1 week", true],
  ["Last 7 days", "Last 30 days", false],
  ["Last month", "Last 30 days", false],
  ["This month", "MTD", true],
  ["Dec 1 – Dec 27, 2026", "2026-12-01 – 2026-12-27", true],
  ["12/01/2026 - 12/27/2026", "Dec 1 - 27, 2026", true],
  ["1 Dec 2026 to 31 Dec 2026", "December 2026", true],
  ["01/02/2026 - 03/02/2026", "Jan 2 – Mar 2, 2026", null],
  ["Last 30 days", "Nov 28 – Dec 27, 2026", null],
  ["Q3 2026", "Q4 2026", false],
  ["24h", "Last 1 day", true],
])("%s and %s: %s", ([a, b, same]) => {
  const [first, second] = [a, b].map((text) => parsePeriod(text as string) ?? `? ${text}`);
  expect(samePeriod(first!, second!)).toBe(same);
});

test.for([
  [{ text: "Orders (last 7 days)" }, "Orders", "last 7 day"],
  [{ text: "Orders today" }, "Orders", "today"],
  [{ text: "MTD revenue:" }, "revenue", "this month"],
  [{ text: "New users in the last 7 days" }, "New users", "last 7 day"],
  [{ text: "Volume 24h" }, "Volume", "last 1 day"],
  [{ text: "3D views" }, "3D views", undefined],
  [{ text: "Total revenue (₹)" }, "Total revenue", undefined],
  [{ row: "Acme", column: "Revenue" }, "Acme / Revenue", undefined],
  [{ row: "Total", column: "Revenue" }, "Total Revenue", undefined],
  [{ row: "Revenue", column: "Value" }, "Revenue", undefined],
  [{ row: "Last 7 days", column: "Orders" }, "Orders", "last 7 day"],
])("the label of %o is %s", ([raw, text, period]) => {
  const label = readLabel({ how: "nearby", ...(raw as object) });
  expect([label?.text, label?.period]).toEqual([text, period]);
});

test("labels that say too little, and columns that only number things", () => {
  expect(["Total", "TOTAL:", "Count", "Total amount", "Grand total", "#", "November", "Mon"].filter((label) => !isGeneral(label))).toEqual([]);
  expect(["Total revenue", "Orders", "Active users", "注文数"].filter(isGeneral)).toEqual([]);
  expect(readLabel({ how: "table", row: "Acme", column: "ID" })).toBeNull();
  expect(readLabel({ how: "nearby", text: "Today" })).toBeNull();
  expect(keyOf("Active-Users ")).toBe(keyOf("active users:"));
});

test("what a short text is", () => {
  const words = new Words([], "en");
  const kinds = (...texts: string[]): string[] => texts.map((text) => words.word(text).kind);
  expect(kinds("1,204", "+12%", "▲ 3.1%", "-12%", "—", "N/A", "Orders: 12", "Last 30 days", "vs last month", "from last week", "/", "Orders", "12:30", "3 / 10", "27 Dec 2026", "2 hours ago", "30-day active users", "View all", "Open tickets")).toEqual(["number", "change", "change", "minus", "missing", "missing", "pair", "period", "versus", "versus", "noise", "text", "opaque", "opaque", "opaque", "opaque", "text", "noise", "text"]);
  expect(words.word("7D")).toEqual({ kind: "number", period: true });
  const german = new Words([], "de");
  expect([german.number("1.234"), german.number("12"), [...german.unsure]]).toEqual([null, expect.anything(), ["1.234"]]);
});

const shown = (address: string): Record<string, string> => Object.fromEntries([...fromAddress(address)].map(([name, { shown }]) => [name, shown]));
test("filters in the address", () => {
  expect(shown("http://a/reports?range=30d&page=2&utm_source=x&store=5")).toEqual({ range: "30d", store: "5" });
  expect(shown("http://a/reports?from=2026-12-01&to=2026-12-27")).toEqual({ range: "2026-12-01 – 2026-12-27" });
  expect(shown("http://a/#/clients/7?days=7")).toEqual({ clients: "7", range: "7 days" });
  expect(Object.fromEntries(fromAddress("http://a/?category=Visitors&period=30d", true))).toEqual({ range: { shown: "30d", period: "last 30 day" } });
  expect([parameter("http://a/?store=5", "store"), parameter("http://a/#/x?store=6", "store"), parameter("http://a/", "store")]).toEqual(["5", "6", null]);
  expect(shown("http://a/clients/550e8400-e29b-41d4-a716-446655440000/orders")).toEqual({ clients: "550e8400-e29b-41d4-a716-446655440000" });
});

const page = (name: string, range?: string, filters: [string, string][] = [], more = {}) => ({
  page: name,
  filters: filtersOf({ range: range ? { text: range, control: true, whole: true } : null, filters }, {}, { address: fromAddress(`http://a${name}`), named: {}, shows: {}, complete: false, ...more }),
});
test("filters are the same, different or not known", () => {
  const same = (a: ReturnType<typeof page>, b: ReturnType<typeof page>, complete = false): boolean | null => compareFilters(a, b, [], complete).same;
  expect(same(page("/", "Last 30 days"), page("/b", "30d"))).toBe(true);
  expect(same(page("/", "Last 30 days"), page("/b", "Last 7 days"))).toBe(false);
  expect(same(page("/", "Last 30 days"), page("/b"))).toBeNull();
  expect(same(page("/"), page("/b"))).toBeNull();
  expect(same(page("/"), page("/b"), true)).toBe(true);
  expect(same(page("/", "Last 30 days"), page("/b", "Last 30 days", [["Store", "North"]]))).toBeNull();
  expect(same(page("/", "30d", [["Store", "South"]]), page("/b", "30d", [["Store", "North"]]))).toBe(false);
  expect(same(page("/", "30d"), page("/clients/7", "30d"))).toBe(false);
  expect(same(page("/clients/8", "30d"), page("/clients/7", "30d"))).toBe(false);
  expect(same(page("/clients/7/orders", "30d"), page("/clients/7", "30d"))).toBe(true);
  expect(same(page("/", undefined, [], { complete: true, shows: { dateRange: "Last 30 days" } }), page("/b", "30d", [], { complete: true, named: { dateRange: "30 days" } }), true)).toBe(true);
});

test("a period inside a card wins over the one of the page", () => {
  const filters = filtersOf({ range: { text: "Last 7 days", control: false, whole: false }, filters: [] }, {}, { address: new Map(), named: { dateRange: "Last 30 days" }, shows: {}, complete: true });
  expect(filters.get("range")!.shown).toBe("Last 7 days");
});

const entry = (name: string, label: string, text: string, range = "Last 30 days"): Entry => {
  const reading = parseNumber(text);
  return { ...page(name, range), index: 0, reading, found: { label, text, how: "nearby", low: 0, high: 0, unit: null, missing: !reading, link: null, filters: {} } };
};
const result = (entries: Entry[], config = {}): string[] => compareAll(entries, { same: [], different: [], ...config }).map(({ label, status, reason }) => `${label}: ${status}${reason && `, ${reason}`}`);

test("comparing", () => {
  expect(result([entry("/", "Orders", "1,204"), entry("/b", "orders", "1,205")])).toEqual(["Orders: differs, The difference is 1 (less than 0.1%)"]);
  expect(result([entry("/", "Orders", "1,204"), entry("/b", "Orders", "1,504")])).toEqual(["Orders: differs, The difference is 300 (19.9%)"]);
  expect(result([entry("/", "Orders", "1,259"), entry("/b", "Orders", "1.2K")])).toEqual(["Orders: check, these fit only if a page cuts digits off instead of rounding"]);
  expect(result([entry("/", "Orders", "1,204"), entry("/b", "Orders", "—")])).toEqual(['Orders: check, /b shows "—" and no value']);
  expect(result([entry("/", "Sales", "₹400"), entry("/b", "Sales", "$500")])).toEqual(["Sales: skipped, different units: ₹400 and $500"]);
  expect(result([entry("/", "Sales", "₹400"), entry("/b", "Sales", "500")])).toEqual(["Sales: check, only one of them has a unit"]);
  expect(result([entry("/", "Total", "4"), entry("/b", "Total", "5")])).toEqual(["Total: skipped, the label is too general"]);
  expect(result([entry("/", "Orders", "4"), entry("/clients/7", "Orders", "5")])).toEqual(["Orders: skipped, /clients/7 is about one item (clients: 7)"]);
  expect(result([entry("/", "Orders", "4")])).toEqual([]);
});

test("F5: without a known range it is a check, never a difference", () => {
  const unknown = (name: string, text: string): Entry => ({ ...entry(name, "Orders", text), ...page(name) });
  expect(result([entry("/", "Orders", "4"), unknown("/b", "5")])).toEqual(["Orders: check, the date range of /b is not known, so it may be a different range"]);
  expect(result([unknown("/", "4"), unknown("/b", "5")])).toEqual(["Orders: check, the date range of / and /b is not known, so they may be different ranges"]);
  expect(result([unknown("/", "4"), unknown("/b", "5")], { filters: {} })).toEqual(["Orders: differs, The difference is 1 (20%)"]);
});

test("the same label twice on a page is a list, unless the values are equal", () => {
  expect(result([entry("/", "Stock level", "₹4"), entry("/", "Stock level", "₹5"), entry("/b", "Stock level", "₹6")])).toEqual(["Stock level: skipped, / shows it 2 times with different values"]);
  expect(result([entry("/", "Orders", "4"), entry("/", "Orders", "4"), entry("/b", "Orders", "6")])).toEqual(["Orders: differs, The difference is 2 (33.3%)"]);
  expect(result([entry("/", "Orders", "4", "Today"), entry("/", "Orders", "9", "Last 30 days"), entry("/b", "Orders", "9")])).toEqual(["Orders: agrees"]);
});

test("a number that a page shows twice is one place", () => {
  const [metric] = compareAll([entry("/", "Orders", "4"), entry("/", "Orders", "4"), entry("/b", "Orders", "6")], { same: [], different: [] });
  expect(metric!.places.map(({ page, text }) => `${page} ${text}`)).toEqual(["/ 4", "/b 6"]);
});

test("F7: labels that mean the same, and labels that do not", () => {
  const two = [entry("/", "Revenue", "₹4"), entry("/b", "Total revenue", "₹5")];
  expect(result(two)).toEqual([]);
  expect(result(two, { same: [["Total revenue", "Revenue"]] })).toEqual(["Total revenue: differs, The difference is ₹1 (20%)"]);
  expect(result([entry("/", "Total", "4"), entry("/b", "Orders", "5")], { same: [["Total", "Orders"]] })).toEqual(["Total: differs, The difference is 1 (20%)"]);
  expect(result([entry("/", "Users", "4"), entry("/b", "Users", "5")], { different: [{ label: "users", reason: "Staff and customers" }] })).toEqual(["Users: skipped, different by your config file: Staff and customers"]);
});

test.for([
  ["[]", "must be an object"],
  ["{", "not valid JSON"],
  ['{ "page": [] }', 'unknown setting "page"'],
  ['{ "baseUrl": "localhost:3000" }', '"baseUrl" must be an address'],
  ['{ "pages": [{ "url": "/" }] }', "every page must be a path"],
  ['{ "same": [["Revenue"]] }', '"same" must be a list of groups'],
  ['{ "different": [{ "label": "Total" }] }', 'needs a "reason"'],
  ['{ "filters": ["#range"] }', '"filters" must be an object'],
  ['{ "timeout": 0 }', '"timeout" must be a number'],
])("the config %s is refused", ([text, message]) => {
  expect(() => parseConfig(text!)).toThrow(message);
});

const middle = ({ low, high }: { low: number; high: number }): number => (high === Infinity ? low : (low + high) / 2);
test.for<[string, number[], string]>([
  ["12 hosts", [12], "hosts"],
  ["1,204 failed orders", [1204], "failed orders"],
  ["Showing 12 hosts", [12], "hosts"],
  ["Total: 12 items", [12], "items"],
  ["12 results found.", [12], "results"],
  ["57 total", [57], ""],
  ["Showing 57", [57], ""],
  ["1–20 of 134", [134], ""],
  ["1-20 of 1.2K hosts", [1200], "hosts"],
  ["Showing 1 to 10 of 57 entries", [57], "entries"],
  ["Showing 1 to 5 of 5 entries (filtered from 57 total entries)", [5], "entries"],
  ["Displaying orders 1\u00a0-\u00a025 of 134 in total", [134], ""],
  ["Showing 20 of 134", [20, 134], ""],
  ["12 of 134 hosts", [12, 134], "hosts"],
  ["Hosts (12)", [12], "Hosts"],
  ["99+ alerts", [99], "alerts"],
  ["No Dag found", [0], "Dag"],
  ["No hosts match your filters", [0], "hosts"],
  ["Nothing found", [0], ""],
])("%s says how long a list is", ([text, numbers, of]) => {
  const count = new Words([], "").count(text)!;
  expect([count.readings.map(middle), count.of]).toEqual([numbers, of]);
});

test.for(["12", "Orders", "3 of 10", "3 / 10", "Page 1 of 12", "10 rows per page", "0 of 10 row(s) selected.", "12 minutes ago", "Step 2 of 4", "₹400 sales", "Orders: 12", "Windows 11", "2 GB of 10 GB", "0.04 Gwei", "45 sec", "12.1 hosts"])("%s does not say how long a list is", (text) => {
  expect(new Words([], "").count(text)).toBeNull();
});

test("1.204 in a language with a comma for decimals is not the length of a list, and gives no note", () => {
  const words = new Words([], "de");
  expect([words.count("1.204 Bestellungen"), words.unsure.size, words.count("12 Bestellungen")?.of]).toEqual([null, 0, "Bestellungen"]);
});

test.for<[string, number | null]>([
  ["12 hosts", 12],
  ["You have 12 new orders", 12],
  ["1–20 of 134 hosts", 134],
  ["₹4,20,000 in sales", 420000],
  ["Sales of $1.2M so far", 1200000],
  ["up to 12% off", 12],
  ["12 of 134 hosts", null],
  ["Q3 orders: 12", null],
  ["Version v12", null],
  ["Today at 12:30", null],
  ["27 Dec 2026", null],
])("data-metric on the text %s gives %s", ([text, value]) => {
  const reading = new Words([], "").inside(text);
  expect(reading && middle(reading)).toBe(value);
});

test.for<[string, string, string, ReturnType<typeof counts>]>([
  ["Low disk space hosts", "/hosts?low_disk_space=32", "hosts", "same"],
  ["Queued Dags", "/dags?last_dag_run_state=queued", "Dag", "same"],
  ["Pending", "/orders?status=pending", "orders", "same"],
  ["Pending orders", "/orders?status=pending", "", "same"],
  ["Pending orders", "/orders/pending", "orders", "same"],
  ["Orders", "/orders", "orders", "same"],
  ["Total orders", "/orders", "results", "same"],
  ["Acme / Orders", "/clients/7/orders?name=acme", "orders", "same"],
  // The filter has another name, so it is not certain.
  ["Active Dags", "/dags?paused=false", "Dags", "maybe"],
  // The list of all customers is longer than the number of new ones.
  ["New customers", "/customers", "customers", null],
  ["New customers", "/customers?range=7d", "customers", null],
  ["Customers", "/orders?status=pending", "orders", null],
  ["Orders per customer", "/orders?status=paid", "orders", null],
  ["Pending orders", "/orders?status=pending", "teams", null],
  ["Pending orders", "/orders?status=pending", "failed orders", null],
  ["Total", "/orders?status=pending", "orders", null],
])("%s with a link to %s, which counts %s: %s", ([label, link, of, expected]) => {
  expect(counts(label, `http://x${link}`, "", of)).toBe(expected);
});

test("a filter that the page of the card has too does not make the list special", () => {
  const link = "http://x/orders?store=5";
  expect([counts("New orders", link, "", "orders"), counts("New orders", link, "", "orders", fromAddress("http://x/?store=5"))]).toEqual(["maybe", null]);
});

test("two addresses of the same page", () => {
  const same = (a: string, b: string): boolean => sameAddress(`http://x${a}`, `http://x${b}`);
  expect([same("/a?b=1&c=2", "/a/?c=2&b=1&page=1&sort=name"), same("/a?b=1", "/a"), same("/a?tab=new", "/a?tab=old"), same("/#/a?b=1", "/#/a?b=1&page=2"), same("/#/a", "/#/b"), same("/a#top", "/a")]).toEqual([true, false, false, true, false, true]);
  expect(sameAddress("http://x/a", "http://y/a")).toBe(false);
});
