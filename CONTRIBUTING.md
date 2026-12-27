# Contributing

Thank you for helping. Small pull requests are the easiest to review.

## Set up

```sh
npm ci
npx playwright install chromium
npm test
npm run typecheck
```

Tests and type checks build first, because the tests run the built code. To try it by hand, start the sample dashboard with `npm run sample`, and in another terminal:

```sh
cd sample-app && node ../dist/cli.js
```

## The one rule

**Never say more than was proven.** "Does not agree" needs the same label, the same known filters, and two numbers that no rounding can bring together. Everything else is "check" or "not compared". A check with false alarms gets turned off.

## Where things are

| File | Job |
|---|---|
| `src/run.ts` | The steps of a check, in order |
| `src/visit.ts` | The browser: open a page, wait until it rests, take pictures |
| `src/extract.ts` | Runs inside the page: numbers, their labels, and the filters around them |
| `src/words.ts` | What a short text is: a number, a change, a period, a label |
| `src/numbers.ts` | Numbers as ranges, and units |
| `src/periods.ts` | Date ranges |
| `src/labels.ts` | Cleaning labels, and labels that say too little |
| `src/filters.ts` | Filters from the address, the page and the config file |
| `src/counts.ts` | How long a list is, and which card counts it |
| `src/compare.ts` | Decides if a metric agrees |
| `src/report.ts`, `src/html.ts`, `src/github.ts` | Text, the report with pictures, comment and job summary |

`src/extract.ts` is sent to the browser as one function, so it cannot use anything from outside that function. Everything about language is decided before, in `src/words.ts`, where it is easy to test.

## Tests

`test/requirements.test.ts` has the promises of the tool, one by one. `test/page.test.ts` has the layouts that must be read correctly, as small pieces of HTML in a real browser. `test/links.test.ts` has cards and the lists behind them, with those that must not be compared. `test/unit.test.ts` runs without a browser. A bug fix needs a test that fails without it.

## Good first contributions

- A layout where the label or the date range is wrong: add its HTML to `test/page.test.ts`
- A [plugin](docs/plugins.md) for the number format of your country, or for a chart library
- Units that mean the same in another size, such as 1.2 GB and 1,200 MB
- How a list says its length in your language: add it to `src/counts.ts`
