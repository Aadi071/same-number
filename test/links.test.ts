import { expect, test } from "vitest";
import type { Options } from "../dist/run.js";
import { html } from "../dist/index.js";
import { card, cli, compare, picker, read, serve, statuses, temporaryFolder, type Pages } from "./fixture.js";

const sure: Partial<Options> = { filters: {} };
const linked = (label: string, value: string, to: string): string => `<a href="${to}" style="display:block">${card(label, value)}</a>`;
const rows = `<table><thead><tr><th>Name</th><th>State</th></tr></thead><tbody><tr><td>mac-1</td><td>on</td></tr><tr><td>mac-2</td><td>on</td></tr></tbody></table>`;
/** A dashboard with one card, and the list behind it. */
const both = (label: string, value: string, to: string, list: string): Pages => ({ "/": linked(label, value, to), [to]: list });

test("a card and the list behind it, as in Fleet: one counted <= 32 and the other < 32", async () => {
  const url = await serve(both("Low disk space hosts", "14", "/hosts?low_disk_space=32", `<h1>Hosts</h1><div><span>12 hosts</span><button>Export</button></div>${rows}`));
  const dir = temporaryFolder({ "same-number.config.json": JSON.stringify({ baseUrl: url, pages: ["/", "/hosts?low_disk_space=32"], filters: {} }) });
  const { code, stdout } = await cli([], dir);
  expect(stdout).toBe(`Low disk space hosts  does not agree
  /                         14
  /hosts?low_disk_space=32  12 hosts
  The difference is 2 (14.3%). The number on / links to the other page

1 metric does not agree. Read 2 numbers on 2 pages.
`);
  expect(code).toBe(1);
  expect((await cli(["--list"], dir)).stdout).toBe(`/
  Low disk space hosts  14  nearby    links to /hosts?low_disk_space=32

/hosts?low_disk_space=32
  No numbers with a label
  Length of a list: 12 hosts

The third column says how the label was found.
`);
});

test.for<[string, Pages, string[]]>([
  ["the same number", both("Queued Dags", "12", "/dags?state=queued", `<h1>Dags</h1><p>12 Dags</p>${rows}`), ["Queued Dags: agrees / 12, /dags?state=queued 12 Dags"]],
  ["an empty list, as in Airflow", both("Queued Dags", "1", "/dags?state=queued", `<h1>Dags</h1><h2>0 Dags</h2><p>No Dag found</p>`), ["Queued Dags: differs / 1, /dags?state=queued 0 Dags"]],
  ["an empty list that only says so in words", both("Queued Dags", "1", "/dags?state=queued", `<h1>Dags</h1><p>No Dag found</p>`), ["Queued Dags: differs / 1, /dags?state=queued No Dag found"]],
  ["an empty table with one wide cell", both("Queued Dags", "1", "/dags?state=queued", `<h1>Dags</h1><table><thead><tr><th>Name</th><th>State</th></tr></thead><tbody><tr><td colspan="2">No results.</td></tr></tbody></table>`), ["Queued Dags: check / 1, /dags?state=queued No results."]],
  ["pages of a list in a menu", both("Pending orders", "130", "/orders?status=pending", `<h1>Orders</h1>${rows}<nav aria-label="Pagination"><p>Showing <span>1</span> to <span>20</span> of <span>134</span> results</p><a href="?page=2">2</a></nav>`), ["Pending orders: differs / 130, /orders?status=pending Showing 1 to 20 of 134 results"]],
  ["a number and its word in two boxes, next to other texts", both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1><div style="display:flex"><div style="display:flex"><b>4</b><span>orders</span></div><span>Synced today</span></div>${rows}`), ["Pending orders: differs / 5, /orders?status=pending 4 orders"]],
  ["two boxes that say one thing", both("Pending orders", "4", "/orders?status=pending", `<h1>Orders</h1><div style="display:flex"><span>4 of</span><span>134 orders</span></div>`), ["Pending orders: agrees / 4, /orders?status=pending 4 of 134 orders"]],
  ["the foot of a table", both("Pending orders", "130", "/orders?status=pending", `<h1>Orders</h1>${rows.replace("</table>", "<tfoot><tr><td colspan=2><p>1–20 of 134</p></td></tr></tfoot></table>")}`), ["Pending orders: differs / 130, /orders?status=pending 1–20 of 134"]],
  ["a short number", both("Pending orders", "1.2K", "/orders?status=pending", `<h1>Orders</h1><p>1,204 orders</p>`), ["Pending orders: agrees / 1.2K, /orders?status=pending 1,204 orders"]],
  ["a label that is too general without its link", both("Pending", "5", "/orders?status=pending", `<h1>Orders</h1><p>4 orders</p>`), ["Pending: differs / 5, /orders?status=pending 4 orders"]],
  ["a card with one link in it", { "/": `<main><div>${card("Pending orders", "5")}<a href="/orders?status=pending">View all</a></div><div>${card("Refunds", "3")}</div></main>`, "/orders?status=pending": `<p>4 orders</p>` }, ["Pending orders: differs / 5, /orders?status=pending 4 orders"]],
  ["one text that can mean two numbers", both("Pending orders", "5", "/orders?status=pending", `<p>4 of 134 orders</p>`), ["Pending orders: check / 5, /orders?status=pending 4 of 134 orders"]],
  ["one text with two numbers, and one fits", both("Pending orders", "4", "/orders?status=pending", `<p>4 of 134 orders</p>`), ["Pending orders: agrees / 4, /orders?status=pending 4 of 134 orders"]],
  ["several counts", both("Pending orders", "5", "/orders?status=pending", `<p>4 orders</p><div>134 orders</div>`), ["Pending orders: skipped / 5, /orders?status=pending 4 orders"]],
  ["a filter with another name", both("Active Dags", "5", "/dags?paused=false", `<p>4 Dags</p>`), ["Active Dags: check / 5, /dags?paused=false 4 Dags"]],
])("a card and its list: %s", async ([, pages, expected]) => {
  expect(await statuses(pages, sure)).toEqual(expected);
});

test.for<[string, Pages]>([
  ["new customers, and the list of all", both("New customers", "12", "/customers", `<h1>Customers</h1><p>340 customers</p>`)],
  ["money", both("Orders", "₹4,200", "/orders", `<h1>Orders</h1><p>1,204 orders</p>`)],
  ["an average", both("Average orders", "12", "/orders?status=paid", `<h1>Orders</h1><p>1,204 orders</p>`)],
  ["another thing on the page", both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1><p>3 teams</p><p>12 minutes ago</p>`)],
  ["a cell of the table", both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1><table><tbody><tr><td>Acme</td><td>7 orders</td></tr></tbody></table>`)],
  ["rows that are selected, and the number of the page", both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1>${rows}<p>0 of 10 row(s) selected.</p><p>Page 1 of 12</p>`)],
  ["an empty box next to a full list", both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1>${rows}<aside>No results</aside>`)],
  ["a tab", both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1><div><button role="tab">Orders (134)</button></div>${rows}`)],
  ["two links in one card", { "/": `<main><div>${card("Pending orders", "5")}<a href="/orders?status=pending">All</a> <a href="/help">Help</a></div></main>`, "/orders?status=pending": `<p>4 orders</p>` }],
  ["the same list with another filter", { "/": linked("Pending orders", "5", "/orders?status=pending"), "/orders?status=failed": `<p>4 orders</p>` }],
])("not compared: %s", async ([, pages]) => {
  expect(await statuses(pages, sure)).toEqual([]);
});

test("the list can be about another date range than the card", async () => {
  const pages = (list: string): Pages => ({ "/": `${picker("Last 30 days")}<main>${linked("Pending orders", "5", "/orders?status=pending")}</main>`, "/orders?status=pending": `${list}<main><p>4 orders</p></main>` });
  const reasons = async (list: string): Promise<string[]> => (await compare(pages(list))).metrics.map(({ status, reason }) => `${status}, ${reason}`);
  expect(await reasons("")).toEqual(["check, the date range of /orders?status=pending is not known, so it may be a different range"]);
  expect(await reasons(picker("Last 7 days"))).toEqual(["skipped, pages use different date ranges"]);
  expect(await reasons(picker("Last 30 days"))).toEqual(["differs, The difference is 1 (20%). The number on / links to the other page"]);
});

test("a card on the page of one client, with a link to the orders of that client", async () => {
  expect(await statuses({ "/clients/7": linked("Pending orders", "5", "/orders?client=7&status=pending"), "/orders?client=7&status=pending": `<p>4 orders</p>` }, sure)).toEqual(["Pending orders: differs /clients/7 5, /orders?client=7&status=pending 4 orders"]);
});

test("two cards with the same label and different links", async () => {
  const pages = { "/": `<main><section>${linked("Pending", "5", "/orders?status=pending")}</section><section>${linked("Pending", "9", "/refunds?status=pending")}</section></main>`, "/orders?status=pending": `<p>5 orders</p>`, "/refunds?status=pending": `<p>8 refunds</p>` };
  expect(await statuses(pages, sure)).toEqual(["Pending: differs / 9, /refunds?status=pending 8 refunds"]);
});

test("a link is never opened, and a tip names it", async () => {
  const url = await serve({ "/": linked("Pending orders", "5", "/orders?status=pending"), "/b": card("Refunds", "3") });
  const { code, stdout } = await cli([`${url}/`, `${url}/b`], temporaryFolder());
  expect(stdout).toContain("Tip: A number links to /orders?status=pending. Add that page, and its list is compared with the number.");
  expect(stdout).not.toContain("Not read");
  expect(code).toBe(0);
});

test("no tip for a link to one thing, a link without a filter, or a number that is not a count", async () => {
  const url = await serve({ "/": `<main>${linked("Block", "4,711", "/block/4711")}${linked("Orders", "5", "/orders")}${linked("Paid orders", "₹400", "/orders?status=paid")}${linked("Base", "12", "/projects?tab=all")}</main>`, "/b": card("Refunds", "3") });
  expect((await cli([`${url}/`, `${url}/b`], temporaryFolder())).stdout).not.toContain("Tip: A number links");
});

test("a list that grows while the pages are read is changing", async () => {
  let orders = 4;
  const { metrics } = await compare({ "/": linked("Pending orders", "9", "/orders?status=pending"), "/orders?status=pending": () => `<p>${orders++} orders</p>` }, sure);
  expect(metrics.map(({ status, reason }) => `${status}, ${reason}`)).toEqual(["changing, the number on /orders?status=pending moved from 4 orders to 5 orders while the pages were read"]);
});

test("the report with pictures shows the length of the list", async () => {
  const report = await compare(both("Pending orders", "5", "/orders?status=pending", `<h1>Orders</h1><p>4 orders</p>`), { ...sure, pictures: true });
  expect(report.metrics[0]!.places.map(({ pictures }) => pictures?.length)).toEqual([1, 1]);
  expect(html(report)).toContain("4 orders");
});

test("data-metric on a text with one number", async () => {
  expect(await read(`<div><span data-metric="Hosts">12 hosts</span></div><p data-metric="New orders">You have <b>7</b> new orders</p><p data-metric="All orders">1–20 of 134 orders</p>`)).toEqual(["Hosts = 12 hosts", "New orders = You have 7 new orders", "All orders = 1–20 of 134 orders"]);
  expect(await statuses({ "/": card("Hosts", "14"), "/b": `<p><span data-metric="Hosts">12 hosts</span></p>` }, sure)).toEqual(["Hosts: differs / 14, /b 12 hosts"]);
});

test("data-metric inside an element with the same text", async () => {
  expect(await read(`<div><p><b data-metric="Orders">12</b></p></div>`)).toEqual(["Orders = 12"]);
});

test("data-metric on a text with several numbers says why it was not read", async () => {
  const { notes } = await compare({ "/": `${card("Refunds", "3")}<p data-metric="Hosts">12 of 134 hosts</p>` });
  expect(notes).toEqual(['data-metric="Hosts" on / was not read, because its text is "12 of 134 hosts". Put it around one number.']);
});
