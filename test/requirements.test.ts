import { Ajv } from "ajv";
import path from "node:path";
import { expect, test } from "vitest";
import type { Page } from "@playwright/test";
import type { PageConfig } from "../dist/config.js";
import { html } from "../dist/index.js";
import { card, cli, compare, listen, month, picker, readText, requests, serve, statuses, temporaryFolder } from "./fixture.js";

const config = (baseUrl: string, more: object = {}): Record<string, string> => ({ "same-number.config.json": JSON.stringify({ baseUrl, pages: ["/", "/reports"], ...more }) });

test("the example of the README", async () => {
  const table = (rows: [string, string][]): string => `<table><tr><th>Metric</th><th>Value</th></tr>${rows.map(([name, value]) => `<tr><td>${name}</td><td>${value}</td></tr>`).join("")}</table>`;
  const url = await serve({
    "/": `${picker("Last 30 days")}<main>${card("Total revenue", "₹4,20,000", "<p>+12.5%</p><p>from last month</p>")}${card("Orders", "1,204")}${card("Refunds", "₹18,250")}${card("Conversion rate", "3.2%")}</main>`,
    "/reports": `${picker("Last 30 days")}${table([["Total revenue", "₹4.3L"], ["Orders", "1,204"], ["Refunds", "₹18.3K"]])}`,
    "/customers": `${picker("Last 30 days")}<main>${card("Orders", "1,204")}${card("New customers", "86")}</main>`,
    "/marketing": `${picker("Last 7 days")}<dl><dt>Conversion rate</dt><dd>4.1%</dd><dt>Clicks</dt><dd>18,220</dd></dl>`,
  });
  const { code, stdout } = await cli([], temporaryFolder(config(url, { pages: ["/", "/reports", "/customers", "/marketing"] })));
  const readme = readText(path.join(import.meta.dirname, "../README.md")).replaceAll("\r", "");
  expect(stdout).toBe(/\$ npx same-number\n\n([^`]*)```/.exec(readme)![1]);
  expect(code).toBe(1);
});

test("F2: ₹4,20,000 agrees with ₹4.2L but not with ₹4.3L", async () => {
  expect(await statuses({ "/": month("Sales", "₹4,20,000"), "/b": month("Sales", "₹4.2L") })).toEqual(["Sales: agrees / ₹4,20,000, /b ₹4.2L"]);
  expect(await statuses({ "/": month("Sales", "₹4,20,000"), "/b": month("Sales", "₹4.3L") })).toEqual(["Sales: differs / ₹4,20,000, /b ₹4.3L"]);
});

test("F4: the last 7 days are never compared with the last 30 days", async () => {
  const seven = month("Orders", "300").replace("Last 30 days", "Last 7 days");
  expect(await statuses({ "/": month("Orders", "1,204"), "/b": seven })).toEqual(["Orders: skipped / 1,204, /b 300"]);
  expect(await statuses({ "/": card("Orders (last 30 days)", "1,204"), "/b": card("Orders", "300", "<p>Last 7 days</p>") })).toEqual(["Orders: skipped / 1,204, /b 300"]);
  expect(await statuses({ "/?range=30d": card("Orders", "1,204"), "/?range=7d": card("Orders", "300") }, { filters: {} })).toEqual(["Orders: skipped /?range=30d 1,204, /?range=7d 300"]);
});

test("F5: without a known range the result is a check, and does not fail", async () => {
  const url = await serve({ "/": card("Orders", "1,204"), "/reports": card("Orders", "1,190") });
  const { code, stdout } = await cli([], temporaryFolder(config(url)));
  expect(stdout).toContain("Orders            check\n");
  expect(stdout).toContain("The date range of / and /reports is not known, so they may be different ranges");
  expect(stdout).toContain('Tip: Name the date range of your app under "filters"');
  expect(code).toBe(0);
  // The config file can say that there are no filters. Then it is certain.
  expect((await cli([], temporaryFolder(config(url, { filters: {} })))).code).toBe(1);
});

test("F5: filters from the config file, and pages that always show one range", async () => {
  const pages = { "/": card("Orders", "1,204"), "/b": `<div data-testid="range">30 days, custom</div>${card("Orders", "1,190")}` };
  const filters = { dateRange: "[data-testid=range]" };
  expect(await statuses(pages, { filters })).toEqual(["Orders: check / 1,204, /b 1,190"]);
  const given = (range: string): PageConfig[] => [{ path: "/", shows: { dateRange: range } }, { path: "/b", shows: {} }];
  expect(await statuses(pages, { filters, pages: given("30 days, custom") })).toEqual(["Orders: differs / 1,204, /b 1,190"]);
  await expect(compare(pages, { filters: { dateRange: "[[" } })).rejects.toThrow('The selector of the filter "dateRange" does not work');
});

test("F6: a live counter gives no finding", async () => {
  let users = 300;
  const live = (): string => month("Active users", String((users += 7)));
  const { metrics } = await compare({ "/": live, "/b": live });
  expect(metrics.map(({ status }) => status)).toEqual(["changing"]);
  expect(metrics[0]!.reason).toMatch(/^the number on \/b? ?moved from \d+ to \d+ while the pages were read$/);
});

test("a number that counts up is read when it is done", async () => {
  const up = `${month("Orders", "0")}<script>let n = 0; const b = document.querySelector("strong"); const t = setInterval(() => { b.textContent = String(n += 50); if (n === 1200) clearInterval(t) }, 60)</script>`;
  expect(await statuses({ "/": up, "/b": month("Orders", "1,200") })).toEqual(["Orders: agrees / 1200, /b 1,200"]);
});

test("numbers that load late, and only when they are in view", async () => {
  const late = `${picker("Last 30 days")}<div style="height:5000px"></div><div id="x" class="skeleton" style="height:40px"></div>
    <script>new IntersectionObserver(([one]) => one.isIntersecting && setTimeout(() => { x.className = ""; x.innerHTML = ${JSON.stringify(card("Orders", "1,204"))} }, 1500)).observe(x)</script>`;
  expect(await statuses({ "/": late, "/b": month("Orders", "1,204") })).toEqual(["Orders: agrees / 1,204, /b 1,204"]);
});

/** A page that gets its number from a slow answer. */
const slow = (after: number) =>
  listen((request, response) => {
    if (request.url === "/data") return void setTimeout(() => response.end("1,204"), after);
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`${month("Orders", "—")}<script>fetch("/data").then((answer) => answer.text()).then((text) => { document.querySelector("strong").textContent = text })</script>`);
  });
const one = [{ path: "/", shows: {} }];

test("a page is read when its data is there, also when that takes long", async () => {
  const report = await compare({}, { baseUrl: await slow(12_000), pages: one });
  expect(report.pages[0]!.numbers.map(({ text }) => text)).toEqual(["1,204"]);
  expect(report.notes).toEqual([]);
});

test("a page that still waits for data in the end says so", async () => {
  const report = await compare({}, { baseUrl: await slow(60_000), pages: one, timeout: 1 });
  expect(report.notes).toEqual(['/ still waited for data after 10 seconds, so numbers can be missing. A longer "timeout" in the config file helps.']);
});

test("a stream that stays open does not hold up the page", async () => {
  const url = await listen((request, response) => {
    if (request.url === "/stream") return void response.write("data");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`${month("Orders", "12")}<script>fetch("/stream")</script>`);
  });
  const report = await compare({}, { baseUrl: url, pages: one });
  expect([report.pages[0]!.numbers.length, report.notes]).toEqual([1, []]);
});

test("F7: the user can say that two labels mean the same", async () => {
  expect(await statuses({ "/": month("Revenue", "₹400"), "/b": month("Total revenue", "₹500") }, { same: [["Total revenue", "Revenue"]] })).toEqual(["Total revenue: differs / ₹400, /b ₹500"]);
});

test("F8: --list shows every label and number of every page", async () => {
  const url = await serve({ "/": `${month("Orders", "1,204")}<div style="margin-top:400px"><b>77</b></div>`, "/reports": card("Refunds", "—") });
  const { code, stdout } = await cli(["--list"], temporaryFolder(config(url)));
  expect(stdout).toBe(`/
  Orders  1,204  nearby  range: Last 30 days
  Without a clear label: 77

/reports
  Refunds  —  nearby

The third column says how the label was found.
`);
  expect(code).toBe(0);
});

test("F9: the report has a picture of both places, and is one file", async () => {
  const url = await serve({ "/": month("Orders", "1,204"), "/reports": month("Orders <img src=x onerror=alert(1)>", "1,190").replaceAll("<img", "&lt;img") });
  const dir = temporaryFolder(config(url, { same: [["Orders", "Orders <img src=x onerror=alert(1)>"]] }));
  expect((await cli(["--html", "report.html"], dir)).code).toBe(1);
  const report = readText(path.join(dir, "report.html"));
  expect(report.match(/<img alt="[^"]*" src="data:image\/png;base64,iVBOR/g)).toHaveLength(2);
  expect(report).toContain("Does not agree");
  expect(report).not.toContain("<img src=x");
  expect(report).not.toMatch(/<script|src="http/);
});

test("F9: a wide table gives a picture of the label and one of the number", async () => {
  const table = (value: string): string => `${picker("Last 30 days")}<table style="width:1300px"><tr><th>Metric</th><th>Value</th></tr><tr><td>Orders</td><td>${value}</td></tr></table>`;
  const report = await compare({ "/": table("12"), "/b": table("13") }, { pictures: true });
  expect(report.metrics[0]!.places.map(({ pictures }) => pictures!.length)).toEqual([2, 2]);
  expect(html(report)).toContain("1 metric does not agree");
});

test("F10: the German sample format", async () => {
  // @ts-expect-error The example is plain JavaScript.
  const german = (await import("../examples/german-plugin.mjs")).default;
  const pages = { "/": month("Umsatz", "1.234,56 €"), "/b": month("Umsatz", "1.234 €"), "/c": month("Umsatz", "1,3 Mio. €") };
  expect(await statuses(pages, { formats: [german] }, "de")).toEqual(["Umsatz: differs / 1.234,56 €, /b 1.234 €, /c 1,3 Mio. €"]);
  const without = await compare(pages, {}, "de");
  expect(without.metrics).toEqual([]);
  expect(without.notes.join("\n")).toContain('/b is in a language that writes 1.234,5, so 1.234 € can be read in two ways');
});

test("F10: a reader for numbers that are not text", async () => {
  const reader = { name: "canvas", read: (page: Page) => page.evaluate(() => [...document.querySelectorAll("canvas")].map((one) => ({ label: one.title, text: one.dataset.value!, filters: { range: "Last 30 days" } }))) };
  expect(await statuses({ "/": month("Orders", "12"), "/b": '<canvas title="Orders" data-value="13"></canvas>' }, { readers: [reader] })).toEqual(["Orders: differs / 12, /b 13"]);
});

test("a page about one client is not compared with the home page", async () => {
  expect(await statuses({ "/": month("Orders", "1,204"), "/clients/7": month("Orders", "97") })).toEqual(["Orders: skipped / 1,204, /clients/7 97"]);
});

test("pages that cannot be read give exit code 2, and the rest is still compared", async () => {
  const url = await serve({ "/": month("Orders", "12"), "/b": month("Orders", "13"), "/in": '<form><input type="password"></form>', "/again": "<script>location.replace('/b')</script>" });
  const { code, stdout } = await cli([], temporaryFolder(config(url, { pages: ["/", "/b", "/in", "/again", "/gone"] })));
  expect(stdout).toContain("Orders            does not agree");
  expect(stdout).toContain("Not read: /in, this page asks for a login. See --login");
  expect(stdout).toContain("Not read: /again, leads to the same address as /b");
  expect(stdout).toContain("Not read: /gone, the server answered 404");
  expect(code).toBe(2);
});

test("a saved login is used", async () => {
  const url = await listen((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(request.headers.cookie === "session=abc" ? month("Orders", request.url === "/" ? "12" : "13") : '<input type="password">');
  });
  const login = JSON.stringify({ cookies: [{ name: "session", value: "abc", domain: "127.0.0.1", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" }], origins: [] });
  const dir = temporaryFolder({ ...config(url, { login: "login.json" }), "login.json": login });
  expect((await cli([], dir)).code).toBe(1);
  const missing = await cli(["--login", "no.json"], dir);
  expect([missing.code, missing.stderr]).toEqual([2, expect.stringContaining("no.json does not exist. Make it with: npx playwright open --save-storage=no.json")]);
});

test("addresses on the command line, without a config file", async () => {
  const url = await serve({ "/": month("Orders", "12"), "/b": month("Orders", "13") });
  const { code, stdout } = await cli([`${url}/`, `${url}/b`], temporaryFolder());
  expect(stdout).toContain("  /   12  range: Last 30 days\n  /b  13  range: Last 30 days\n");
  expect(code).toBe(1);
});

test("mistakes of the user are explained", async () => {
  const empty = temporaryFolder();
  const problem = async (...args: string[]): Promise<string> => {
    const { code, stderr, stdout } = await cli(args, empty);
    expect(code).toBe(2);
    return stderr + stdout;
  };
  const [none, path, option, format, plugin, down] = await Promise.all([problem(), problem("/reports"), problem("--nope"), problem("-f", "xml"), problem("-p", "no.mjs", "http://localhost:1/"), problem("http://127.0.0.1:9/")]);
  expect(none).toContain("No pages given");
  expect(path).toContain('"/reports" needs "baseUrl" in the config file');
  expect(option).toContain("Unknown option '--nope'");
  expect(format).toContain("Unknown format: xml");
  expect(plugin).toContain("Could not load the plugin no.mjs");
  expect(down).toContain("Not read: /, ");
  expect(down).toContain("No page could be read.");
});

test("the JSON output follows its schema", async () => {
  const url = await serve({ "/": `${month("Orders", "99+")}${card("Sales", "—")}`, "/reports": month("Orders", "12") });
  const { stdout } = await cli(["-f", "json"], temporaryFolder(config(url)));
  const validate = new Ajv({ strict: true, allowUnionTypes: true }).compile(JSON.parse(readText(path.join(import.meta.dirname, "../schema/report.schema.json"))));
  expect(validate(JSON.parse(stdout)), JSON.stringify(validate.errors)).toBe(true);
  expect(JSON.parse(stdout).metrics[0]).toMatchObject({ label: "Orders", status: "differs", places: [{ low: 99, high: null }, { low: 11.5 }] });
});

test("nothing is ever sent to the app", () => {
  expect(new Set(requests)).toEqual(new Set(["GET"]));
});
