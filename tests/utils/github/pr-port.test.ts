import { describe, expect, it, vi } from "vitest";
import { openPrData, type PrDataPort, servePrDataPort } from "../../../utils/github/pr-port";
import type { PrRef } from "../../../utils/github/pr-ref";
import { createPrDataSource } from "../../../utils/github/pr-source";
import type { StructuralChanges } from "../../../utils/structural/changes";
import { CACHED_SPANS, fileChanges } from "../../../utils/structural/file-changes";
import { structuralHost } from "../../../utils/structural/host";
import type { EngineRun } from "../../../utils/structural/request";
import { heldResponses, routedFetch } from "../../fixtures/fetch";

const sha = "a".repeat(40);
const pr: PrRef = { kind: "pr", owner: "o", repo: "r", number: 7 };
const page = `<script data-target="react-app.embeddedData">${JSON.stringify({
  payload: {
    pullRequestsLayoutRoute: {
      pullRequest: { number: 7, headSha: sha },
      repository: { ownerLogin: "o", name: "r" },
    },
  },
})}</script>`;
const diff =
  "diff --git a/src/engine.rs b/src/engine.rs\n--- a/src/engine.rs\n+++ b/src/engine.rs\n@@ -1 +1 @@\n-a\n+b\n";
const base = "https://github.com/o/r";
// What `git hash-object` prints for a file holding "fn main() {}".
const mainBlob = "e71fdf55421d043f171eba8c32329338498cad17";

type Side = PrDataPort & {
  messageListeners: ((m: unknown) => void)[];
  disconnectListeners: (() => void)[];
};

function side(): Side {
  const messageListeners: ((m: unknown) => void)[] = [];
  const disconnectListeners: (() => void)[] = [];

  return {
    messageListeners,
    disconnectListeners,
    postMessage() {},
    disconnect() {},
    onMessage: { addListener: (listener) => messageListeners.push(listener) },
    onDisconnect: { addListener: (listener) => disconnectListeners.push(listener) },
  };
}

/** Two linked ports: messages are JSON-cloned on a microtask; disconnect fires only the far side. */
function portPair(): [Side, Side] {
  const a = side();
  const b = side();

  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    from.postMessage = (message) => {
      const copy = JSON.parse(JSON.stringify(message));
      queueMicrotask(() => {
        for (const listener of to.messageListeners) listener(copy);
      });
    };

    from.disconnect = () => {
      for (const listener of to.disconnectListeners) listener();
    };
  }

  return [a, b];
}

const okRoutes = () => ({
  [`${base}/pull/7`]: async () => new Response(page),
  [`${base}/pull/7.diff`]: async () => new Response(diff),
  [`${base}/raw/${sha}/src/engine.rs`]: async () => new Response("fn main() {}"),
});

const changes: StructuralChanges = {
  old: [{ line: 1, startCol: 10, endCol: 11 }],
  new: [{ line: 1, startCol: 10, endCol: 11 }],
};
const answersOk: EngineRun = async () => ({ ok: true, changes });

function harness(
  fetchFn: typeof fetch,
  wrapServer: (s: Side) => Side = (s) => s,
  run: EngineRun = answersOk,
) {
  const source = createPrDataSource(fetchFn);
  const structural = fileChanges({ source, run, cachedSpans: CACHED_SPANS });
  const servers: Side[] = [];
  const connect = vi.fn(() => {
    const [client, server] = portPair();
    servers.push(server);
    servePrDataPort(wrapServer(server), source, structural);
    return client;
  });
  return { connect, servers };
}

const tsDiff =
  "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n";
const commit = { kind: "commit", owner: "o", repo: "r", headSha: sha } as const;
const tsRoutes = (diffUrl: string) => ({
  [`${base}/pull/7`]: async () => new Response(page),
  [diffUrl]: async () => new Response(tsDiff),
  [`${base}/raw/${sha}/src/a.ts`]: async () => new Response("const a = 2;\n"),
});

/** One raw server port over `fetchFn` and `run`, and the replies it posts. */
function served(fetchFn: typeof fetch, run: EngineRun = answersOk) {
  const [client, server] = portPair();
  const replies: unknown[] = [];
  client.messageListeners.push((m) => replies.push(m));
  const source = createPrDataSource(fetchFn);
  servePrDataPort(server, source, fileChanges({ source, run, cachedSpans: CACHED_SPANS }));
  return { client, server, replies };
}

const urls = (fetchFn: ReturnType<typeof routedFetch>) =>
  fetchFn.mock.calls.map(([u]) => String(u));

describe("openPrData", () => {
  it("uses the page's head SHA without fetching the PR page", async () => {
    const fetchFn = routedFetch(okRoutes());
    const { connect } = harness(fetchFn);
    const client = openPrData(connect, pr, sha);
    expect((await client.files()).ok).toBe(true);
    expect(await client.fileContent("src/engine.rs")).toEqual({
      ok: true,
      text: "fn main() {}",
      blob: mainBlob,
    });
    expect(urls(fetchFn)).toEqual([`${base}/pull/7.diff`, `${base}/raw/${sha}/src/engine.rs`]);
  });

  it("reads a commit at its own SHA without looking up a head", async () => {
    const fetchFn = routedFetch({
      [`${base}/commit/${sha}.diff`]: async () => new Response(diff),
      [`${base}/raw/${sha}/src/engine.rs`]: async () => new Response("fn main() {}"),
    });
    const client = openPrData(
      harness(fetchFn).connect,
      { kind: "commit", owner: "o", repo: "r", headSha: sha },
      undefined,
    );

    expect((await client.files()).ok).toBe(true);
    expect(await client.fileContent("src/engine.rs")).toEqual({
      ok: true,
      text: "fn main() {}",
      blob: mainBlob,
    });
    expect(urls(fetchFn)).toEqual([
      `${base}/commit/${sha}.diff`,
      `${base}/raw/${sha}/src/engine.rs`,
    ]);
  });

  it("reads a file's prefix at the head through the source's prefix", async () => {
    const fetchFn = routedFetch(okRoutes());
    const client = openPrData(harness(fetchFn).connect, pr, sha);

    expect(await client.filePrefix("src/engine.rs")).toEqual({ ok: true, text: "fn main() {}" });
    expect(fetchFn).toHaveBeenCalledWith(`${base}/raw/${sha}/src/engine.rs`, {
      credentials: "include",
      signal: expect.any(AbortSignal),
      headers: { Range: "bytes=0-4095" },
    });
  });

  it("reads a commit by an abbreviated SHA", async () => {
    const fetchFn = routedFetch({
      [`${base}/commit/abcdef1.diff`]: async () => new Response(diff),
    });
    const client = openPrData(
      harness(fetchFn).connect,
      { kind: "commit", owner: "o", repo: "r", headSha: "abcdef1" },
      undefined,
    );

    expect((await client.files()).ok).toBe(true);
  });

  it("resolves the head once for concurrent calls when the page has none", async () => {
    const fetchFn = routedFetch(okRoutes());
    const client = openPrData(harness(fetchFn).connect, pr, undefined);

    const [files, content] = await Promise.all([
      client.files(),
      client.fileContent("src/engine.rs"),
    ]);

    expect(files.ok && content.ok).toBe(true);
    expect(urls(fetchFn).filter((u) => u === `${base}/pull/7`)).toHaveLength(1);
    expect(urls(fetchFn)).toContain(`${base}/raw/${sha}/src/engine.rs`);
  });

  it("names the head it reads at, looking it up once when the page has none", async () => {
    const fetchFn = routedFetch(okRoutes());
    const client = openPrData(harness(fetchFn).connect, pr, undefined);
    expect(await client.files()).toMatchObject({ ok: true, headSha: sha });
    await client.fileContent("src/engine.rs");
    expect(urls(fetchFn).filter((u) => u === `${base}/pull/7`)).toHaveLength(1);
  });

  it("reports a failed head lookup and retries it on the next call", async () => {
    const fetchFn = routedFetch({
      [`${base}/pull/7`]: async () => new Response("", { status: 404 }),
    });
    const client = openPrData(harness(fetchFn).connect, pr, undefined);
    expect(await client.files()).toEqual({ ok: false, problem: "no-access" });
    await client.files();
    expect(urls(fetchFn).filter((u) => u === `${base}/pull/7`)).toHaveLength(2);
  });

  it("connects lazily on the first call", async () => {
    const { connect } = harness(routedFetch(okRoutes()));
    const client = openPrData(connect, pr, sha);
    expect(connect).not.toHaveBeenCalled();
    await client.files();
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("aborts in-flight fetches on close and posts nothing after", async () => {
    let seen: AbortSignal | undefined;
    const fetchFn = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return new Promise<Response>((_, reject) => {
        seen?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    });
    const { connect, servers } = harness(fetchFn);
    const client = openPrData(connect, pr, sha);

    void client.files();
    await vi.waitFor(() => expect(seen).toBeDefined());
    const post = vi.spyOn(servers[0] as Side, "postMessage");

    client.close();
    await new Promise((r) => setTimeout(r, 0));

    expect(seen?.aborted).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it("fails pending calls on a background disconnect and reconnects at the page head", async () => {
    const routes: Record<string, () => Promise<Response>> = {
      ...okRoutes(),
      [`${base}/pull/7.diff`]: () => new Promise(() => {}),
    };
    const fetchFn = routedFetch(routes);
    const { connect, servers } = harness(fetchFn);
    const client = openPrData(connect, pr, sha);

    const pending = client.files();
    await vi.waitFor(() => expect(urls(fetchFn)).toContain(`${base}/pull/7.diff`));

    servers[0]?.disconnect();

    expect(await pending).toEqual({ ok: false, problem: "failed" });
    expect((await client.fileContent("src/engine.rs")).ok).toBe(true);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(urls(fetchFn)).not.toContain(`${base}/pull/7`);
  });

  it("recovers the head and contents after a failed listing when the page has none", async () => {
    let diffFails = true;
    const fetchFn = routedFetch({
      ...okRoutes(),
      [`${base}/pull/7.diff`]: async () => {
        const status = diffFails ? 500 : 200;
        diffFails = false;
        return new Response(diff, { status });
      },
    });
    const client = openPrData(harness(fetchFn).connect, pr, undefined);

    expect(await client.files()).toEqual({ ok: false, problem: "failed" });
    expect((await client.fileContent("src/engine.rs")).ok).toBe(true);
    expect(await client.files()).toMatchObject({ ok: true, headSha: sha });
  });

  it("reports a throwing connect as failed", async () => {
    const client = openPrData(
      () => {
        throw new Error("Extension context invalidated.");
      },
      pr,
      sha,
    );

    expect(await client.files()).toEqual({ ok: false, problem: "failed" });
  });

  it("reports a throwing post as failed and reconnects on the next call", async () => {
    const fetchFn = routedFetch(okRoutes());
    const { connect: connectServed } = harness(fetchFn);

    let failFirstPort = true;
    const connect = vi.fn(() => {
      const port = connectServed();
      if (failFirstPort) {
        failFirstPort = false;
        port.postMessage = () => {
          throw new Error("Attempting to use a disconnected port object");
        };
      }
      return port;
    });

    const client = openPrData(connect, pr, sha);

    expect(await client.fileContent("src/engine.rs")).toEqual({ ok: false, problem: "failed" });
    expect((await client.fileContent("src/engine.rs")).ok).toBe(true);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("fetches the diff once for concurrent and repeated files calls", async () => {
    const fetchFn = routedFetch(okRoutes());
    const client = openPrData(harness(fetchFn).connect, pr, sha);
    await Promise.all([client.files(), client.files()]);
    await client.files();
    expect(urls(fetchFn)).toEqual([`${base}/pull/7.diff`]);
  });

  it("retries files after a problem", async () => {
    const fetchFn = routedFetch({});
    const client = openPrData(harness(fetchFn).connect, pr, sha);
    expect(await client.files()).toEqual({ ok: false, problem: "failed" });
    await client.files();
    expect(urls(fetchFn)).toEqual([`${base}/pull/7.diff`, `${base}/pull/7.diff`]);
  });

  it("reports a source error as failed", async () => {
    const source = {
      headAndFiles: vi.fn(),
      files: vi.fn(async () => {
        throw new Error("bug");
      }),
      content: vi.fn(),
      prefix: vi.fn(),
      commitSizes: vi.fn(),
    };

    const connect = () => {
      const [client, server] = portPair();
      servePrDataPort(server, source, vi.fn());
      return client;
    };

    const onUnhandled = vi.fn();
    process.on("unhandledRejection", onUnhandled);
    try {
      expect(await openPrData(connect, pr, sha).files()).toEqual({ ok: false, problem: "failed" });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("never settles or connects for a call made after close", async () => {
    const { connect } = harness(routedFetch(okRoutes()));
    const client = openPrData(connect, pr, sha);
    client.close();

    const settled = vi.fn();
    void client.files().then(settled);
    await new Promise((r) => setTimeout(r, 0));

    expect(settled).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it("reports too-large when the result cannot be posted", async () => {
    const { connect } = harness(routedFetch(okRoutes()), (server) => {
      const post = server.postMessage;
      let failNextPost = true;

      server.postMessage = (m) => {
        if (failNextPost) {
          failNextPost = false;
          throw new Error("Message length exceeded maximum allowed length.");
        }
        post(m);
      };

      return server;
    });

    expect(await openPrData(connect, pr, sha).files()).toEqual({ ok: false, problem: "too-large" });
  });

  it("requests the diff while the head lookup is still in flight when the page has none", async () => {
    const { release, held } = heldResponses();
    const fetchFn = routedFetch({
      [`${base}/pull/7`]: held(page),
      [`${base}/pull/7.diff`]: held(diff),
    });
    const client = openPrData(harness(fetchFn).connect, pr, undefined);

    const listed = client.files();
    await vi.waitFor(() =>
      expect(urls(fetchFn)).toEqual(
        expect.arrayContaining([`${base}/pull/7`, `${base}/pull/7.diff`]),
      ),
    );
    for (const go of release) go();

    expect((await listed).ok).toBe(true);
    expect(await client.files()).toMatchObject({ ok: true, headSha: sha });
    expect(urls(fetchFn)).toHaveLength(2);
  });
});

describe("commit sizes over the port", () => {
  const patch = `From ${sha} Mon Sep 17 00:00:00 2001\nSubject: [PATCH] a\n\n${diff}`;

  it("reads a pull request's from its patch", async () => {
    const fetchFn = routedFetch({ [`${base}/pull/7.patch`]: async () => new Response(patch) });
    const client = openPrData(harness(fetchFn).connect, pr, sha);

    expect(await client.commitSizes()).toEqual({
      ok: true,
      sizes: { [sha]: { files: 1, added: 1, removed: 1 } },
    });
  });

  it("asks nothing for a single commit, which has no list of its own", async () => {
    const { connect } = harness(routedFetch({}));

    expect(await openPrData(connect, commit, undefined).commitSizes()).toEqual({
      ok: false,
      problem: "failed",
    });
    expect(connect).not.toHaveBeenCalled();
  });
});

describe("servePrDataPort", () => {
  const head = { ...pr, headSha: sha };
  const repliesTo = async (message: unknown) => {
    const fetchFn = routedFetch(okRoutes());
    const [client, server] = portPair();
    const replies: unknown[] = [];
    client.messageListeners.push((m) => replies.push(m));
    const source = createPrDataSource(fetchFn);
    servePrDataPort(
      server,
      source,
      fileChanges({ source, run: answersOk, cachedSpans: CACHED_SPANS }),
    );

    client.postMessage(message);
    await new Promise((r) => setTimeout(r, 0));

    expect(fetchFn).not.toHaveBeenCalled();
    return replies;
  };

  it.each([
    ["a non-object", "hi"],
    ["a missing id", { request: { kind: "files", pr: head } }],
  ])("ignores %s without fetching", async (_, message) => {
    expect(await repliesTo(message)).toEqual([]);
  });

  it.each([
    ["an unknown kind", { id: 1, request: { kind: "nope", pr: head } }],
    ["a slash in owner", { id: 1, request: { kind: "files", pr: { ...head, owner: "a/b" } } }],
    ["a .. owner", { id: 1, request: { kind: "files", pr: { ...head, owner: ".." } } }],
    ["a . repo", { id: 1, request: { kind: "files", pr: { ...head, repo: "." } } }],
    ["a zero number", { id: 1, request: { kind: "files", pr: { ...head, number: 0 } } }],
    [
      "a diff of no kind",
      { id: 1, request: { kind: "files", pr: { owner: "o", repo: "r", headSha: sha } } },
    ],
    ["a short SHA", { id: 1, request: { kind: "files", pr: { ...head, headSha: "abc" } } }],
    [
      "a commit with a too-short SHA",
      {
        id: 1,
        request: {
          kind: "files",
          pr: { kind: "commit", owner: "o", repo: "r", headSha: "abcdef" },
        },
      },
    ],
    [
      "a commit with a non-hex SHA",
      {
        id: 1,
        request: { kind: "files", pr: { kind: "commit", owner: "o", repo: "r", headSha: "main" } },
      },
    ],
    [
      "a commit with a .. owner",
      {
        id: 1,
        request: { kind: "files", pr: { kind: "commit", owner: "..", repo: "r", headSha: sha } },
      },
    ],
    ["a .. path segment", { id: 1, request: { kind: "content", pr: head, path: "../x" } }],
    ["an empty path segment", { id: 1, request: { kind: "content", pr: head, path: "a//b" } }],
    ["a .. prefix path segment", { id: 1, request: { kind: "prefix", pr: head, path: "../x" } }],
    ["a structural ../x", { id: 1, request: { kind: "structural", pr: head, path: "../x" } }],
    ["a structural a/../b", { id: 1, request: { kind: "structural", pr: head, path: "a/../b" } }],
    ["a structural ./a", { id: 1, request: { kind: "structural", pr: head, path: "./a" } }],
    ["a structural a//b", { id: 1, request: { kind: "structural", pr: head, path: "a//b" } }],
    ["a structural /abs", { id: 1, request: { kind: "structural", pr: head, path: "/abs" } }],
    ["a structural non-string path", { id: 1, request: { kind: "structural", pr: head, path: 3 } }],
    [
      "a structural bad pr",
      { id: 1, request: { kind: "structural", pr: { ...head, number: 0 }, path: "a.ts" } },
    ],
    [
      "a structural commit with a non-hex SHA",
      {
        id: 1,
        request: { kind: "structural", pr: { ...commit, headSha: "main" }, path: "a.ts" },
      },
    ],
    [
      "a headAndFiles of a commit",
      {
        id: 1,
        request: {
          kind: "headAndFiles",
          pr: { kind: "commit", owner: "o", repo: "r", headSha: sha },
        },
      },
    ],
    [
      "a headAndFiles with a .. owner",
      { id: 1, request: { kind: "headAndFiles", pr: { ...pr, owner: ".." } } },
    ],
  ])("answers %s failed without fetching", async (_, message) => {
    expect(await repliesTo(message)).toEqual([{ id: 1, result: { ok: false, problem: "failed" } }]);
  });
});

describe("structural over the port", () => {
  const head = { ...pr, headSha: sha };
  const commitDiff = `${base}/commit/${sha}.diff`;
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it.each(["%2e%2e/x", "src/unlisted.ts"])(
    "answers an unlisted %s failed without reading its head",
    async (path) => {
      const fetchFn = routedFetch(tsRoutes(`${base}/pull/7.diff`));
      const { client, replies } = served(fetchFn);

      client.postMessage({ id: 1, request: { kind: "structural", pr: head, path } });
      await vi.waitFor(() => expect(replies).toHaveLength(1));

      expect(replies).toEqual([{ id: 1, result: { ok: false, problem: "failed" } }]);
      expect(urls(fetchFn).filter((u) => u.includes("/raw/"))).toEqual([]);
    },
  );

  it("answers a commit's request with its changes", async () => {
    const { client, replies } = served(routedFetch(tsRoutes(commitDiff)));

    client.postMessage({ id: 1, request: { kind: "structural", pr: commit, path: "src/a.ts" } });
    await vi.waitFor(() => expect(replies).toHaveLength(1));

    expect(replies).toEqual([{ id: 1, result: { ok: true, changes } }]);
  });

  it("reads a commit's changes through the client", async () => {
    const client = openPrData(
      harness(routedFetch(tsRoutes(commitDiff))).connect,
      commit,
      undefined,
    );

    expect(await client.structural("src/a.ts")).toEqual({ ok: true, changes });
  });

  it("resolves a PR's head before reading its changes", async () => {
    const fetchFn = routedFetch(tsRoutes(`${base}/pull/7.diff`));
    const client = openPrData(harness(fetchFn).connect, pr, undefined);

    expect(await client.structural("src/a.ts")).toEqual({ ok: true, changes });
    expect(urls(fetchFn)).toContain(`${base}/raw/${sha}/src/a.ts`);
  });

  it("aborts a running request when the port disconnects and posts nothing", async () => {
    let seen: AbortSignal | undefined;
    const { client, replies } = served(routedFetch(tsRoutes(commitDiff)), (_, signal) => {
      seen = signal;
      return new Promise(() => {});
    });

    client.postMessage({ id: 1, request: { kind: "structural", pr: commit, path: "src/a.ts" } });
    await vi.waitFor(() => expect(seen).toBeDefined());
    client.disconnect();
    await flush();

    expect(seen?.aborted).toBe(true);
    expect(replies).toEqual([]);
  });

  it("drops a queued request without running it when the port disconnects", async () => {
    const engine = vi.fn<EngineRun>(() => new Promise(() => {}));
    const run = structuralHost({ engine, pause: async () => {} });
    const twoFiles = tsDiff + tsDiff.replaceAll("a.ts", "b.ts");
    const { client } = served(
      routedFetch({
        [commitDiff]: async () => new Response(twoFiles),
        [`${base}/raw/${sha}/src/a.ts`]: async () => new Response("const a = 2;\n"),
        [`${base}/raw/${sha}/src/b.ts`]: async () => new Response("const a = 2;\n"),
      }),
      run,
    );

    client.postMessage({ id: 1, request: { kind: "structural", pr: commit, path: "src/a.ts" } });
    client.postMessage({ id: 2, request: { kind: "structural", pr: commit, path: "src/b.ts" } });
    await vi.waitFor(() => expect(engine).toHaveBeenCalledOnce());
    client.disconnect();
    await flush();

    expect(engine).toHaveBeenCalledOnce();
  });

  it("never settles a call made after close", async () => {
    const client = openPrData(
      harness(routedFetch(tsRoutes(commitDiff))).connect,
      commit,
      undefined,
    );
    client.close();

    const settled = vi.fn();
    void client.structural("src/a.ts").then(settled);
    await flush();

    expect(settled).not.toHaveBeenCalled();
  });
});

describe("a repository the page shows public", () => {
  const direct = (path: string) => `https://raw.githubusercontent.com/o/r/${sha}/${path}`;
  const publicPr = { ...pr, isPublic: true };

  it("reads a file's head straight from raw.githubusercontent.com", async () => {
    const fetchFn = routedFetch({
      ...okRoutes(),
      [direct("src/engine.rs")]: async () => new Response("fn main() {}"),
    });
    const client = openPrData(harness(fetchFn).connect, publicPr, sha);

    expect(await client.fileContent("src/engine.rs")).toEqual({
      ok: true,
      text: "fn main() {}",
      blob: mainBlob,
    });
    expect(urls(fetchFn)).toEqual([direct("src/engine.rs")]);
  });

  it("reads a file's prefix straight from raw.githubusercontent.com", async () => {
    const fetchFn = routedFetch({
      ...okRoutes(),
      [direct("src/engine.rs")]: async () => new Response("fn main() {}"),
    });
    const client = openPrData(harness(fetchFn).connect, publicPr, sha);

    expect(await client.filePrefix("src/engine.rs")).toEqual({ ok: true, text: "fn main() {}" });
    expect(urls(fetchFn)).toEqual([direct("src/engine.rs")]);
  });

  it("reads the head its structural changes compare straight from raw.githubusercontent.com", async () => {
    const fetchFn = routedFetch({
      ...tsRoutes(`${base}/pull/7.diff`),
      [direct("src/a.ts")]: async () => new Response("const a = 2;\n"),
    });
    const client = openPrData(harness(fetchFn).connect, publicPr, sha);

    expect(await client.structural("src/a.ts")).toEqual({ ok: true, changes });
    expect(urls(fetchFn)).toEqual([`${base}/pull/7.diff`, direct("src/a.ts")]);
  });

  it.each(["true", 1, {}, null])(
    "reads through github.com when the port's hint is %j rather than true",
    async (isPublic) => {
      const fetchFn = routedFetch({
        ...okRoutes(),
        [direct("src/engine.rs")]: async () => new Response("fn main() {}"),
      });
      const { client, replies } = served(fetchFn);

      client.postMessage({
        id: 1,
        request: { kind: "content", pr: { ...pr, headSha: sha, isPublic }, path: "src/engine.rs" },
      });
      await vi.waitFor(() => expect(replies).toHaveLength(1));

      expect(replies).toEqual([
        { id: 1, result: { ok: true, text: "fn main() {}", blob: mainBlob } },
      ]);
      expect(urls(fetchFn)).toEqual([`${base}/raw/${sha}/src/engine.rs`]);
    },
  );
});
