/**
 * The user's preferences, each a typed item in extension storage. Keys and values persist across
 * updates: change one only through the item's `version` and `migrations`. `fallback` stands in
 * only for a missing value: a stored value of the wrong shape reads back as is, so read it as
 * `unknown` and narrow it.
 */

import { storage } from "wxt/utils/storage";
import type { ReviewedCommits } from "./commit-guide";
import type { WhatsNewState } from "./whats-new";

/** The edge the sidebar docks on. */
export type Side = "left" | "right";

/**
 * The side the user last docked the sidebar on; Chrome sync carries it to their other computers
 * when on.
 */
export const sidebarSide = storage.defineItem<Side>("sync:sidebarSide", { fallback: "right" });

/**
 * Which view every diffstat on the page shows, the header's and each file header's: a pill per
 * section, or GitHub's total.
 */
export type DiffstatView = "breakout" | "total";

/**
 * The view the user last switched the diffstat to; Chrome sync carries it to their other
 * computers when on.
 */
export const diffstatView = storage.defineItem<DiffstatView>("sync:diffstatView", {
  fallback: "breakout",
});

/** Which view a commit page's message opens on: rendered as Markdown, or GitHub's own box. */
export type CommitMessageView = "rendered" | "plaintext";
/**
 * The view the user last switched a commit's message to; Chrome sync carries it to their other
 * computers when on.
 */
export const commitMessageView = storage.defineItem<CommitMessageView>("sync:commitMessageView", {
  fallback: "rendered",
});

/**
 * The width, in pixels, the user last set a commit message's column to; kept on this computer
 * only, since it fits this computer's screen.
 */
export const commitColumnWidth = storage.defineItem<number>("local:commitColumnWidth", {
  fallback: 320,
});

/**
 * Whether the user last left the Conversation panel pinned beside Files changed; Chrome sync
 * carries it to their other computers when on.
 */
export const conversationPinned = storage.defineItem<boolean>("sync:conversationPinned", {
  fallback: false,
});

/**
 * Whether the user last left the Conversation panel open; Chrome sync carries it with
 * `conversationPinned`.
 */
export const conversationOpen = storage.defineItem<boolean>("sync:conversationOpen", {
  fallback: false,
});

/**
 * The width, in pixels, the user last set the Conversation panel to, pinned or over the page; kept
 * on this computer only, since it fits this computer's screen.
 */
export const conversationWidth = storage.defineItem<number>("local:conversationWidth", {
  fallback: 560,
});

/**
 * The width, in pixels, the user last set the narrow layout's file tree overlay to; kept on this
 * computer only, since it fits this computer's screen.
 */
export const filesOverlayWidth = storage.defineItem<number>("local:filesOverlayWidth", {
  // Primer's Dialog width, so the overlay opens as GitHub draws it until resized.
  fallback: 640,
});

/**
 * Whether the user last left a commit's message hidden, on every commit; Chrome sync carries it to
 * their other computers when on.
 */
export const commitMessageHidden = storage.defineItem<boolean>("sync:commitMessageHidden", {
  fallback: false,
});

/**
 * Whether the user last left Structural mode on; Chrome sync carries it to their other computers
 * when on.
 */
export const structuralMode = storage.defineItem<boolean>("sync:structuralMode", {
  fallback: false,
});

/**
 * Whether the user last left Commit guide on, which shows a pull request's changes one commit at a
 * time; Chrome sync carries it to their other computers when on.
 */
export const commitGuide = storage.defineItem<boolean>("sync:commitGuide", { fallback: false });

/**
 * Whether the user has opened Commit guide's introduction or turned the guide on, after which its
 * "New" badge is a question mark; browser sync carries it to their other browsers when on.
 */
export const commitGuideIntroSeen = storage.defineItem<boolean>("sync:commitGuideIntroSeen", {
  fallback: false,
});

/**
 * The commits the user marked reviewed in Commit guide, by pull request, the last reviewed first;
 * kept on this computer only, since they outgrow what Chrome sync holds.
 */
export const reviewedCommits = storage.defineItem<readonly ReviewedCommits[]>(
  "local:reviewedCommits",
  { fallback: [] },
);

/**
 * Whether the user last left diffs wrapping long lines; Chrome sync carries it to their other
 * computers when on.
 */
export const wrapLines = storage.defineItem<boolean>("sync:wrapLines", { fallback: true });

/**
 * Whether the user turned on clicking anywhere on a diff line to comment; Chrome sync carries it
 * to their other computers when on.
 */
export const clickToComment = storage.defineItem<boolean>("sync:clickToComment", {
  fallback: false,
});

/**
 * Whether the user turned on marking a file Viewed when they collapse it; Chrome sync carries it
 * to their other computers when on.
 */
export const markViewedOnCollapse = storage.defineItem<boolean>("sync:markViewedOnCollapse", {
  fallback: false,
});

/** A retired key a released version wrote: the commits whose message the user hid, one by one. */
export const RETIRED_HIDDEN_COMMITS = "local:hiddenCommitMessages";

/**
 * Whether the user dismissed the notice on GitHub's classic Files changed page; kept on this
 * computer only.
 */
export const classicNoticeDismissed = storage.defineItem<boolean>("local:classicNoticeDismissed", {
  fallback: false,
});

/** Whether the user dismissed the popup announcing Structural diffs; kept on this computer only. */
export const structuralIntroDismissed = storage.defineItem<boolean>(
  "local:structuralIntroDismissed",
  { fallback: false },
);

/** Whether the user dismissed the onboarding; browser sync carries it to their other browsers when on. */
export const onboarded = storage.defineItem<boolean>("sync:onboarded", { fallback: false });

/**
 * Whether this computer installed gh-prism with the onboarding in it, so an update can tell a new
 * user from one who had gh-prism before it; kept on this computer only.
 */
export const installedWithOnboarding = storage.defineItem<boolean>(
  "local:installedWithOnboarding",
  { fallback: false },
);

/**
 * Which version's what's-new notes the user dismissed or first saw, and when; kept on this
 * computer only.
 */
export const whatsNewSeen = storage.defineItem<WhatsNewState>("local:whatsNewSeen", {
  fallback: {},
});
