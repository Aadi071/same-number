import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, expect, test } from "vitest";
import { cli, month, readText, serve, temporaryFolder } from "./fixture.js";

const servers: Server[] = [];
afterAll(() => servers.forEach((server) => server.close()));

interface Comment {
  id: number;
  body: string;
  user: { type: string };
  author_association: string;
}

/** The part of GitHub's API that is used. A fork gets a token that can read but not write. */
async function github({ fork = false, comments = [] as Comment[], author = { type: "Bot", association: "NONE" } } = {}) {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    let data = "";
    request.on("data", (chunk) => (data += chunk));
    request.on("end", () => {
      const { method, url = "" } = request;
      requests.push(`${method} ${url.split("?")[0]}`);
      const reply = (status: number, body: unknown): void => {
        response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      };
      if (method === "GET") return reply(200, comments);
      if (fork) return reply(403, { message: "Resource not accessible by integration" });
      const { body } = JSON.parse(data) as { body: string };
      if (method === "POST") {
        comments.push({ id: comments.length + 1, body, user: { type: author.type }, author_association: author.association });
        return reply(201, comments.at(-1));
      }
      const comment = comments.find(({ id }) => url.endsWith(`/comments/${id}`))!;
      comment.body = body;
      return reply(200, comment);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, comments, requests };
}

/** An app with two pages. A push can change what the second one shows. */
async function pullRequest() {
  let orders = "1,190";
  const app = await serve({ "/": month("Orders", "1,204"), "/reports": () => month("Orders", orders) });
  const dir = temporaryFolder({ "same-number.config.json": JSON.stringify({ baseUrl: app, pages: ["/", "/reports"] }), "event.json": JSON.stringify({ pull_request: { number: 7 } }) });
  return async (url: string, now = orders, more: NodeJS.ProcessEnv = {}, args: string[] = []) => {
    orders = now;
    writeFileSync(path.join(dir, "summary.md"), "");
    const result = await cli(["--format", "github", ...args], dir, {
      GITHUB_API_URL: url,
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_EVENT_PATH: path.join(dir, "event.json"),
      GITHUB_REPOSITORY: "me/app",
      GITHUB_STEP_SUMMARY: path.join(dir, "summary.md"),
      GITHUB_TOKEN: "token",
      ...more,
    });
    return { ...result, summary: readText(path.join(dir, "summary.md")) };
  };
}

test.for([
  ["the job's own token", { type: "Bot", association: "NONE" }],
  ["a personal token", { type: "User", association: "MEMBER" }],
] as const)("three pushes with %s leave one comment, which is up to date", async ([, author]) => {
  const outsider = { id: 99, body: "<!-- same-number -->\nnot yours", user: { type: "User" }, author_association: "NONE" };
  const { url, comments } = await github({ comments: [outsider], author });
  const push = await pullRequest();
  expect((await push(url)).code).toBe(1);
  expect(comments).toHaveLength(2);
  expect(comments[1]!.body).toContain("1 metric does not agree.");
  expect(comments[1]!.body).toContain("- `/reports` shows `1,190`, `range: Last 30 days`");
  await push(url, "1,100");
  expect(comments[1]!.body).toContain("`/reports` shows `1,100`");
  expect((await push(url, "1.2K")).code).toBe(0);
  expect(comments).toHaveLength(2);
  expect(comments[1]!.body).toContain("No metric disagrees.");
  expect(comments[0]!.body).toBe(outsider.body);
});

test("a pull request from a fork still shows the result in the job summary", async () => {
  const { url, comments, requests } = await github({ fork: true });
  const { code, stdout, summary } = await (await pullRequest())(url);
  expect(code).toBe(1);
  expect(requests).toContain("POST /repos/me/app/issues/7/comments");
  expect(comments).toEqual([]);
  expect(summary).toContain("**`Orders`**");
  expect(stdout).toContain("this job may not write comments");
});

test("no comment is made when nothing is wrong, or without a token", async () => {
  const { url, comments, requests } = await github();
  const push = await pullRequest();
  expect((await push(url, "1,190", { GITHUB_TOKEN: "" })).summary).toContain("1 metric does not agree");
  expect(requests).toEqual([]);
  expect((await push(url, "1,204")).summary).toContain("No metric disagrees");
  expect(comments).toEqual([]);
});

test("a check that cannot finish corrects the older comment", async () => {
  const { url, comments } = await github();
  const push = await pullRequest();
  await push(url);
  const { code, summary } = await push(url, "1,190", {}, ["--login", "gone.json"]);
  expect(code).toBe(2);
  expect(summary).toContain("could not finish");
  expect(comments).toHaveLength(1);
  expect(comments[0]!.body).toContain("could not finish");
});

test("pull_request_target is refused", async () => {
  const { url, requests } = await github();
  const { code, stderr } = await (await pullRequest())(url, "1,190", { GITHUB_EVENT_NAME: "pull_request_target" });
  expect(code).toBe(2);
  expect(stderr).toContain('Use the "pull_request" trigger');
  expect(requests).toEqual([]);
});
