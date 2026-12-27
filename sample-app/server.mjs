// A small dashboard with mistakes on purpose. Start it with: npm run sample
import { createServer } from "node:http";

const STYLE = `
body { margin: 0; font: 15px/1.5 system-ui, sans-serif; background: #f7f7f8; color: #18181b }
nav { display: flex; gap: 16px; padding: 12px 24px; background: #fff; border-bottom: 1px solid #e4e4e7 }
main { max-width: 960px; margin: 0 auto; padding: 24px }
.top { display: flex; justify-content: space-between; align-items: center }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px }
a.card { color: inherit; text-decoration: none }
.card { background: #fff; border: 1px solid #e4e4e7; border-radius: 8px; padding: 16px }
.card p { margin: 0; color: #71717a } .big { font-size: 26px; font-weight: 600 } .up { color: #15803d; font-size: 13px }
.toggle button { border: 1px solid #d4d4d8; background: #fff; padding: 4px 10px } .toggle [aria-pressed=true] { background: #18181b; color: #fff }
table { width: 100%; border-collapse: collapse; background: #fff } th, td { text-align: left; padding: 8px 12px; border: 1px solid #e4e4e7 }
dl { display: grid; grid-template-columns: 1fr auto; background: #fff; padding: 16px; gap: 8px } dd { margin: 0; font-weight: 600 }`;

const page = (title, picker, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>${STYLE}</style>
<nav><a href="/">Home</a><a href="/reports">Reports</a><a href="/customers">Customers</a><a href="/marketing">Marketing</a><a href="/clients/7">Client 7</a></nav>
<main><div class="top"><h1>${title}</h1>${picker}</div>${body}</main></html>`;

const select = (chosen) => `<select aria-label="Date range">${["Last 7 days", "Last 30 days", "This year"].map((one) => `<option${one === chosen ? " selected" : ""}>${one}</option>`).join("")}</select>`;
const toggle = (chosen) => `<div class="toggle">${["7D", "30D", "90D"].map((one) => `<button aria-pressed="${one === chosen}">${one}</button>`).join("")}</div>`;
const card = (label, value, change = "") => `<div class="card"><p>${label}</p><div class="big">${value}</div>${change && `<span class="up">${change}</span> <small>from last month</small>`}</div>`;
/** A card that leads to its list. */
const cardLink = (label, value, to) => `<a class="card" href="${to}"><p>${label}</p><div class="big">${value}</div></a>`;
/** Some teams put the label below the number. */
const cardBelow = (label, value) => `<div class="card"><div class="big">${value}</div><p>${label}</p></div>`;

const PAGES = {
  "/": page("Home", select("Last 30 days"), `<div class="cards">${card("Total revenue", "₹4,20,000", "+12.5%")}${card("Orders", '<span id="orders">0</span>')}${card("Conversion rate", "3.2%", "-0.4%")}${card("Active users", '<span id="live">311</span>')}${card("Refunds", "₹18,250")}${card("Average order", "₹349")}${cardLink("Low stock products", "14", "/products?stock=low")}</div>
<script>
// The number counts up, as in many dashboards.
let n = 0; const timer = setInterval(() => { n = Math.min(1204, n + 86); orders.textContent = n.toLocaleString("en-US"); if (n === 1204) clearInterval(timer) }, 60);
fetch("/live").then((answer) => answer.text()).then((text) => { live.textContent = text });
</script>`),
  "/reports": page("Reports", select("Last 30 days"), `<table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody>
<tr><td>Total revenue</td><td>₹4.3L</td></tr><tr><td>Orders</td><td>1,204</td></tr><tr><td>Refunds</td><td>₹18.3K</td></tr><tr><td>Active users</td><td><span id="live">311</span></td></tr><tr><td>Average order</td><td>—</td></tr></tbody></table>
<script>fetch("/live").then((answer) => answer.text()).then((text) => { live.textContent = text })</script>`),
  "/customers": page("Customers", toggle("30D"), `<div class="cards">${cardBelow("Orders", "1,204")}${cardBelow("New customers", "86")}${cardBelow("Returning customers", "412")}</div>`),
  "/marketing": page("Marketing", toggle("7D"), `<dl><dt>Conversion rate</dt><dd>4.1%</dd><dt>Clicks</dt><dd>18,220</dd><dt>New customers</dt><dd>21</dd></dl>`),
  // The card counts "10 or less", and this list has "less than 10".
  "/products?stock=low": page("Products", select("Last 30 days"), `<p>12 products</p><table><thead><tr><th>Product</th><th>In stock</th></tr></thead><tbody>${["Lamp", "Chair", "Desk"].map((one, i) => `<tr><td>${one}</td><td>${i + 4}</td></tr>`).join("")}</tbody></table>`),
  "/clients/7": page("Client 7", select("Last 30 days"), `<div class="cards">${card("Total revenue", "₹38,400")}${card("Orders", "97")}</div>`),
};

let users = 311;
const server = createServer((request, response) => {
  if (request.url === "/live") return void response.end(String((users += 3)));
  const found = PAGES[request.url] ?? PAGES[new URL(request.url, "http://localhost").pathname];
  response.writeHead(found ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(found ?? "Not found");
});
server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () => console.log(`http://localhost:${server.address().port}`));
