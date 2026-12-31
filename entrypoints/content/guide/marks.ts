import { keepReviewed, reviewedIn } from "@/utils/commit-guide";
import { reviewedCommits } from "@/utils/prefs";
import type { ReviewMarks } from "./review";

/** The reviewed commits as extension storage keeps them; one that won't read holds none. */
export function savedMarks(): ReviewMarks {
  // One save at a time, each from what is stored then, so none drops another's mark.
  let saving: Promise<void> = Promise.resolve();

  const save = async (pr: string, sha: string, reviewed: boolean) => {
    const saved: unknown = await reviewedCommits.getValue();
    const shas = new Set(reviewedIn(saved, pr));
    if (reviewed) shas.add(sha);
    else shas.delete(sha);
    await reviewedCommits.setValue(keepReviewed(saved, pr, shas));
  };

  return {
    read: (pr) =>
      reviewedCommits.getValue().then(
        (saved: unknown) => reviewedIn(saved, pr),
        (error: unknown) => {
          console.error("gh-prism: reading the reviewed commits failed", error);
          return new Set<string>();
        },
      ),
    mark(pr, sha, reviewed) {
      saving = saving
        .then(() => save(pr, sha, reviewed))
        .catch((error: unknown) =>
          console.error("gh-prism: saving a reviewed commit failed", error),
        );
      return saving;
    },
  };
}
