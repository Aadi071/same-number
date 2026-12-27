import { expect, test } from "vitest";
import { card, picker, read } from "./fixture.js";

const grid = (inner: string): string => `<div style="display:grid;grid-template-columns:repeat(3,200px);gap:16px">${inner}</div>`;

test.for<[string, string, string[]]>([
  ["a card", card("Orders", "1,204"), ["Orders = 1,204"]],
  ["cards with the label below", grid(`<div><h3>1,204</h3><p>Orders</p></div><div><h3>₹4,20,000</h3><p>Total revenue</p></div>`), ["Orders = 1,204", "Total revenue = ₹4,20,000"]],
  ["a number in parts", `<div><p>Total revenue</p><div><span>₹</span><span>4.3</span><small>L</small></div></div>`, ["Total revenue = ₹4.3L"]],
  ["a card with a change", card("Orders", "1,204", "<span>+12.5%</span> <span>from last month</span>"), ["Orders = 1,204"]],
  ["a card with a fall", card("Orders", "1,204", "<p>-3%</p><p>vs last month</p>"), ["Orders = 1,204"]],
  ["a card with a change that has no sign", card("Orders", "1,204", "<p>12.5%</p><p>vs last month</p>"), ["Orders = 1,204"]],
  ["a value that is negative", card("Growth", "-3%"), ["Growth = -3%"]],
  ["a card with a button before the number", `<div><p>Orders</p><button>Details</button><strong>1,204</strong></div>`, ["Orders = 1,204"]],
  ["a card that is a link", `<a href="/x" style="display:block"><p>Orders</p><b>1,204</b></a>`, ["Orders = 1,204"]],
  ["a card that is a large button", `<button style="height:90px"><p>Orders</p><b>1,204</b></button>`, ["Orders = 1,204"]],
  ["a definition list", `<dl><dt>Orders</dt><dd>1,204</dd><div><dt>Refunds</dt><dd><b>12</b> <small>+3%</small></dd></div></dl>`, ["Orders = 1,204", "Refunds = 12"]],
  ["two numbers in one card", `<div><p>Orders</p><b>1,204</b><p>Refunds</p><b>12</b></div>`, ["Orders = 1,204", "Refunds = 12"]],
  ["numbers in a row with labels below", `<h2>Overview</h2>${grid(`<b>1,204</b><b>12</b><b>86</b><span>Orders</span><span>Refunds</span><span>Customers</span>`)}`, ["Orders = 1,204", "Refunds = 12", "Customers = 86"]],
  ["labels and numbers on one line", `<ul style="width:600px"><li style="display:flex;justify-content:space-between"><span>Orders</span><span>1,204</span></li><li style="display:flex;justify-content:space-between"><span>Refunds</span><span>12</span></li></ul>`, ["Orders = 1,204", "Refunds = 12"]],
  ["one line where the next label is closer", `<div>Dominance: <a>BTC</a><b style="margin-left:14px">55.6%</b> <a>ETH</a><b style="margin-left:14px">10.1%</b></div>`, ["BTC = 55.6%", "ETH = 10.1%"]],
  ["a second number without its own label", `<div><p>Orders</p><b>1,204</b><p style="margin-top:30px">1,500</p></div>`, ["Orders = 1,204"]],
  ["one text with a colon", `<p>Orders: 1,204</p><p>Refunds: <b>12</b></p>`, ["Orders = 1,204", "Refunds = 12"]],
  ["data-metric", `<div data-metric="Net sales"><p>Something else</p><b>₹400</b><i>+3%</i></div><b data-metric="Orders">12</b>`, ["Net sales = ₹400", "Orders = 12"]],
  ["aria-labelledby and aria-label", `<div aria-labelledby="a"><b>12</b></div><p style="margin-top:300px" id="a">Orders</p><section aria-label="Refunds"><b>3</b></section>`, ["Orders = 12", "Refunds = 3"]],
  ["a value that cannot be read, next to its change", card("Peak hour", "12:30", "<p>15%</p>") + card("Visit duration", "3m 52s", "<p>15%</p>"), ["Visit duration = 3m 52s"]],
  ["a missing value", card("Orders", "—") + card("Refunds", "N/A"), ["Orders = —", "Refunds = N/A"]],
  ["a table of metrics", `<table><tr><th>Metric</th><th>Value</th></tr><tr><td>Orders</td><td>1,204</td></tr><tr><td>Refunds</td><td>12</td></tr></table>`, ["Orders = 1,204", "Refunds = 12"]],
  ["a table with rows and columns", `<table><thead><tr><th>Client</th><th>ID</th><th>Orders</th><th>Sales</th></tr></thead><tbody><tr><td>Acme</td><td>17</td><td>4</td><td>₹900</td></tr><tr><td>Bolt</td><td>18</td><td>6</td><td>₹100</td></tr></tbody><tfoot><tr><td>Total</td><td></td><td>10</td><td>₹1,000</td></tr></tfoot></table>`, ["Acme / Orders = 4", "Acme / Sales = ₹900", "Bolt / Orders = 6", "Bolt / Sales = ₹100", "Total Orders = 10", "Total Sales = ₹1,000"]],
  ["a table without a heading", `<table><tr><th>Orders</th><td>1,204</td></tr><tr><th>Refunds</th><td>12</td></tr></table>`, ["Orders = 1,204", "Refunds = 12"]],
  ["a table with groups of columns", `<table><thead><tr><th></th><th colspan="2">This month</th><th>Last month</th></tr><tr><th>Client</th><th>Orders</th><th>Sales</th><th>Orders</th></tr><tr><th colspan="4"></th></tr></thead><tbody><tr><td>Acme</td><td>4</td><td>₹900</td><td>7</td></tr></tbody></table>`, ["Acme / Orders = 4 (This month)", "Acme / Sales = ₹900 (This month)", "Acme / Orders = 7 (Last month)"]],
  ["periods as columns", `<table><tr><th></th><th>Today</th><th>Last 7 days</th></tr><tr><td>Orders</td><td>4</td><td>30</td></tr></table>`, ["Orders = 4 (Today)", "Orders = 30 (Last 7 days)"]],
  ["a heading in its own table", `<div><div><table><thead><tr><th>Client</th><th>Orders</th></tr></thead></table></div><div><table><tbody><tr><td>Acme</td><td>4</td></tr><tr><td>Bolt</td><td>6</td></tr></tbody></table></div></div>`, ["Acme / Orders = 4", "Bolt / Orders = 6"]],
  ["a grid made of divs", `<div role="grid"><div role="row"><span role="columnheader">Client</span><span role="columnheader">Orders</span></div><div role="row"><span role="gridcell">Acme</span><span role="gridcell">4</span></div></div>`, ["Acme / Orders = 4"]],
  ["periods as rows", `<table><tr><th>Period</th><th>Orders</th></tr><tr><td>Today</td><td>4</td></tr><tr><td>Last 7 days</td><td>30</td></tr></table>`, ["Orders = 4 (Today)", "Orders = 30 (Last 7 days)"]],
])("F1: %s", async ([, body, expected]) => {
  expect(await read(body)).toEqual(expected);
});

test.for<[string, string]>([
  ["a menu", `<nav><a href="/a">Inbox <b>12</b></a></nav>`],
  ["a hidden number", `<div style="display:none">${card("Orders", "12")}</div><div style="opacity:0">${card("Orders", "13")}</div>`],
  ["a text for screen readers", `<div><p>Orders</p><span style="position:absolute;width:1px;height:1px;overflow:hidden">1204</span></div>`],
  ["a number in a sentence", `<p>You have <b>12</b> new orders</p>`],
  ["a number in a chart", `<svg width="100" height="40"><text y="20">1204</text></svg>`],
  ["a date, a time and a version", card("Last sync", "27 Dec 2026") + card("At", "12:30") + card("Version", "1.2.3")],
  ["the title of the page as a label", `<h1>Dashboard</h1><div><b>12</b></div>`],
  ["pages of a list", `<div><button>1</button><button>2</button></div>`],
])("%s is not a metric", async ([, body]) => {
  expect(await read(body)).toEqual([]);
});

const toggle = (attribute: string, style = ""): string => `<div><button>7D</button><button ${attribute} style="${style}">30D</button><button>90D</button></div>`;
test.for<[string, string, string]>([
  ["a select", picker("Last 7 days"), "Last 7 days"],
  ["a button that opens a calendar", `<button>Last 7 days</button>`, "Last 7 days"],
  ["two date fields", `<input type="date" value="2026-12-01"><input type="date" value="2026-12-27">`, "2026-12-01 – 2026-12-27"],
  ["a text field", `<input value="Dec 1 – Dec 27, 2026">`, "Dec 1 – Dec 27, 2026"],
  ["a group with aria-pressed", toggle('aria-pressed="true"'), "30D"],
  ["a group with a class", toggle('class="btn active"'), "30D"],
  ["a group where one looks different", toggle("", "background:#000;color:#fff"), "30D"],
  ["links", `<a href="?d=7">7 days</a> <a href="?d=30" class="is-active">30 days</a>`, "30 days"],
  ["radio buttons", `<label><input type="radio" name="r">7 days</label><label><input type="radio" name="r" checked>30 days</label>`, "30 days"],
  ["a line of text", `<p>Last 7 days</p>`, "Last 7 days"],
])("the date range from %s", async ([, control, range]) => {
  expect(await read(`<header>${control}</header><main>${card("Orders", "12")}${card("Refunds", "3")}</main>`)).toEqual([`Orders = 12 (${range})`, `Refunds = 3 (${range})`]);
});

test("a group where no button is on is not a known range", async () => {
  expect(await read(`${toggle("")}${card("Orders", "12")}`)).toEqual(["Orders = 12"]);
});

test("every card can have its own range", async () => {
  const body = `${picker("Last 30 days")}<main>${card("Orders", "12")}${card("Refunds", "3", "<small>in the last 7 days</small>")}<div>${picker("This year")}${card("Sales", "₹900")}</div></main>`;
  expect(await read(body)).toEqual(["Orders = 12 (Last 30 days)", "Refunds = 3 (in the last 7 days)", "Sales = ₹900 (This year)"]);
});

test("one label with several periods, and sections with headings", async () => {
  expect(await read(`<div><h3>Orders</h3><p>Today</p><b>4</b><p>Yesterday</p><b>9</b></div>`)).toEqual(["Orders = 4 (Today)", "Orders = 9 (Yesterday)"]);
  expect(await read(`<h2>Today</h2><div>${card("Orders", "4")}</div><h2>This month</h2><div>${card("Orders", "90")}</div>`)).toEqual(["Orders = 4 (Today)", "Orders = 90 (This month)"]);
});

test("numbers inside web components are read", async () => {
  const body = `<my-card></my-card><script>customElements.define("my-card", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = "<p>Orders</p><b>1,204</b>" } })</script>`;
  expect(await read(body)).toEqual(["Orders = 1,204"]);
});
