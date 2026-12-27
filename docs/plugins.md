# Writing a plugin

A plugin is a module whose default export is a number format, a reader, or a list of them. Use it with `--plugin ./my-plugin.mjs`. It runs with the rights of the command, so only use plugins that you trust.

## A number format

```ts
interface NumberFormat {
  name: string;
  /** Return null if this text is not in this format. */
  parse(text: string): { low: number; high: number; unit?: string } | null;
}
```

`parse` gets a short text from the page, such as `1,3 Mio. €`.

- Return the **range** that the text can stand for: 1,250,000 to 1,350,000. This is how rounding never counts as a difference. For a number that is shown in full, use half of the last digit on both sides: `12` is 11.5 to 12.5.
- `unit` must be the same for the same unit. For currencies, use the code: `EUR`, `INR`, `USD`.
- Return null for everything that is not only a number. Labels are found among those texts.

Plugins are asked before the built-in formats. [`examples/german-plugin.mjs`](../examples/german-plugin.mjs) is a small, complete example.

## A reader

```ts
interface Reader {
  name: string;
  read(page: Page): Promise<{ label: string; text: string; filters?: Record<string, string> }[]>;
}
```

A reader finds numbers that are not plain text on the page, such as those in a chart. `page` is a [Playwright page](https://playwright.dev/docs/api/class-page) that has finished loading. Only look at it: do not click or type.

```js
export default {
  name: "my-gauges",
  read: (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("canvas[data-value]")].map((one) => ({
        label: one.title,
        text: one.dataset.value,
        filters: { dateRange: "Last 30 days" },
      })),
    ),
};
```

`text` is read like any other number, so `1.2K` is a range. Without a date range in `filters`, the one from the address or the config file is used.
