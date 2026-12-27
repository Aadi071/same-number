import { brief, coverage, filtersOf, headline, sentence, tip, visible, withStatus } from "./report.js";
import type { Metric, Place, Report } from "./types.js";

const safe = (text: string): string => visible(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const STYLE = `
:root { color-scheme: light dark; --line: light-dark(#e4e4e7, #2e2e33); --soft: light-dark(#71717a, #a1a1aa); --card: light-dark(#fff, #1b1b1f); --bad: light-dark(#c62a2f, #ff8589); --open: light-dark(#a35200, #f5b14c) }
* { box-sizing: border-box }
body { margin: 0 auto; padding: 24px 16px 40px; max-width: 1000px; font: 14px/1.45 system-ui, sans-serif; background: light-dark(#fafafa, #131316); color: light-dark(#18181b, #ededef) }
h1 { margin: 0; font-size: 18px }
h2 { margin: 24px 0 8px; font-size: 13px; color: var(--soft); font-weight: 600 }
p { margin: 2px 0 }
.soft { color: var(--soft) }
.finding { margin: 12px 0; border: 1px solid var(--line); border-radius: 8px; background: var(--card); overflow: hidden }
.finding header { display: flex; justify-content: space-between; gap: 12px; padding: 10px 12px; font-weight: 600 }
.differs header span { color: var(--bad) }
.check header span { color: var(--open) }
.places { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 1px; background: var(--line); border-block: 1px solid var(--line) }
.place { padding: 10px 12px; background: var(--card); min-width: 0 }
.value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere }
.place a { color: inherit; overflow-wrap: anywhere }
.pictures { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px }
.place img { max-width: 100%; border: 1px solid var(--line); border-radius: 4px }
.why { padding: 8px 12px }
table { width: 100%; border-collapse: collapse; background: var(--card); border: 1px solid var(--line) }
td { padding: 5px 12px; border-top: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere }
td:first-child { width: 32%; font-weight: 500 }
`;

/** A page that somebody who does not write code can read. Pictures are inside it, so it is one file. */
export function html(report: Report): string {
  const links = new Map(report.pages.map(({ page, url }) => [page, url]));
  const place = (one: Place): string =>
    `<div class="place"><p class="soft"><a href="${safe(links.get(one.page) ?? "")}">${safe(one.page)}</a></p><p class="value">${safe(one.text)}</p><p class="soft">${safe(filtersOf(one)) || "no date range seen"}</p>` +
    `${one.pictures?.length ? `<div class="pictures">${one.pictures.map((picture) => `<img alt="${safe(one.label)} on ${safe(one.page)}" src="data:image/png;base64,${picture}">`).join("")}</div>` : ""}</div>`;
  const finding = (metric: Metric): string =>
    `<article class="finding ${metric.status}"><header>${safe(metric.label)}<span>${metric.status === "differs" ? "Does not agree" : "Check"}</span></header>` +
    `<div class="places">${metric.places.map(place).join("")}</div><p class="why">${safe(sentence(metric.reason))}</p></article>`;
  const rows = (title: string, all: Metric[]): string => (all.length ? `<h2>${title}</h2><table>${all.map((one) => `<tr><td>${safe(one.label)}</td><td>${safe(sentence(one.status === "agrees" ? brief(one) : one.reason))}</td></tr>`).join("")}</table>` : "");
  const said = [...report.pages.filter(({ problem }) => problem).map(({ page, problem }) => `Not read: ${page}, ${problem}`), ...report.notes, tip(report)].filter(Boolean);
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>same-number: ${safe(headline(report))}</title>
<style>${STYLE}</style>
<h1>${safe(headline(report))}</h1>
<p class="soft">${safe(coverage(report))} This report does not say which value is right.</p>
${said.map((one) => `<p>${safe(one)}</p>`).join("\n")}
${[...withStatus(report, "differs"), ...withStatus(report, "check")].map(finding).join("\n")}
${rows("Changing", withStatus(report, "changing"))}
${rows("Agrees", withStatus(report, "agrees"))}
${rows("Not compared", withStatus(report, "skipped"))}
</html>
`;
}
