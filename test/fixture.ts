import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { afterAll } from "vitest";
import { check, type Options } from "../dist/index.js";
import type { Metric, Report } from "../dist/types.js";
import { openBrowser } from "../dist/visit.js";

const servers: Server[] = [];
const folders: string[] = [];
let browser: Promise<Browser> | undefined;

afterAll(async () => {
  for (const server of servers) server.close();
  await (await browser)?.close();
  for (const dir of folders) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

export function temporaryFolder(files: Record<string, string> = {}): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), "same-number-test-")));
  folders.push(dir);
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content);
  return dir;
}

export async function listen(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Bodies of pages by path. A function is called for every request. */
export type Pages = Record<string, string | (() => string)>;

/** Requests that were not a GET would mean that the tool changed something. */
export const requests: string[] = [];

export const serve = (pages: Pages, lang = "en"): Promise<string> =>
  listen((request, response) => {
    requests.push(request.method!);
    const { pathname, search } = new URL(request.url!, "http://localhost");
    const body = pages[pathname + search] ?? pages[pathname];
    response.writeHead(body === undefined ? 404 : 200, { "content-type": "text/html; charset=utf-8" });
    response.end(body === undefined ? "Not found" : `<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>Test</title><body>${typeof body === "string" ? body : body()}</body></html>`);
  });

const paths = (all: string[]): Options["pages"] => all.map((one) => ({ path: one, shows: {} }));

/** Compare pages in a browser that all tests of a file share. */
export async function compare(pages: Pages, options: Partial<Options> = {}, lang?: string): Promise<Report> {
  return check({ baseUrl: await serve(pages, lang), pages: paths(Object.keys(pages)), browser: await (browser ??= openBrowser(".")), ...options });
}

/** What is read from one page, as "label = number". */
export async function read(body: string, options: Partial<Options> = {}, lang?: string): Promise<string[]> {
  const report = await check({ baseUrl: await serve({ "/": body }, lang), pages: paths(["/"]), browser: await (browser ??= openBrowser(".")), ...options }, { compare: false });
  return report.pages[0]!.numbers.map(({ label, text, filters }) => `${label} = ${text}${filters.range ? ` (${filters.range})` : ""}`);
}

/** A metric without its places. */
export const brief = ({ label, status, places }: Metric): string => `${label}: ${status} ${places.map(({ page, text }) => `${page} ${text}`).join(", ")}`;
export const statuses = async (pages: Pages, options?: Partial<Options>, lang?: string): Promise<string[]> => (await compare(pages, options, lang)).metrics.map(brief);

export const card = (label: string, value: string, more = ""): string => `<div class="card"><p>${label}</p><strong style="display:block">${value}</strong>${more}</div>`;
export const picker = (chosen: string): string => `<select aria-label="Dates"><option>All time</option><option selected>${chosen}</option></select>`;
/** A page with the last 30 days and one card. */
export const month = (label: string, value: string): string => `${picker("Last 30 days")}<main>${card(label, value)}</main>`;

const CLI = path.resolve(import.meta.dirname, "../dist/cli.js");

/** Run the real command. */
export function cli(args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, GITHUB_EVENT_PATH: "", ...env } });
    let [stdout, stderr] = ["", ""];
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

export const readText = (file: string): string => readFileSync(file, "utf8");
