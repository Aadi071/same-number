# same-number

Find metrics that show different values on different pages of your dashboard.

"Total revenue" says ₹4,20,000 on the home page and ₹4.3L in the report. One of them is wrong, or they mean different things. Either way, people stop trusting the numbers. `same-number` opens your pages, reads every number with its label and date range, and tells you which ones cannot both be true.

```
$ npx same-number

Total revenue     does not agree
  /         ₹4,20,000  range: Last 30 days
  /reports  ₹4.3L      range: Last 30 days
  Rounding cannot explain this: ₹4.3L means ₹4,25,000 to ₹4,35,000

Orders            agrees on 3 pages (1,204)
Refunds           agrees on 2 pages (₹18,250 and ₹18.3K)
Conversion rate   not compared: pages use different date ranges

1 metric does not agree. Read 11 numbers on 4 pages. 2 agree, 1 not compared.
```

It only opens the pages that you name, and reads them. It never clicks or types, never follows a link, and sends nothing anywhere. It does not say which value is right.

## Use it

You need Node 22.12 or newer, and your app must be running.

```sh
npx same-number http://localhost:3000/ http://localhost:3000/reports
```

It uses the browser of your own [Playwright](https://playwright.dev), or else your installed Chrome or Edge. For more than a quick look, make a `same-number.config.json`:

```json
{
  "baseUrl": "http://localhost:3000",
  "pages": ["/", "/reports", "/customers"],
  "filters": { "dateRange": "[data-testid=range]" }
}
```

| Option | Meaning |
|---|---|
| `-c, --config` | The config file. Default: `same-number.config.json` |
| `--list` | Show every label and number that was read, and compare nothing. **Start with this** |
| `--html <file>` | Also write a report with a picture of every finding, for people who do not use a terminal |
| `--login <file>` | A saved login. See below |
| `-p, --plugin` | Read one more number format or kind of page. See [Writing a plugin](docs/plugins.md) |
| `-f, --format` | `text`, `json`, or `github` (job summary and pull request comment) |
| `--verbose` | Show everything that agrees or was not compared |

The exit code is 0 when no metric disagrees, 1 when at least one does, and 2 when a page could not be read. "Check" does not change it. JSON output follows [`schema/report.schema.json`](schema/report.schema.json).

### Pages behind a login

Log in once by hand, and save it:

```sh
npx playwright open --save-storage=login.json http://localhost:3000
npx same-number --login login.json
```

That file is a key to your app, so do not commit it. A login that the app keeps in session storage is not saved by Playwright.

## What the results mean

| Same label, and | Result |
|---|---|
| the same filters, and the numbers can be equal before rounding | Agrees |
| the same filters, and they cannot be equal | **Does not agree** |
| filters that are not known, and they cannot be equal | **Check** |
| other filters, or other units | Not compared |
| a number that moves while the pages are read | Changing, so not a finding |

**Rounding is never a difference.** `₹4.2L` stands for ₹4,15,000 to ₹4,25,000 and `12%` for 11.5% to 12.5%, so ₹4,20,000 agrees with ₹4.2L but not with ₹4.3L. Lakh and crore, K, M and B, currencies, durations and `(1,234)` are understood. If the numbers fit only when a page cuts digits off (1,259 shown as `1.2K`), the result is "Check".

**The date range** comes from the page: a select, date fields, a calendar button, a group such as `7D 30D 90D`, the address (`?range=30d`), or a text inside the card ("in the last 7 days"). When a page does not say its range, the result is never more than "Check".

**A page about one thing** is not compared with the others: `/clients/7` shows the orders of client 7, and `/` those of all clients.

## A card and the list behind it

A card says "Low disk space hosts: 14", and the list behind it says "12 hosts". This happens when two queries mean almost the same. Give both pages, the list with its full address:

```sh
npx same-number http://localhost:3000/ "http://localhost:3000/hosts?low_disk_space=32"
```

```
Low disk space hosts  does not agree
  /                         14
  /hosts?low_disk_space=32  12 hosts
  The difference is 2 (14.3%). The number on / links to the other page
```

When a card links to a page that you gave, its number is compared with the length of the list there: "12 hosts", "1–20 of 134" or "No hosts found". A tip names links that you did not give.

Many cards link to a longer list, such as "New customers" to all customers. So they are only compared when each word of the label is in the address or in the list: "Pending orders" and `/orders?status=pending`. When the link has a filter with another name, the result is "Check".

## Make uncertain results certain

```json
{
  "baseUrl": "http://localhost:3000",
  "pages": ["/reports", { "path": "/", "shows": { "dateRange": "Last 30 days" } }],
  "filters": { "dateRange": "#range", "store": "?store" },
  "same": [["Total revenue", "Revenue"]],
  "different": [{ "label": "Users", "reason": "Staff on one page, customers on the other" }]
}
```

- `filters`: where each filter is on the page, as a selector, or as `?name` for a part of the address. `{}` says that your app has none.
- `shows`: what a page always shows without saying so.
- `same`: labels that mean the same.
- `different`: labels that are the same and mean different things. Without a reason, the check stops with an error.
- `login`: the file with the saved login. `timeout`: seconds to wait for a page, 30 by default.

## How it finds the label of a number

1. `data-metric="Total revenue"` on the number, around it, or on a text with one number, such as "12 hosts". Use it where the rest does not work.
2. `<dt>`, `<label>` or `aria-labelledby`
3. The row and column of a table: `Acme / Revenue`
4. The text in the same card, above or below, or else the closest text

A label such as "Total" is too general and is not compared, unless you name it in `same`. When a page shows a label several times with different values, it is a list, such as the price of every product, and it is not compared either.

## In GitHub Actions

```yaml
name: Same numbers
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  same-number:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npm start & npx wait-on http://localhost:3000
      - run: npx same-number --format github
        env:
          GITHUB_TOKEN: ${{ github.token }}
```

One comment is kept up to date, and none is made when nothing is wrong. It contains the numbers of your test data, so do not run this with real data in a public repo. Pull requests from forks may not write comments, so for those the result is in the job summary only. `pull_request_target` is refused.

## Limits

- Numbers drawn inside charts are not read, and neither are frames.
- A wrong label is possible on an unusual layout. `--list` shows what was read and how.
- Filters are read and never set. To compare another range, give an address that has it.
- "1,204 orders" in one text is only read with `data-metric`, or as the length of a list. "Orders: 1,204" is always read.
- A card that opens its list with JavaScript, without a link, is not connected to it. Give both numbers the same `data-metric`.
- One login per run.
- The report with pictures shows your business data. It stays on your computer unless you share it.

## Other tools

Tools for metric definitions, such as [dbt's semantic layer](https://docs.getdbt.com/docs/build/about-metricflow) or [Databricks Ontos](https://github.com/databrickslabs/ontos), make sure that a metric is calculated in one way. They do not look at what the pages show in the end. Visual tests, such as Playwright screenshots, compare a page with its own past and not with other pages.

## Contributing

Bug reports, ideas and plugins are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). `npm run sample` starts a small dashboard with mistakes on purpose.

## Licence

[MIT](LICENSE)
