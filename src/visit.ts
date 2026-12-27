import type { Browser, BrowserContext, JSHandle, Page, Request } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { inPage, type Known, type Mark, type RawPage } from "./extract.js";
import { parameter } from "./filters.js";
import { SetupError } from "./types.js";
import type { Words } from "./words.js";

/** The user's own Playwright, because its browser is already downloaded. */
export async function openBrowser(dir: string): Promise<Browser> {
  const places = [createRequire(path.join(path.resolve(dir), "package.json")), createRequire(import.meta.url)];
  let playwright: typeof import("@playwright/test") | undefined;
  for (const load of places) {
    for (const name of ["@playwright/test", "playwright", "playwright-core"]) {
      try {
        playwright ??= load(name) as typeof import("@playwright/test");
      } catch (error) {
        if ((error as { code?: string }).code !== "MODULE_NOT_FOUND") throw error;
      }
    }
  }
  if (!playwright) throw new SetupError("Playwright is not installed. Run: npm install --save-dev @playwright/test");
  try {
    return await playwright.chromium.launch();
  } catch (error) {
    if (!/Executable doesn't exist|playwright install/i.test((error as Error).message)) throw error;
  }
  // Without a downloaded browser, the one of the user does as well.
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await playwright.chromium.launch({ channel });
    } catch {
      // The next one.
    }
  }
  throw new SetupError("No browser found. Run: npx playwright install chromium");
}

export async function openContext(browser: Browser, login: string | undefined): Promise<BrowserContext> {
  if (login !== undefined) {
    if (!existsSync(login)) throw new SetupError(`${login} does not exist. Make it with: npx playwright open --save-storage=${login} <address of your app>`);
    try {
      JSON.parse(readFileSync(login, "utf8"));
    } catch {
      throw new SetupError(`${login} is not a login that Playwright saved`);
    }
  }
  // A tall window shows more of a page that loads its parts when they come into view.
  return browser.newContext({ viewport: { width: 1440, height: 2000 }, reducedMotion: "reduce", ...(login !== undefined && { storageState: login }) });
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The numbers on the page as one text, and if something still loads. */
function look(): { numbers: string; loading: boolean } {
  const lines = (document.body?.innerText ?? "").split("\n").filter((line) => /\d/.test(line) && !/\d:\d\d/.test(line));
  const loading = [...document.querySelectorAll("[aria-busy=true],[class*=skeleton i],[class*=shimmer i],[class*=spinner i],[class*=loading i]")].some((el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getBoundingClientRect().height > 2 && !(el.textContent ?? "").match(/\d/));
  return { numbers: lines.join("\n"), loading };
}

const STILL = 1000;
/** Numbers that never rest, and signs of loading that never go away, are only waited for this long. */
const LONGEST_WAIT = 10_000;
/** An answer that is still not complete after this time is a stream that stays open. */
const STREAM = 5000;

/** Requests for data, with the time when their answer began. */
type Open = Map<Request, number | null>;

/** Wait until the numbers stay the same for a second and nothing loads. False when the page still waits for data in the end. */
async function settle(page: Page, open: Open, seconds: number): Promise<boolean> {
  const start = Date.now();
  let [last, since] = ["", start];
  for (;;) {
    const now = Date.now();
    const waiting = [...open.values()].some((began) => began === null || now - began < STREAM);
    if (now - start >= (waiting ? Math.max(seconds * 1000, LONGEST_WAIT) : LONGEST_WAIT)) return !waiting;
    try {
      const { numbers, loading } = await page.evaluate(look);
      if (numbers !== last || loading || waiting) [last, since] = [numbers, Date.now()];
      else if (Date.now() - since >= STILL) return true;
    } catch (error) {
      // The page went to another address while it was read.
      if (page.isClosed() || !/context was destroyed|navigation/i.test((error as Error).message)) throw error;
      since = Date.now();
    }
    await pause(100);
  }
}

/** Parts that load when they come into view must have been in view once. */
async function scroll(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const all = document.documentElement.scrollHeight;
    if (all <= innerHeight + 50) return false;
    for (let y = innerHeight; y < Math.min(all, innerHeight * 10); y += innerHeight) {
      scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    scrollTo(0, 0);
    return true;
  });
}

export interface Visit {
  /** The address in the end. */
  url: string;
  problem: string | null;
  /** The page still waited for data when it was read. */
  late: boolean;
  raw: RawPage;
  /** What the filters from the config file say. null when a filter is not on the page. */
  named: Record<string, string | null>;
  lang: string;
  marks?: JSHandle<Mark[]>;
}

const EMPTY: RawPage = { numbers: [], counts: [], range: null, filled: false, heading: "", unread: [], login: false };

function explain(error: Error, seconds: number): string {
  const first = error.message.split("\n")[0]!.replace(/^page\.goto: /, "");
  if (/ERR_CONNECTION_REFUSED|ERR_EMPTY_RESPONSE|ERR_CONNECTION_RESET/.test(first)) return "nothing answers at this address. Is the app running?";
  if (/ERR_NAME_NOT_RESOLVED/.test(first)) return "this host does not exist";
  if (/Timeout .*exceeded/i.test(first)) return `no answer in ${seconds} seconds`;
  return first;
}

/** Open a page and read it. It only looks: nothing is clicked or typed. */
export async function visit(page: Page, url: string, { timeout, filters, words }: { timeout: number; filters: Record<string, string>; words: (lang: string) => Words }): Promise<Visit> {
  const failed = (problem: string): Visit => ({ url: page.url() === "about:blank" ? url : page.url(), problem, late: false, raw: EMPTY, named: {}, lang: "" });
  const open: Open = new Map();
  page.on("request", (request) => {
    if (["xhr", "fetch", "document", "script"].includes(request.resourceType())) open.set(request, null);
  });
  page.on("response", (response) => {
    if (open.has(response.request())) open.set(response.request(), Date.now());
  });
  for (const event of ["requestfinished", "requestfailed"] as const) page.on(event as "requestfinished", (request) => open.delete(request));
  page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
  try {
    const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeout * 1000 });
    if (response && response.status() >= 400) return failed(`the server answered ${response.status()}`);
  } catch (error) {
    return failed(explain(error as Error, timeout));
  }
  try {
    return await readOpen(page, open, timeout, filters, words, failed);
  } catch (error) {
    if (error instanceof SetupError) throw error;
    return failed(explain(error as Error, timeout));
  }
}

async function readOpen(page: Page, open: Open, timeout: number, filters: Record<string, string>, words: (lang: string) => Words, failed: (problem: string) => Visit): Promise<Visit> {
  let done = await settle(page, open, timeout);
  if (await scroll(page)) done = await settle(page, open, timeout);

  const lang = await page.evaluate(() => document.documentElement.lang);
  const its = words(lang);
  const { texts } = await page.evaluate(inPage, null);
  const known: Known = {
    words: texts.map((text) => {
      const { kind, period } = its.word(text);
      return [text, kind, period];
    }),
    counts: texts.flatMap((text) => {
      const count = its.count(text);
      return count ? [[text, count.whole] as [string, boolean]] : [];
    }),
    inside: texts.filter((text) => /\d/.test(text) && its.inside(text)),
  };
  const result = await page.evaluateHandle(inPage, known);
  const raw = await result.evaluate((all) => all.page);
  if (raw.login) return failed("this page asks for a login. See --login");

  const named: Visit["named"] = {};
  for (const [name, selector] of Object.entries(filters)) {
    if (selector.startsWith("?")) {
      named[name] = parameter(page.url(), selector.slice(1));
      continue;
    }
    try {
      const shown = await page.locator(selector).evaluateAll((all) =>
        all
          .filter((el) => el.checkVisibility({ visibilityProperty: true }))
          .map((el) => (el instanceof HTMLSelectElement ? (el.selectedOptions[0]?.text ?? "") : el instanceof HTMLInputElement ? el.value : (el as HTMLElement).innerText).replace(/\s+/g, " ").trim())
          .filter(Boolean),
      );
      // A range can be in two fields: from and to.
      named[name] = shown.length ? shown.slice(0, 2).join(" – ") : null;
    } catch (error) {
      throw new SetupError(`The selector of the filter "${name}" does not work: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  return { url: page.url(), problem: null, late: !done, raw, named, lang, marks: (await result.getProperty("marks")) as JSHandle<Mark[]> };
}

/** Pictures of one number and what is around it. When its label is far away, as in a wide table, both get their own. */
export async function pictures(page: Page, marks: JSHandle<Mark[]>, index: number): Promise<string[]> {
  const clips = await marks.evaluate((all, i) => {
    const mark = all[i];
    if (!mark) return [];
    mark.number.scrollIntoView({ block: "center", inline: "nearest" });
    /** The text itself, without the empty space next to it. */
    const textBox = (el: Element): DOMRect => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return text.getBoundingClientRect();
    };
    const [near, exact] = [mark.number.getBoundingClientRect(), textBox(mark.number)];
    const line = document.createElement("div");
    line.id = "same-number-mark";
    line.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #e5484d;border-radius:4px;box-sizing:border-box;left:${exact.left - 5}px;top:${exact.top - 1}px;width:${exact.width + 10}px;height:${exact.height + 2}px`;
    document.documentElement.append(line);
    const clip = (boxes: DOMRect[], widest: number): { x: number; y: number; width: number; height: number } => {
      const [left, top] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top))];
      const [right, bottom] = [Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom))];
      const [x, y] = [Math.max(0, left - 8), Math.max(0, bottom - top > 500 ? near.top - 120 : top - 8)];
      return { x, y, width: Math.min(innerWidth - x, widest, right + 8 - x), height: Math.min(innerHeight - y, 516, bottom + 8 - y) };
    };
    const boxes = (mark.frame.length ? mark.frame : [mark.number]).map((el) => el.getBoundingClientRect());
    const whole = clip(boxes, Infinity);
    if (whole.width <= 640) return [whole];
    if (!mark.label) return [clip([near], 640)];
    const both = clip([textBox(mark.label), exact], Infinity);
    return both.width <= 640 ? [both] : [clip([mark.label.getBoundingClientRect()], 320), clip([near], 320)];
  }, index);
  const images: string[] = [];
  for (const clip of clips) if (clip.width >= 4 && clip.height >= 4) images.push((await page.screenshot({ clip, animations: "disabled" })).toString("base64"));
  await page.evaluate(() => document.getElementById("same-number-mark")?.remove());
  return images;
}
