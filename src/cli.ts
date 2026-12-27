#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CONFIG_FILE, DEFAULTS, isAddress, parseConfig, type Config } from "./config.js";
import { currentPullRequest, publish } from "./github.js";
import { html } from "./html.js";
import type { NumberFormat } from "./numbers.js";
import { FORMATS, list, markdown, text, withStatus, type Format } from "./report.js";
import { check } from "./run.js";
import { SetupError, type Reader } from "./types.js";

const HELP = `Usage:
  same-number [options]                 compare the pages in ${CONFIG_FILE}
  same-number [options] <address> ...   compare these pages

Opens the pages of your running app, reads every number with its label and date
range, and tells which metrics show different values on different pages.

Options:
  -c, --config <file>  the config file. Default: ${CONFIG_FILE}
      --list           show every label and number that was read, and compare nothing
      --html <file>    also write a report with a picture of every finding
      --login <file>   a saved login. Make it with:
                       npx playwright open --save-storage=login.json <address>
  -p, --plugin <file>  read one more number format or kind of page. Can be given several times
  -f, --format <name>  text (default), json, or github (job summary and comment)
      --verbose        show everything that agrees or was not compared
  -h, --help           show this help
  -v, --version        show the version

Exit codes:
  0  no metric disagrees. There can be some to check
  1  at least one metric does not agree
  2  the check could not finish, or a page could not be read

Pages are only opened and read. Nothing is clicked or typed.`;

type Plugin = NumberFormat | Reader;

async function load(file: string): Promise<Plugin[]> {
  let given: unknown;
  try {
    given = ((await import(pathToFileURL(path.resolve(file)).href)) as { default?: unknown }).default;
  } catch (error) {
    throw new SetupError(`Could not load the plugin ${file}: ${(error as Error).message}`);
  }
  const plugins = [given].flat() as Partial<NumberFormat & Reader>[];
  const right = plugins.every((one) => typeof one?.name === "string" && (typeof one.parse === "function" || typeof one.read === "function"));
  if (!right) throw new SetupError(`${file} is not a plugin. Its default export needs "name", and "parse" or "read"`);
  return plugins as Plugin[];
}

/** The settings from the file. A path in it starts at the folder of the file. */
function readConfig(given: string | undefined): Config {
  const file = given ?? CONFIG_FILE;
  if (!existsSync(file)) {
    if (given !== undefined) throw new SetupError(`${file} does not exist`);
    return { ...DEFAULTS };
  }
  const config = parseConfig(readFileSync(file, "utf8"), file);
  return config.login === undefined ? config : { ...config, login: path.relative(process.cwd(), path.resolve(path.dirname(file), config.login)) };
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      config: { type: "string", short: "c" },
      list: { type: "boolean", default: false },
      html: { type: "string" },
      login: { type: "string" },
      plugin: { type: "string", short: "p", multiple: true, default: [] },
      format: { type: "string", short: "f", default: "text" },
      verbose: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (values.version) {
    const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    console.log((JSON.parse(manifest) as { version: string }).version);
    return 0;
  }
  const format = values.format as Format;
  if (!FORMATS.includes(format)) throw new SetupError(`Unknown format: ${format}`);
  const pullRequest = format === "github" ? currentPullRequest() : undefined;
  try {
    const config = readConfig(values.config);
    if (values.login !== undefined) config.login = values.login;
    if (positionals.length) {
      const known = new Map(config.pages.map((page) => [page.path, page]));
      config.pages = positionals.map((one) => known.get(one) ?? { path: one, shows: {} });
      // Git Bash on Windows turns "/reports" into "C:/Program Files/Git/reports".
      const changed = positionals.find((one) => /^[a-z]:[\\/]/i.test(one) && !isAddress(one));
      if (changed) throw new SetupError(`${changed} is a file and not a page. In Git Bash, write the full address, such as http://localhost:3000/reports`);
    }
    // Addresses of one app are easier to read as paths.
    const [first] = config.pages;
    if (first && config.pages.every(({ path }) => isAddress(path) && new URL(path).origin === new URL(first.path).origin)) {
      config.baseUrl = new URL(first.path).origin;
      config.pages = config.pages.map((page) => ({ ...page, path: page.path.slice(config.baseUrl!.length) || "/" }));
    }
    const plugins = (await Promise.all(values.plugin.map(load))).flat();
    const report = await check(
      { ...config, formats: plugins.filter((one) => "parse" in one), readers: plugins.filter((one) => "read" in one), pictures: values.html !== undefined },
      { compare: !values.list },
    );
    const wrong = withStatus(report, "differs").length > 0;
    if (values.html !== undefined) writeFileSync(values.html, html(report));
    console.log(format === "json" ? JSON.stringify(report, (key, value: unknown) => (key === "pictures" ? undefined : value), 2) : values.list ? list(report) : text(report, values.verbose));
    if (format === "github") await publish(markdown(report), wrong, pullRequest);
    return report.pages.some(({ problem }) => problem) ? 2 : wrong ? 1 : 0;
  } catch (error) {
    // An older comment would now be wrong, so it must say that this check failed.
    if (format === "github" && error instanceof SetupError) {
      await publish("### same-number\n\nThe check could not finish, so nothing is known about the numbers. The log of this job has the reason.", false, pullRequest);
    }
    throw error;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    const expected = error instanceof SetupError || String((error as { code?: string }).code).startsWith("ERR_PARSE_ARGS");
    console.error(`same-number: ${expected ? (error as Error).message : ((error as Error).stack ?? String(error))}`);
    process.exitCode = 2;
  },
);
