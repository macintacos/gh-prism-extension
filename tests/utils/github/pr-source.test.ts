import { describe, expect, it, onTestFinished, vi } from "vitest";
import type { CommitHead, PrHead, PrRef } from "../../../utils/github/pr-ref";
import { createPrDataSource } from "../../../utils/github/pr-source";
import { PREFIX_BYTES } from "../../../utils/hunk-rules/generated";
import { heldResponses, routedFetch } from "../../fixtures/fetch";

const shaA = "a".repeat(40);
const shaB = "b".repeat(40);

const sandbox: PrHead = {
  kind: "pr",
  owner: "macintacos",
  repo: "gh-prism-sandbox",
  number: 1,
  headSha: shaA,
};
const pr7: PrRef = { kind: "pr", owner: "o", repo: "r", number: 7 };
const commit: CommitHead = { kind: "commit", owner: "o", repo: "r", headSha: "dd95cdc" };

const diff = `diff --git a/src/a.rs b/src/a.rs
index 1111111..2222222 100644
--- a/src/a.rs
+++ b/src/a.rs
@@ -1 +1 @@
-old
+new
`;

const signal = () => new AbortController().signal;
const okFetch = (body = diff) => vi.fn(async () => new Response(body));

const pageFor = (number: number, headSha = shaA) =>
  `<html><script type="application/json" data-target="react-app.embeddedData">${JSON.stringify({
    payload: {
      pullRequestsLayoutRoute: {
        pullRequest: { number, headSha },
        repository: { ownerLogin: "o", name: "r" },
      },
    },
  })}</script></html>`;

const pageUrl = "https://github.com/o/r/pull/7";
const diffUrl = "https://github.com/o/r/pull/7.diff";

const prRoutes = (page = pageFor(7)) =>
  routedFetch({
    [pageUrl]: async () => new Response(page),
    [diffUrl]: async () => new Response(diff),
  });

const diffCalls = (fetchFn: ReturnType<typeof routedFetch>) =>
  fetchFn.mock.calls.filter(([u]) => String(u) === diffUrl).length;

describe("files", () => {
  it("fetches the PR's .diff with cookies and parses it", async () => {
    const fetchFn = okFetch();
    const s = signal();
    const result = await createPrDataSource(fetchFn).files(sandbox, s);

    expect(fetchFn).toHaveBeenCalledWith(
      "https://github.com/macintacos/gh-prism-sandbox/pull/1.diff",
      { credentials: "include", signal: s },
    );
    expect(result).toEqual({
      ok: true,
      files: [
        {
          kind: "text",
          path: "src/a.rs",
          status: "modified",
          patch: "@@ -1 +1 @@\n-old\n+new",
          headBlob: "2222222",
        },
      ],
    });
  });

  it("fetches a commit's .diff", async () => {
    const fetchFn = okFetch();
    const s = signal();
    const result = await createPrDataSource(fetchFn).files(commit, s);

    expect(fetchFn).toHaveBeenCalledWith("https://github.com/o/r/commit/dd95cdc.diff", {
      credentials: "include",
      signal: s,
    });
    expect(result.ok).toBe(true);
  });

  it("caches a commit apart from a pull request at the same head", async () => {
    const fetchFn = okFetch();
    const source = createPrDataSource(fetchFn);
    const atA: CommitHead = { kind: "commit", owner: "o", repo: "r", headSha: shaA };

    await source.files(atA, signal());
    await source.files({ ...pr7, headSha: shaA }, signal());
    await source.files(atA, signal());

    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  describe("over a repository's commits", () => {
    const at = (digit: string): CommitHead => ({
      kind: "commit",
      owner: "o",
      repo: "r",
      headSha: digit.repeat(40),
    });
    /** Reads the commits `digits` name, in turn, and returns the digits of those fetched. */
    async function fetchedFor(digits: string): Promise<string> {
      const fetchFn = okFetch();
      const source = createPrDataSource(fetchFn);
      for (const digit of digits) await source.files(at(digit), signal());
      return fetchFn.mock.calls
        .map(([url]: unknown[]) => String(url).split("/commit/")[1]?.[0])
        .join("");
    }

    it("fetches each once for a reader going back and forth", async () => {
      expect(await fetchedFor("abab")).toBe("ab");
    });

    it("keeps the last four read, and fetches an older one again", async () => {
      expect(await fetchedFor("abcd" + "a" + "e" + "a" + "b")).toBe("abcdeb");
    });

    it("keeps a diff that arrives after another commit's read started", async () => {
      const { release, held } = heldResponses();
      const fetchFn = okFetch()
        .mockImplementationOnce(held(diff))
        .mockImplementationOnce(held(diff));
      const source = createPrDataSource(fetchFn);

      const reads = [source.files(at("a"), signal()), source.files(at("b"), signal())];
      for (const respond of release) respond();
      await Promise.all(reads);
      await source.files(at("a"), signal());
      await source.files(at("b"), signal());

      expect(fetchFn).toHaveBeenCalledTimes(2);
    });
  });

  it("serves a repeat request for the same head from cache", async () => {
    const fetchFn = okFetch();
    const source = createPrDataSource(fetchFn);

    await source.files(sandbox, signal());
    await source.files(sandbox, signal());

    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("replaces the cached entry when the head changes", async () => {
    const fetchFn = okFetch();
    const source = createPrDataSource(fetchFn);

    await source.files(sandbox, signal());
    await source.files({ ...sandbox, headSha: shaB }, signal());

    expect(fetchFn).toHaveBeenCalledTimes(2);

    await source.files(sandbox, signal());

    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("retries after a problem", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(new Response(diff));
    const source = createPrDataSource(fetchFn);

    expect(await source.files(sandbox, signal())).toEqual({ ok: false, problem: "failed" });
    expect((await source.files(sandbox, signal())).ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("keeps the newer head's cache when an older head's request finishes late", async () => {
    let finishA: (r: Response) => void = () => {};
    const fetchFn = vi
      .fn()
      .mockReturnValueOnce(new Promise<Response>((r) => (finishA = r)))
      .mockResolvedValue(new Response(diff));
    const source = createPrDataSource(fetchFn);

    const headB = { ...sandbox, headSha: shaB };

    const lateA = source.files(sandbox, signal());
    await source.files(headB, signal());
    finishA(new Response(diff));
    await lateA;
    await source.files(headB, signal());

    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("reports an empty diff as no files", async () => {
    expect(await createPrDataSource(okFetch("")).files(sandbox, signal())).toEqual({
      ok: true,
      files: [],
    });
  });

  it.each([
    ["404", () => new Response("Not Found", { status: 404 }), "no-access"],
    ["401", () => new Response("", { status: 401 }), "no-access"],
    ["403", () => new Response("", { status: 403 }), "no-access"],
    [
      "403 with retry-after",
      () => new Response("", { status: 403, headers: { "retry-after": "60" } }),
      "rate-limited",
    ],
    [
      "403 with no rate limit remaining",
      () => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }),
      "rate-limited",
    ],
    ["429", () => new Response("", { status: 429 }), "rate-limited"],
    ["500", () => new Response("", { status: 500 }), "failed"],
    ["an HTML 200", () => new Response("<!DOCTYPE html><html></html>"), "failed"],
    [
      "a network error",
      () => {
        throw new TypeError("Failed to fetch");
      },
      "failed",
    ],
  ])("maps %s to %s", async (_, respond, problem) => {
    const fetchFn = vi.fn(async () => respond());
    expect(await createPrDataSource(fetchFn).files(sandbox, signal())).toEqual({
      ok: false,
      problem,
    });
  });

  it("rejects with AbortError when aborted", async () => {
    const fetchFn = vi.fn(
      (_: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const controller = new AbortController();

    const pending = createPrDataSource(fetchFn).files(sandbox, controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});

// What `git hash-object` prints for a file holding each body.
const mainBlob = "e71fdf55421d043f171eba8c32329338498cad17";
const xBlob = "c1b0730e0133447badcfd47fd144e254807b06e1";

describe("commitSizes", () => {
  const patchUrl = "https://github.com/o/r/pull/7.patch";
  const patch = `From ${shaA} Mon Sep 17 00:00:00 2001\nSubject: [PATCH] a\n\n${diff}-- \n2.51.0\n\n`;

  it("counts each commit of the PR's .patch, read once with cookies", async () => {
    const fetchFn = routedFetch({ [patchUrl]: async () => new Response(patch) });
    const s = signal();

    const result = await createPrDataSource(fetchFn).commitSizes(pr7, s);

    expect(result).toEqual({ ok: true, sizes: { [shaA]: { files: 1, added: 1, removed: 1 } } });
    expect(fetchFn.mock.calls).toEqual([[patchUrl, { credentials: "include", signal: s }]]);
  });

  it("reads a character cut between two chunks whole", async () => {
    const bytes = new TextEncoder().encode(
      patch.replace("+new", "+né\nw").replace("+1 @@", "+1,2 @@"),
    );
    const cutAt = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, cutAt));
        controller.enqueue(bytes.slice(cutAt));
        controller.close();
      },
    });
    const fetchFn = routedFetch({ [patchUrl]: async () => new Response(body) });

    expect(await createPrDataSource(fetchFn).commitSizes(pr7, signal())).toMatchObject({
      ok: true,
    });
  });

  it("fails on a page that is no patch", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const fetchFn = routedFetch({ [patchUrl]: async () => new Response("<!DOCTYPE html>") });

    expect(await createPrDataSource(fetchFn).commitSizes(pr7, signal())).toEqual({
      ok: false,
      problem: "failed",
    });
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("content", () => {
  const head: PrHead = { ...pr7, headSha: shaA };

  it("fetches the raw file at the head SHA, encoding each segment", async () => {
    const fetchFn = okFetch("fn main() {}");
    const s = signal();
    const result = await createPrDataSource(fetchFn).content(head, "src/my file.rs", s);

    expect(fetchFn).toHaveBeenCalledWith(`https://github.com/o/r/raw/${shaA}/src/my%20file.rs`, {
      credentials: "include",
      signal: s,
    });
    expect(result).toEqual({ ok: true, text: "fn main() {}", blob: mainBlob });
  });

  it.each([
    {
      file: "a byte order mark, which its text drops",
      body: "﻿fn main() {}\n",
      text: "fn main() {}\n",
      blob: "78a46b2781b04bb826741540339bb70d9d74b99e",
    },
    {
      file: "CRLF line ends",
      body: "fn main() {}\r\n}\r\n",
      text: "fn main() {}\r\n}\r\n",
      blob: "6820dc02c3f1cac3e12aaae937faef7c01a2b44d",
    },
    {
      file: "multibyte UTF-8",
      body: "é\n",
      text: "é\n",
      blob: "c6003325155f475bd7c87731607525dce73be9cf",
    },
    { file: "nothing in it", body: "", text: "", blob: "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" },
  ])(
    "answers a head with $file with the blob id git hash-object gives its bytes",
    async ({ body, text, blob }) => {
      const result = await createPrDataSource(okFetch(body)).content(head, "a", signal());

      expect(result).toEqual({ ok: true, text, blob });
    },
  );

  it("answers a cached head with its blob id", async () => {
    const source = createPrDataSource(okFetch("x"));
    await source.content(head, "a", signal());

    const cached = await source.content(head, "a", signal());

    expect(cached).toEqual({ ok: true, text: "x", blob: xBlob });
  });

  it("fetches a commit's raw file at its SHA", async () => {
    const fetchFn = okFetch("x");
    await createPrDataSource(fetchFn).content(commit, "src/a.rs", signal());
    expect(fetchFn).toHaveBeenCalledWith("https://github.com/o/r/raw/dd95cdc/src/a.rs", {
      credentials: "include",
      signal: expect.any(AbortSignal),
    });
  });

  it("caches per path within a head and drops the cache when the head changes", async () => {
    const fetchFn = vi.fn(async () => new Response("x"));
    const source = createPrDataSource(fetchFn);

    await source.content(head, "a", signal());
    await source.content(head, "a", signal());
    await source.content(head, "b", signal());

    expect(fetchFn).toHaveBeenCalledTimes(2);

    await source.content({ ...head, headSha: shaB }, "a", signal());
    await source.content(head, "a", signal());

    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("retries after a problem", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(new Response("x"));
    const source = createPrDataSource(fetchFn);

    expect(await source.content(head, "a", signal())).toEqual({ ok: false, problem: "failed" });
    expect(await source.content(head, "a", signal())).toEqual({ ok: true, text: "x", blob: xBlob });
  });
});

describe("prefix", () => {
  const head: PrHead = { ...pr7, headSha: shaA };
  const rawUrl = `https://github.com/o/r/raw/${shaA}/src/my%20file.rs`;
  const chunk = (byte: number) => new Uint8Array(PREFIX_BYTES / 2).fill(byte);
  const streamed = (stream: ReadableStream<Uint8Array>, status = 206) =>
    routedFetch({ [rawUrl]: async () => new Response(stream, { status }) });

  it("requests the first PREFIX_BYTES bytes of the raw file at the head SHA", async () => {
    const fetchFn = routedFetch({
      [rawUrl]: async () => new Response("// @generated", { status: 206 }),
    });
    const s = signal();

    const result = await createPrDataSource(fetchFn).prefix(head, "src/my file.rs", s);

    expect(fetchFn).toHaveBeenCalledWith(rawUrl, {
      credentials: "include",
      signal: s,
      headers: { Range: `bytes=0-${PREFIX_BYTES - 1}` },
    });
    expect(result).toEqual({ ok: true, text: "// @generated" });
  });

  it("stops reading a body that ignores Range once PREFIX_BYTES bytes arrive", async () => {
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulls++;
          controller.enqueue(chunk(97));
        },
      },
      { highWaterMark: 0 },
    );

    const result = await createPrDataSource(streamed(stream, 200)).prefix(
      head,
      "src/my file.rs",
      signal(),
    );

    expect(pulls).toBe(2);
    expect(result).toEqual({ ok: true, text: "a".repeat(PREFIX_BYTES) });
  });

  it("cuts a single chunk larger than PREFIX_BYTES", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(PREFIX_BYTES * 2).fill(97));
        controller.close();
      },
    });

    const result = await createPrDataSource(streamed(stream, 200)).prefix(
      head,
      "src/my file.rs",
      signal(),
    );

    expect(result).toEqual({ ok: true, text: "a".repeat(PREFIX_BYTES) });
  });

  it.each([200, 206])("reads an empty %i body as an empty prefix", async (status) => {
    const fetchFn = routedFetch({ [rawUrl]: async () => new Response("", { status }) });

    const result = await createPrDataSource(fetchFn).prefix(head, "src/my file.rs", signal());

    expect(result).toEqual({ ok: true, text: "" });
  });

  it("keeps the text read before the body fails", async () => {
    let pulled = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (pulled) controller.error(new Error("cut"));
          else controller.enqueue(chunk(98));
          pulled = true;
        },
      },
      { highWaterMark: 0 },
    );
    expect(
      await createPrDataSource(streamed(stream)).prefix(head, "src/my file.rs", signal()),
    ).toEqual({ ok: true, text: "b".repeat(2048) });
  });

  it("fails on a body that fails before any text", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("cut"));
      },
    });
    expect(
      await createPrDataSource(streamed(stream)).prefix(head, "src/my file.rs", signal()),
    ).toEqual({ ok: false, problem: "failed" });
  });

  it("reports rate-limited without caching it", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(new Response("x"));
    const source = createPrDataSource(fetchFn);

    expect(await source.prefix(head, "a", signal())).toEqual({
      ok: false,
      problem: "rate-limited",
    });
    expect(await source.prefix(head, "a", signal())).toEqual({ ok: true, text: "x" });
  });

  it("caches per path within a head", async () => {
    const fetchFn = vi.fn(async () => new Response("x"));
    const source = createPrDataSource(fetchFn);

    await source.prefix(head, "a", signal());
    await source.prefix(head, "a", signal());

    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("caches apart from content", async () => {
    const fetchFn = vi.fn(async () => new Response("x"));
    const source = createPrDataSource(fetchFn);

    await source.content(head, "a", signal());
    await source.prefix(head, "a", signal());
    await source.prefix(head, "b", signal());
    await source.content(head, "b", signal());

    expect(fetchFn).toHaveBeenCalledTimes(4);
  });
});

describe("a head whose page shows its repository public", () => {
  const head = { ...pr7, headSha: shaA, isPublic: true } as const;
  const direct = `https://raw.githubusercontent.com/o/r/${shaA}/src/my%20file.rs`;
  const viaGitHub = `https://github.com/o/r/raw/${shaA}/src/my%20file.rs`;
  const range = { Range: `bytes=0-${PREFIX_BYTES - 1}` };

  it("reads a file straight from raw.githubusercontent.com without cookies, encoding each segment", async () => {
    const fetchFn = okFetch("fn main() {}");
    const s = signal();

    const result = await createPrDataSource(fetchFn).content(head, "src/my file.rs", s);

    expect(fetchFn).toHaveBeenCalledExactlyOnceWith(direct, { credentials: "omit", signal: s });
    expect(result).toEqual({ ok: true, text: "fn main() {}", blob: mainBlob });
  });

  it("reads a prefix straight from raw.githubusercontent.com without cookies", async () => {
    const fetchFn = okFetch("// @generated");
    const s = signal();

    const result = await createPrDataSource(fetchFn).prefix(head, "src/my file.rs", s);

    expect(fetchFn).toHaveBeenCalledExactlyOnceWith(direct, {
      credentials: "omit",
      signal: s,
      headers: range,
    });
    expect(result).toEqual({ ok: true, text: "// @generated" });
  });

  it.each([
    { read: "content", init: { credentials: "include" }, answer: { text: "x", blob: xBlob } },
    { read: "prefix", init: { credentials: "include", headers: range }, answer: { text: "x" } },
  ] as const)(
    "reads $read through github.com with cookies when raw.githubusercontent.com answers 404",
    async ({ read, init, answer }) => {
      const fetchFn = routedFetch({
        [direct]: async () => new Response("", { status: 404 }),
        [viaGitHub]: async () => new Response("x"),
      });
      const s = signal();

      const result = await createPrDataSource(fetchFn)[read](head, "src/my file.rs", s);

      expect(fetchFn.mock.calls.map(([url]) => String(url))).toEqual([direct, viaGitHub]);
      expect(fetchFn).toHaveBeenLastCalledWith(viaGitHub, { ...init, signal: s });
      expect(result).toEqual({ ok: true, ...answer });
    },
  );

  const reads = ["content", "prefix"] as const;
  const refusals = [
    { status: "a 429", respond: () => new Response("", { status: 429 }), problem: "rate-limited" },
    {
      status: "a 403 with retry-after",
      respond: () => new Response("", { status: 403, headers: { "retry-after": "60" } }),
      problem: "rate-limited",
    },
    {
      status: "a plain 403",
      respond: () => new Response("", { status: 403 }),
      problem: "no-access",
    },
  ] as const;

  it.each(reads.flatMap((read) => refusals.map((refusal) => ({ read, ...refusal }))))(
    "reports $status to a direct $read read without reading through github.com",
    async ({ read, respond, problem }) => {
      const fetchFn = routedFetch({
        [direct]: async () => respond(),
        [viaGitHub]: async () => new Response("x"),
      });

      const result = await createPrDataSource(fetchFn)[read](head, "src/my file.rs", signal());

      expect(fetchFn).toHaveBeenCalledOnce();
      expect(result).toEqual({ ok: false, problem });
    },
  );

  it.each(reads)(
    "reports a direct %s read's network error without reading through github.com",
    async (read) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      onTestFinished(() => warn.mockRestore());
      const fetchFn = routedFetch({
        [direct]: async () => {
          throw new TypeError("Failed to fetch");
        },
        [viaGitHub]: async () => new Response("x"),
      });

      const result = await createPrDataSource(fetchFn)[read](head, "src/my file.rs", signal());

      expect(fetchFn).toHaveBeenCalledOnce();
      expect(result).toEqual({ ok: false, problem: "failed" });
    },
  );
});

describe("headAndFiles", () => {
  it("looks up the head on the PR page while fetching the diff", async () => {
    const { release, held } = heldResponses();
    const fetchFn = routedFetch({ [pageUrl]: held(pageFor(7)), [diffUrl]: held(diff) });
    const s = signal();

    const pending = createPrDataSource(fetchFn).headAndFiles(pr7, s);
    await vi.waitFor(() => expect(release).toHaveLength(2));

    expect(fetchFn).toHaveBeenCalledWith(pageUrl, { credentials: "include", signal: s });
    expect(fetchFn).toHaveBeenCalledWith(diffUrl, { credentials: "include", signal: s });

    for (const go of release) go();

    expect(await pending).toEqual({
      ok: true,
      headSha: shaA,
      files: [
        {
          kind: "text",
          path: "src/a.rs",
          status: "modified",
          patch: "@@ -1 +1 @@\n-old\n+new",
          headBlob: "2222222",
        },
      ],
    });
  });

  it.each([
    ["names another PR", pageFor(8)],
    ["has no embedded data", "<html></html>"],
  ])("fails when the page %s", async (_, page) => {
    expect(await createPrDataSource(prRoutes(page)).headAndFiles(pr7, signal())).toEqual({
      ok: false,
      problem: "failed",
    });
  });

  it("caches nothing when the head lookup fails", async () => {
    const fetchFn = prRoutes("<html></html>");
    const source = createPrDataSource(fetchFn);

    await source.headAndFiles(pr7, signal());
    await source.files({ ...pr7, headSha: shaA }, signal());

    expect(diffCalls(fetchFn)).toBe(2);
  });

  it("reports the diff's problem when the head resolves", async () => {
    const fetchFn = routedFetch({
      [pageUrl]: async () => new Response(pageFor(7)),
      [diffUrl]: async () => new Response("", { status: 404 }),
    });
    expect(await createPrDataSource(fetchFn).headAndFiles(pr7, signal())).toEqual({
      ok: false,
      problem: "no-access",
    });
  });

  it("files the diff under the head it looked up", async () => {
    const fetchFn = prRoutes();
    const source = createPrDataSource(fetchFn);

    await source.headAndFiles(pr7, signal());
    await source.files({ ...pr7, headSha: shaA }, signal());

    expect(diffCalls(fetchFn)).toBe(1);

    await source.files({ ...pr7, headSha: shaB }, signal());

    expect(diffCalls(fetchFn)).toBe(2);
  });

  it("reuses a cached diff once the page confirms its head", async () => {
    const fetchFn = prRoutes();
    const source = createPrDataSource(fetchFn);

    const cached = await source.files({ ...pr7, headSha: shaA }, signal());
    fetchFn.mockClear();
    const result = await source.headAndFiles(pr7, signal());

    expect(fetchFn.mock.calls.map(([u]) => String(u))).toEqual([pageUrl]);
    expect(result).toEqual({ ...cached, headSha: shaA });
  });

  it("replaces another head's diff when the page names a new head", async () => {
    const fetchFn = prRoutes(pageFor(7, shaB));
    const source = createPrDataSource(fetchFn);

    await source.files({ ...pr7, headSha: shaA }, signal());
    const result = await source.headAndFiles(pr7, signal());

    expect(result).toMatchObject({ ok: true, headSha: shaB });
    expect(diffCalls(fetchFn)).toBe(2);

    await source.files({ ...pr7, headSha: shaA }, signal());

    expect(diffCalls(fetchFn)).toBe(3);
  });

  it("fetches the page on every request", async () => {
    const fetchFn = prRoutes();
    const source = createPrDataSource(fetchFn);

    await source.headAndFiles(pr7, signal());
    await source.headAndFiles(pr7, signal());

    expect(fetchFn.mock.calls.filter(([u]) => String(u) === pageUrl)).toHaveLength(2);
    expect(diffCalls(fetchFn)).toBe(1);
  });
});
