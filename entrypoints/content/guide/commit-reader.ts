/**
 * Reads the intent of the commit the guide opens. A read can start as the reader sets out for the
 * commit, before GitHub brings its page, and the visit there takes it over.
 */

import type { FilesRoute } from "@/utils/github/files-route";
import { type PrRef, shaNames } from "@/utils/github/pr-ref";
import type { PendingIntent } from "@/utils/intent/read";

/** Starts reading a route's intent, and stops once `until` aborts. */
export type ReadIntent = (route: FilesRoute, until: AbortSignal) => PendingIntent;

/** Reads the intent of a pull request's commits, each named by its SHA. */
export interface CommitReader {
  /** Starts reading the full SHA `to`, for the visit a trip goes to, until the trip is `over`. */
  startAhead(pr: PrRef, to: string, over: AbortSignal): void;
  /** Reads `commit` until `visit` aborts, taking over the read started ahead for it. */
  read(pr: PrRef, commit: string, visit: AbortSignal): PendingIntent;
}

export function commitReader(readIntent: ReadIntent): CommitReader {
  let ahead: { to: string; intent: PendingIntent; reading: AbortController } | undefined;
  const readCommit = ({ owner, repo }: PrRef, headSha: string, until: AbortSignal) =>
    readIntent({ diff: { kind: "commit", owner, repo, headSha }, commitFiltered: false }, until);

  return {
    startAhead(pr, to, over) {
      const reading = new AbortController();
      const started = { to, intent: readCommit(pr, to, reading.signal), reading };
      ahead = started;

      const stopUntaken = () => {
        if (ahead !== started) return;
        ahead = undefined;
        reading.abort();
      };
      over.addEventListener("abort", stopUntaken, { once: true });
    },
    read(pr, commit, visit) {
      if (!ahead || !shaNames(commit, ahead.to)) return readCommit(pr, commit, visit);

      const { intent, reading } = ahead;
      ahead = undefined;
      visit.addEventListener("abort", () => reading.abort(), { once: true });
      return intent;
    },
  };
}
