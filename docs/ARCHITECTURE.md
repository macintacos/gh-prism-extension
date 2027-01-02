# Architecture

*Audience: contributors and coding agents learning how gh-prism works before they change
it.*

gh-prism is a Chrome and Firefox extension built with WXT, a framework for browser
extensions. It has two parts, and a third in Chrome: a background script that fetches pull
request data and lets the Conversation panel frame a pull request's Conversation tab,
content scripts, and, in Chrome, an offscreen document that hosts the structural engine's
Worker. One content script reshapes GitHub's Files view and reads a pull request's code
owners and reviewers itself; the other dresses the Conversation panel's frame. The
background runs as a service worker in Chrome and as an event page in Firefox. Each
section below names the module behind its claims, so you can read the code next. Terms
such as visit, page, intent, and landing are defined in
[`CONTEXT.md`](../CONTEXT.md).

## Overview

The service worker in [`entrypoints/background.ts`](../entrypoints/background.ts) reads
diffs and file contents from github.com. When the page's `<head>` shows the repository
public, as `isPublicRepo` in [`files-page.ts`](../entrypoints/content/files-page.ts) reads
it, the content script says so with each read, and the worker reads a head file straight
from raw.githubusercontent.com without cookies, skipping github.com's redirect there. It
treats that word as a hint, not authorization: a direct read that answers 404 reads again
through github.com. It serves the results to content scripts over a long-lived message
port, defined in [`utils/github/pr-port.ts`](../utils/github/pr-port.ts). The same port
answers one file's structural changes, built in
[`utils/structural/file-changes.ts`](../utils/structural/file-changes.ts) from the cached
diff and head text, reading the diff once at a time and refusing a head past the engine's
text limit before it reaches the engine, cached in memory up to a span bound, and
cancelled when the port closes. It also answers how much each of a pull request's commits
changes (§ The commit guide). Over a second port, defined in
[`utils/github/conversation-frame.ts`](../utils/github/conversation-frame.ts), it installs
a per-tab session rule that lets only the Conversation panel's frame load the pull
request's Conversation tab. In Firefox the rule can't require a github.com initiator,
because Firefox names none for a frame the content script loads. There it excludes
githubusercontent.com initiators instead, GitHub's sandbox frames, and the tab, the marked
URL, and the rule's lifetime bound it. Its lifetime ends when the port closes, which the
content script forces on `pagehide`. Removing it when the port closes is best effort: a
worker stopped while idle never hears the port close. Closing the tab removes it always,
and a leftover rule still matches only that tab's marked URL. Whenever the extension is
installed, updated, or reloaded in development, it drops retired storage keys but keeps
the intent cache, which a build answers only under its own rules' fingerprint, and on a
fresh install it marks the installed version's what's-new notes and the Structural popup
dismissed. On install it also marks this browser's install as one the onboarding greets;
on an update without that mark it stores the onboarding as dismissed, since that user had
gh-prism before the onboarding shipped. A dev build applies `mise run dev`'s onboarding
flag on install, reload, and browser start.

The structural diff engine runs in a dedicated Worker, off the background's thread, so a
long parse never delays port traffic. The Worker's script is
[`entrypoints/structural-engine.ts`](../entrypoints/structural-engine.ts); it is a
separate file because the background builds as one file, so bundling the engine into it
would parse the engine at every start. So only the engine script may import `runner.ts`,
and modules the background reaches import the engine and the runner as types only, which
[`tests/utils/structural/bundle-boundary.test.ts`](../tests/utils/structural/bundle-boundary.test.ts)
checks.

[`utils/structural/engine-thread.ts`](../utils/structural/engine-thread.ts) gives the host
an `EngineRun` that starts nothing until the first request. Firefox's event page owns the
Worker itself, through
[`utils/structural/engine-worker.ts`](../utils/structural/engine-worker.ts). Chrome's
service worker cannot construct a Worker, so, on the first request, it creates an
offscreen document,
[`entrypoints/structural-offscreen/`](../entrypoints/structural-offscreen/main.ts), which
owns the Worker; that makes the offscreen document a third part, in Chrome only, and is
why Chrome's manifest asks for the `offscreen` permission. The service worker relays each
request with `runtime.sendMessage`
([`utils/structural/offscreen.ts`](../utils/structural/offscreen.ts)) rather than a port,
whose `runtime.onConnect` listener the service worker would register at every start; the
message's response carries the result, so the service worker needs no listener. The
service worker checks that the document exists before every request, because the document
closes itself after 30 seconds without one. Overlapping requests share one existence check
and creation, and a request that finds the document just closed is retried once.

[`utils/structural/runner.ts`](../utils/structural/runner.ts)
compiles the tree-sitter runtime and each grammar on first use, only from the packaged
`structural/*.wasm` files, which is why the manifest's `extension_pages` policy carries
`'wasm-unsafe-eval'`. [`utils/structural/host.ts`](../utils/structural/host.ts) runs one
request at a time and drops a queued request whose port closed; its yield before each
request still lets queued intent reads go first, but no longer guards against engine work,
which now runs on the Worker's thread. Nothing is evicted or persisted: in Firefox an idle
event page discards its Worker, and in Chrome the idle offscreen document closes and takes
its Worker with it, so the engine and its grammars go, and the next request rebuilds them.
The background builds the host on the first `structural` request, which a content script
sends only while Structural mode is on.

[`utils/structural/tokens.ts`](../utils/structural/tokens.ts) turns each parse into the
tokens the engine compares: one per leaf, and one per word of running text, split by
[`utils/structural/words.ts`](../utils/structural/words.ts). Running text is a comment, a
string's text, JSX or HTML text, a YAML scalar, and all Markdown text, so a re-wrapped
comment or a reflowed Markdown paragraph changes no token. Markdown's text is its prose, a
table cell, an HTML block, a link reference definition's parts, a fenced or indented code
block, and front matter. All of it ignores spacing, so a padded table keeps its words, and
a delimiter row's dashes are no tokens. A line of code or front matter keeps its depth on
its first word, so moving it into or out of a block is a change. When the depth is all
that differs, the engine marks the indent columns the line gained or lost, not the word. A
grammar joins by naming its node kinds in two tables atop `tokens.ts`: comment kinds in
`COMMENT_TYPES`, and other text kinds in `TEXT_SPACING` with how their spacing counts. The
`*` that leads a block comment's later line, and the marker of a line comment that
continues another, are layout tokens. The diff skips them, and the engine reports one as
changed only when the rest of its line did, so a new comment's lines reach the painter
changed in full. A marker that opens a comment on one side and continues one on the other,
as when the comment gains or loses a line above, counts as unchanged. A parse with errors
still gives every non-blank character a token and is compared like any other: a grammar
that trails its language, as tree-sitter-go does on Go 1.26's `new(expression)`, costs no
file its structural diff. Python, Markdown, and YAML are the exception: their tokens carry
a line's depth, which `keyedByIndentation` reads from the tree's brackets, so a parse with
errors there answers `unparsed`. A `.txt` file has no grammar and no parse:
[`utils/structural/plain-text.ts`](../utils/structural/plain-text.ts) names it, and the
engine compares its words alone.

[`utils/structural/named-values.ts`](../utils/structural/named-values.ts) runs before a
region's diff. It pairs a statement that holds a value with the other side's statement
that holds a name in its place, when an earlier statement there holds both: a value
extracted into a name, or a name inlined. The pair changes only the value and the name,
and each stretch between pairs is diffed alone.

A diff of unrelated code still pairs some tokens, such as a `}` or a shared name, each a
hole in a line's mark. [`utils/structural/chance.ts`](../utils/structural/chance.ts) drops
them, so a block replaced by unrelated code reaches the painter changed in full. A line is
replaced when the diff leaves it less than half its tokens, or half when it is all
punctuation. A line's main partner is the other side's line holding most of its paired
tokens, the earlier on a tie. A line not replaced that keeps a name (a word that is not a
keyword) vouches for its pairings with its main partner only. A run of paired tokens is
dropped when, on a replaced line of either side, changed runs at least as long as it sit
before and after it, unless its line on the other side vouches for it. Then a pairing is
dropped when either of its lines is replaced and the other does not vouch for it, counted
again round after round until a round drops none. Last, on the two lines of each pairing
left, the unpaired tokens just before and just after it pair where their keys are equal,
from the start of both, then from the end, so a line keeps the opening a stray pairing had
taken from it.

[`utils/structural/units.ts`](../utils/structural/units.ts) reads each parse for its
units: the syntax nodes that have their lines to themselves.
[`named-values.ts`](../utils/structural/named-values.ts) takes the innermost of them as
the statements it pairs. A `.txt` file has no units.

The content script in [`entrypoints/content/index.ts`](../entrypoints/content/index.ts)
runs on every github.com page at `document_start`, so its watcher is in place before
GitHub first renders the page. It cannot match only Files view URLs, because of GitHub's
soft navigation: GitHub swaps in a new page without loading a new document, so a script
matched to pull request URLs would never be injected when you click through to one.
Instead, it watches every page for a Files view to appear, for a pull request's header
tabs, where it shows the diffstat and, on Conversation, a code owner's files, and for a
pull request's classic page, where it opens a dialog instead.

That script runs in the top frame only, so the Conversation button and the sidebar don't
show inside the Conversation panel. A second content script,
[`entrypoints/conversation-frame.content.ts`](../entrypoints/conversation-frame.content.ts),
runs in every frame of a pull request URL at `document_start` and acts only in a sub-frame
whose URL carries the panel's `gh-prism-panel=1` marker. There,
[`conversation/frame.ts`](../entrypoints/content/conversation/frame.ts) hides GitHub's
site header, PR title bar, tab row, and site footer, and the overview's sticky title bar,
leaving 16px above the page's first content. It posts each link that leaves the
Conversation to the parent page to load, and relays an Escape GitHub didn't handle. It
also opens gh-prism's popup and code owner details dialog from a code-owner shield in the
frame's Reviewers list or beside a comment author, without the owner filter, which belongs
to the parent page, while the `codeOwners` setting, which the frame script follows on its
own, is on. The messages' shapes live in
[`conversation/frame-messages.ts`](../entrypoints/content/conversation/frame-messages.ts).

## Page kinds

[`entrypoints/content/files-page.ts`](../entrypoints/content/files-page.ts) is the one
script module that holds selectors into GitHub's Files view markup. Each kind of Files
view is a `PageKind`: a pull request's Files changed tab (`prPage`) and a commit's page
(`commitPage`). A `PageKind` lists where that page keeps its sidebar, native tree, diff
list, and diffstat, and how a row's link reveals its diff. A pull request's kind also
names the narrow layout's overlay copy of the sidebar, and a commit's kind names its
message box.

`findFilesPage` tries each entry of `PAGE_KINDS` in turn and returns the first whose
sidebar, native tree, and diffs are all present, passing over the overlay's copy. Callers
then ask `files-page.ts`'s helpers rather than branching on the kind, so a new page kind
is a new `PAGE_KINDS` entry.

[`utils/github/files-route.ts`](../utils/github/files-route.ts) reads the URL side: which
diff a pathname names, and whether a pull request's view is commit-filtered. It reads the
classic page's `/files` and `/commits/<sha>` too, which GitHub redirects to `/changes` and
`/changes/<sha>` wherever it shows the new page.

`findClassicPage` finds a pull request's classic page instead: GitHub's toolbar above the
diffs and the toolbar's review tools. `isSignedIn` reads whether GitHub served the page to
a signed-in viewer.

`readHeaderTabPr` reads which pull request a header tab (Conversation, Commits, or Checks)
belongs to, and `findHeaderPage` finds that tab's diffstat slot in the header.

## The visit lifecycle

[`entrypoints/content/visit/watch.ts`](../entrypoints/content/visit/watch.ts) follows
visits across GitHub's navigation. A visit is one stay on a Files view's pathname, or on
one pull request's header tabs, and a page is one render of its markup. GitHub may replace
the markup several times in one visit, so `watchFilesPages` reports each replacement as a
new page.

The watcher wakes on first load, on GitHub's `soft-nav:end` event, and on `popstate`. Each
wake starts a 10-second settle window. During that window a mutation observer checks
whether the page is still connected. Once the sidebar, native tree, or diffs container
(the diff list's parent) is disconnected, the watcher aborts that page and hands over the
replacement as a new page. A list swap inside the container is not a new page; `order.ts`
follows it. A pathname change aborts the whole visit. A hash change, which every file
click makes, is not a new visit. When the window ends on a Files view path with no markup
found, not even the classic page's, the watcher warns once and leaves GitHub's tree alone;
the next wake still starts a new settle window. `watchClassicPages` follows the classic
page the same way, through the same settle windows, and never warns. So does
`watchHeaderPages`, for a pull request's header tabs: its page is the header's counter
slot, and moving between one pull request's header tabs keeps the visit, so the mounted
counter stays without a new read. Leaving for Files changed, another pull request, or
anywhere else ends it. A classic visit shields review comment authors, and each of its
renders shows the classic notice.

```mermaid
stateDiagram-v2
    [*] --> Settling: load, soft-nav end, or popstate
    Settling --> Page: Files view markup found
    Page --> Page: within 10 s, sidebar, tree, or diffs container disconnected
    Page --> Settling: pathname changes, so the visit aborts
    Settling --> Missing: 10 s pass with no markup, new or classic
    Page --> Idle: 10 s pass, observer stops
    Idle --> Settling: next soft-nav end or popstate
    Missing --> Idle: warn once
```

[`entrypoints/content/visit/land.ts`](../entrypoints/content/visit/land.ts) runs on each
page. `showVisit` mounts the diffstat, the on-screen tracker, the Viewed tracker, a
`startableStructural` view, and a startable sidebar view that records each landing step
and the latest Viewed files. The Viewed tracker stays on the page's signal, so the visit's
Viewed record keeps up while the sidebar is off. The `showSidebar` it returns mounts the
sidebar sections, the diff order, and the j/k file keys until its signal aborts, replaying
those steps and the Viewed files into the group. The `startableStructural` view constructs
Structural mode (the structural painter and its per-file notices and loading line) only
once it is started, either at once when `showVisit` is given `structural`, which
`index.ts` gives only while Structural mode is on, or later through the `startStructural`
that `showVisit` returns. While its setting is on, the diffstat stands in for the header's
counter; on a Files view it also stands in for each mounted file header's counts
(`findFileDiffstat`) with that file's own breakout, and one switch flips the header and
every file header. It maps each header to its path from the native tree directly, since
`land`'s sections don't arrive while intent is pending. Then `land` passes the intent
read's steps to the views: pending while the read runs, and with an owner filter until the
code owners land too; progress as files are placed, landed with the result, and then each
file's section. Every view gets a step before any view gets the next. `land` owns the only
observer of the native tree, and it re-lists the sections after each change to the tree.
While a pull request's narrow layout has its "Files" overlay open, `land` also observes
the overlay's copy of the tree and lists from it, telling each view through `shownIn`
before it re-lists. One visit reads each intent once: `index.ts` wraps the read in
`shareIntent`, so every page of the visit joins the same read. A pull request's visit can
land two: the one without the commit guide, and the guide's, which can start before the
visit does (§ The commit guide). A header tab's visit reads intent the same way, and
`showHeaderTab` mounts only the diffstat on each of its pages. A visit to a pull request's
whole diff names that pull request to the diffstat, and the browser tab's `DiffstatChoice`
holds the breakout last landed for it. A later visit to the same pull request shows that
breakout while its own read runs, so moving between Files changed and a header tab never
flashes GitHub's total, and its own breakout replaces it once the read lands. A commit and
a commit filter save none. On the commit guide's open commit, the header still shows the
breakout held for the whole pull request, or GitHub's total when none is held, while the
file headers show the commit's own.

## Settings and the feature lifecycle

[`utils/settings.ts`](../utils/settings.ts) defines the settings the settings view shows.
Each is an on/off switch with a key, a default, a label, and an optional one-line
description, defined once with `defineSwitch` and listed in `SETTINGS` in the order the
view shows them. Each keeps its own item at `sync:<key>`, so a write never overwrites
another setting. Every switch defaults to on, so a new setting changes nothing for current
users. `settingValueOf` reads a stored value of any other shape, such as one another
gh-prism version synced, as the default, and nothing writes it back. The choices a
reviewer makes on the page itself, such as the sidebar's side or Wrap lines, stay
preferences in `utils/prefs.ts`.

The settings view is the popup gh-prism's toolbar icon opens, in
[`entrypoints/popup/`](../entrypoints/popup/): `index.html` is its page, `main.ts` its
entry, `settings-view.ts` draws it, and `popup.css` styles it. `mountSettingsView` takes
`SettingsViewOptions`: the settings, which of them is the master switch, and the
`browser.tabs.query` and `browser.tabs.reload` calls it makes. It reads every setting
before it draws, so each switch opens at its saved value. It draws the master switch in a
card of its own, the other switches in a list under a Features heading below it, and a
footer that links gh-prism's new-issue chooser. A flip writes through the setting's item
at once. If the write fails, the view reads the saved value back, shows it, and says so in
one sentence. While the master switch shows off, every other switch is `aria-disabled` at
its saved value, and a sentence in the master switch's card says gh-prism is off. A master
flip whose write landed queries the open `https://github.com/*` tabs and offers to reload
them. The host permission allows that query without the `tabs` permission. The sheet takes
Primer's published tokens from `@primer/primitives`, and the page's `<html>` sets
`data-color-mode="auto"` with `data-light-theme="light"` and `data-dark-theme="dark"`, so
the view follows the browser's light or dark preference.

The content script reads every setting in the same `Promise.all` as the saved preferences,
through `followSettings` in
[`entrypoints/content/live-settings.ts`](../entrypoints/content/live-settings.ts), so no
page draws before each setting is known. `followSettings` keeps each setting's
`LiveSetting` current through its item's `watch` until the content script ends. Storage
change events drive the watch in every open GitHub tab, so a change in the settings view
reaches them all, with no extra permission.

The master switch, `MASTER_SWITCH`, is `SETTINGS`' first entry. Both content scripts,
[`entrypoints/content/index.ts`](../entrypoints/content/index.ts) and
[`entrypoints/conversation-frame.content.ts`](../entrypoints/conversation-frame.content.ts),
read it with `readSetting` before anything else and return while it is off, so they draw,
bind, observe, and listen to nothing. Every stylesheet reaches the page through script, so
none does while it is off. It applies on a page's next load. While it is on,
`followSettings` follows it like any other setting, but nothing mounts through it.

A feature follows a setting by mounting through `mountWhileOn(setting, signal, mount)`,
with its entry from `main`'s `followSettings` result, where `signal` is the one the
feature already tears down on: its page's, its visit's, or, for a feature `land` feeds,
each landing's, as the diffstat's is. It mounts at once while the setting is on, and again
each time the setting turns on, for as long as `signal` lasts. Each mount's signal joins
`signal` with the setting's `whileOn`, so turning the setting off unmounts the feature the
way GitHub replacing its page does. Nothing else on the page hears the change: every other
feature keeps its nodes, and the page keeps its scroll position, open panels, and focus.

The Conversation panel follows its setting, `conversationPanel`, at two scopes. Per pull
request visit, `mountWhileOn(settings.conversationPanel, visit, …)` builds the panel under
the setting's signal, where `settings` is `followSettings`' result in `main`. Turning the
setting off tears the panel down: its sheet, listeners, Shift+\\, aside, and the room the
page gave the pinned column. Teardown leaves the saved open and pinned choice untouched,
so turning the setting on rebuilds the panel from the tab's `ConversationChoice` as the
reviewer left it. Per page, a second `mountWhileOn` mounts the button and
`followRightPanel`. It registers after the visit's, so on a turn-on it runs after the
panel is rebuilt and reads the new panel; the visit's mount clears the panel when it
unmounts, so a page mount that runs first finds none and shows no button.

`main` follows the file sidebar setting, `fileSidebar`, per page. While it is off, `main`
mounts no report link, owner section, sidebar group (`showSidebar`), or `dockSidebar`, so
GitHub's native tree shows where GitHub puts it and the diffs keep GitHub's order. An
address with `gh-prism-owner` lists every file with no wait, and keeps its parameter. The
diffstat and Structural mode stay. The what's-new block's first view waits until the
sidebar mounts (see § The what's-new block).

The diffstat follows its setting, `diffstat`, inside `showDiffstat`. `main` puts
`settings.diffstat` in the tab's `DiffstatOptions`, so every Files view, commit page, and
header tab gets it. Each landing `showDiffstat` shows mounts through `mountWhileOn` under
that landing's signal, so turning the setting off removes the stand-ins, their tips, and
their sheet, and GitHub's own counters show again. It gates per landing, not in `main`,
because `land` sends each step once: a view remounted on a turn-on would never hear a
landing again. Turning it on mounts the latest landing again, in the view the tab's
`DiffstatChoice` holds. While off, `landed` still updates the held breakout, and nothing
writes `diffstatView`.

Every code owner feature follows `codeOwners`, at the scope it already tears down on. Per
visit, the Files view's, header tabs', and classic page's `showReviewerFiles` mount
through it. Per page, so does the toolbar's `showPrOwnersButton`, on a mount of its own.
The owner section and `showVisit`'s `showOwners`, which draws the sidebar's shields and
narrows to the owner filter, mount through a `mountWhileOn` nested inside the
`fileSidebar` mount, so they show only while both settings are on. The Files view reads
the code owners and PR reviewers lazily through a per-visit memo in `main`, on the visit's
first use while the setting is on, under a signal that joins the visit's with the
setting's `whileOn`. Turning it off aborts those reads, and the next turn-on reads afresh.
The header tabs, classic page, and frame read on first need, under the mount's signal. So
while off, gh-prism sends no CODEOWNERS or team request, except a team read already sent,
which finishes and stays cached for the visit. The owner filter applies only while both
settings are on: otherwise the first landing doesn't wait for it, and an address with
`gh-prism-owner` lists every file and keeps its parameter. The Conversation panel's frame
script follows `codeOwners` on its own, through its own
`followSettings([CODE_OWNERS], …)`.

`main` follows the keycap hints setting, `keycapHints`, for the content script's life,
through `mountWhileOn(settings.keycapHints, ctx.signal, …)`: it outlives every page and
visit. While it is on, `showKeycaps` in
[`ui/keycap.ts`](../entrypoints/content/ui/keycap.ts) sets `data-gh-prism-keycaps` on
`<html>`. It follows `(hover: none) and (pointer: coarse)` through `matchMedia` and
removes the attribute while that matches. `ui/keycap.css` hides every keycap while
`<html>` lacks `data-gh-prism-keycaps`, in one rule. `side.css` gives the tree toggle end
padding for its keycap only while `<html>` has the attribute. A touch screen and the
setting off both remove the attribute, so they hide keycaps the same way and leave each
control at the same width. Every key and its `aria-keyshortcuts` stay, and so does each
tooltip.

## The Conversation panel

On a pull request's Files changed tab,
[`conversation/panel.ts`](../entrypoints/content/conversation/panel.ts) shows the pull
request's Conversation tab in a panel on the left edge. `index.ts` builds the panel per
visit, only for a pull request. On each page, `showConversationButton` puts its button
first in the toolbar row that `findFilesToolbar` in
[`files-page.ts`](../entrypoints/content/files-page.ts) finds. `shiftBackslashButton` in
[`ui/key-button.ts`](../entrypoints/content/ui/key-button.ts) builds the button, as it
builds the commit message's toggle. Its setting mounts and removes both, as § Settings and
the feature lifecycle describes.

For a viewer GitHub serves its pull request overview, the same URL loads the overview in
the Conversation tab's place. `prPageName` in `files-page.ts` reads which from the header
tab row's first tab when the panel is built, and the panel, its controls, its frame, its
failure sentence, and its button all take that page's name: Overview or Conversation.

The panel is one fixed `<aside>` appended to `<body>` and never moved, because moving or
re-creating an `<iframe>` reloads it. Its first open in a visit loads the frame in order:

1. It shows a skeleton, which appears only if the frame hasn't loaded 150 ms later.
2. It fetches the Conversation URL with gh-prism's `gh-prism-panel=1` marker, by `HEAD`,
   for GitHub's live Content-Security-Policy.
3. `allowConversationFrame` in
   [`utils/github/conversation-frame.ts`](../utils/github/conversation-frame.ts) sends the
   policy to the service worker over a port, which installs the tab's framing rule. The
   port stays open until the visit ends or the page hides. Firefox keeps a page that a
   full navigation left in its back-forward cache with its ports open, so the content
   script closes it on `pagehide`. The rule may still outlive it: the worker stops about
   30 s after its last event and then never hears the port close, so the rule stays until
   the tab closes or the tab's next open replaces it.
4. Once the top page has fired `load`, it sets the frame's `src` to the marked URL.

If the `HEAD` fails or carries no policy, the rule is refused, or the loaded frame's
`contentDocument` is `null`, the panel shows one sentence linking to the Conversation tab
instead. A refused load after a good one re-points the frame at the marked URL once; a
second refused load in a row shows that sentence.

No step holds the skeleton up for good. `unstalled` in `panel.ts` gives each one 30 s: a
`HEAD`, a rule, or a frame's first `load` that takes longer shows the sentence and logs
which step it was, and a top page whose own `load` takes longer is framed all the same.
Closing hides the panel and keeps the frame, so reopening is instant.

The content script creates the frame and sets its `src`, never a script in the page's main
world, whose `frame-src` would refuse it. It hears only messages from its own frame on
github.com. When the reader clicks a link in the frame that points away from the
Conversation, the frame posts its URL, and the panel clicks a temporary link to it in the
page, so GitHub's router can take it without a reload. A link to the same pull request,
such as a comment's permalink, only moves the frame's hash, so the panel stays put.

Two controls in the panel's header jump the frame to its merge box's checks and to its
sidebar of reviewers, labels, and projects. The frame is a same-origin page, so on each
load `panel.ts` reads its `contentDocument` directly, with no message relay. A
`MutationObserver` on that document and the frame window's `resize` keep each control
shown only while its section exists, and the sidebar's only while GitHub draws the sidebar
below the timeline rather than beside it. A click scrolls the frame's window, smoothly
unless the reader prefers reduced motion. `JUMP_TARGETS` in `panel.ts` holds each page's
targets: the overview opens on its merge box, so it gets only the sidebar's control, which
lands on its Reviewers section and shows while the sidebar sits below the main column.

Shift+\ toggles the panel as the toolbar button does, and the button shows the key as a
keycap. `panel.ts` listens for it on the document, in the capture phase, until the visit
aborts. `toggleKeyOf` in [`ui/toggle-keys.ts`](../entrypoints/content/ui/toggle-keys.ts)
reads the key: Shift held with `event.key === "|"`, because Shift+\ types `|` on US and UK
layouts, and `event.key === "\\"` without Shift for the tree key. It ignores a key typed
into a field, a key pressed with Alt, Ctrl, or Meta, and a held key's repeats.

A key pressed inside the frame never reaches the top page, so the frame relays `\` and
Shift+\ to it. It relays only a key whose event GitHub didn't `preventDefault`, and never
one typed into a field. The panel then dispatches the same keydown on the page, where the
panel's listener and the file tree's key take it.

That tree key is `\`, which `dockSidebar` in
[`sidebar/side.ts`](../entrypoints/content/sidebar/side.ts) binds on a pull request and a
commit alike. It clicks whichever of GitHub's tree toggles is shown: the regular one, or
the narrow layout's overlay toggle. The click runs the tree's glide and GitHub's handler,
as a reader's click does. gh-prism shows the key as its own keycap, a sibling of the
toggle, because a sibling moves and mutates nothing React renders. `side.css` anchors the
keycap over the toggle's end padding and gives it no pointer events. gh-prism also sets
`aria-keyshortcuts` on GitHub's toggles, an attribute React doesn't own.

These close the overlay:

- the toolbar button, its Shift+\, or the panel's ✕;
- Escape on the page, or an Escape the frame relays;
- a pointerdown outside the panel and its button.

The pin control in the panel's header pins it. Pinned, the panel stays put and sets
`data-gh-prism-conversation="pinned"` and `--gh-prism-conversation-width` on `<html>`, and
`panel.css` pads `<html>` by that width, so the whole page, GitHub's own layout included,
sits right of the panel whichever side the sidebar docks on. Only the toolbar button and ✕
close a pinned panel. Its right edge carries `columnSeparator` from `ui/column-width.ts`,
pinned or not, which sets the panel's one width, saved as `conversationWidth` in
[`utils/prefs.ts`](../utils/prefs.ts). Each mode holds that width to its own bound: the
column's what the window, less a classic scrollbar and GitHub's open right-hand panel
(Merge status and the panels its dropdown switches to), has past 1076px, where GitHub
undocks a pull request's tree (its 1012px query plus the diff viewer's 32px padding a
side), and the overlay's at the window less 48px. Only the column sets
`--gh-prism-conversation-width`, so the overlay never moves the page, and switching modes
redraws the width without saving it. On a window too narrow for that column, as
`fitsPinned` judges, the pin control hides and a pinned panel draws as the overlay; a
`resize` listener and a `ResizeObserver` on GitHub's right-hand panel switch between the
two, without a slide and without saving. A full load decides by the window alone whether a
panel left open and pinned opens; it then draws for the room beside an open right-hand
panel, narrowed or as the overlay, without focus. Pinning and unpinning only change
attributes and styles, never the frame. When the page's padding changes, `panel.ts`
animates it from its old width with the Web Animations API, timed to the panel's own slide
in `panel.css`, so the panel and the page move as one. A view transition would snapshot
the page and cross-fade it between two places, drawing GitHub's header and the diffs
twice.

The narrow layout's Files overlay, GitHub's own dialog, takes the same separator.
`dockSidebar` puts `columnSeparator` on the Files overlay's inner edge: its start when the
tree is docked right, its end when docked left. The separator is appended inside GitHub's
dialog, so Primer's focus trap reaches it. It sets `--gh-prism-files-overlay-width` on the
dialog, which `side.css` reads in an unlayered rule from 768px up, and the width is
re-applied on the window's `resize` while the Files overlay is open. The width holds
between 256px and the window less 64px, Primer's cap, and saves as `filesOverlayWidth` in
[`utils/prefs.ts`](../utils/prefs.ts).

A tab-wide `ConversationChoice` object carries whether the panel is open and pinned and
its width, so a soft navigation to another pull request's Files changed opens the new
one's panel without taking focus. `conversationPinned` and `conversationOpen` are saved
too, and a full load opens the panel only when it was left open and pinned and the window
fits the column.

## The classic page notice

[`entrypoints/content/classic/notice.ts`](../entrypoints/content/classic/notice.ts) runs
on each classic page. `showClassicNotice` opens a native modal `<dialog>` that says why
gh-prism isn't running there and how to get the new page: signed out, sign in; signed in,
turn on GitHub's New Files Changed Experience preview. Closing it any way, by its buttons,
Esc, or a click outside it, dismisses it. A **Why is gh-prism off?** button beside the
toolbar's review tools opens it again. `index.ts` reads the dismissal from
`classicNoticeDismissed` in [`utils/prefs.ts`](../utils/prefs.ts) before watching, shares
it across the tab's pages, and saves it on each close.

## The what's-new block

After an update, the sidebar opens with a collapsed what's-new block holding the installed
version's release notes, built by
[`entrypoints/content/sidebar/whats-new.ts`](../entrypoints/content/sidebar/whats-new.ts).
The release workflow passes the notes into the build as `WXT_RELEASE_NOTES`, so nothing is
fetched at runtime.
[`entrypoints/content/ui/markdown.ts`](../entrypoints/content/ui/markdown.ts) renders them
from a small Markdown subset as plain DOM, never HTML.
[`utils/whats-new.ts`](../utils/whats-new.ts) decides when the block shows: from the first
view of a version until the reviewer dismisses it or 3 days after that view. `index.ts`
reads `whatsNewSeen` from [`utils/prefs.ts`](../utils/prefs.ts) before the first render,
and watches it only if, at the tab's startup, the block can still show, since a dismissed
or expired version never shows again. A dismissal in one tab drops the block from the
others on their next page. On `runtime.onInstalled` with reason `install`,
[`entrypoints/background.ts`](../entrypoints/background.ts) marks the installed version
dismissed, so only an update shows the notes. While the onboarding veils the sidebar, the
block waits: `index.ts` asks for it only when it mounts the sidebar with no veil, so its
first view, and its 3 days, start on the first page, or the first time the sidebar turns
on, after the onboarding is dismissed and while the file sidebar setting is on.

## The onboarding

A new user's Files changed view, on a pull request or a commit, opens with the sidebar's
sections under a veil, built by
[`entrypoints/content/sidebar/onboarding.ts`](../entrypoints/content/sidebar/onboarding.ts):
the veil blurs the sections, makes them inert, and holds a short introduction and a button
that dismisses it. The diffs stay usable throughout.

The `sync:onboarded` item in [`utils/prefs.ts`](../utils/prefs.ts) holds the dismissal, so
browser sync carries it to the user's other browsers, best effort. The background sets it
on an update that lacks the local install mark, since that user had gh-prism before the
onboarding shipped; a fresh install sets the mark, so the veil keeps showing across
updates until the user dismisses it.

`index.ts` reads `onboarded` with the other prefs before the first render, so once the
background has settled the install rule, a tenured user's sidebar is never drawn veiled
and a new user's veil mounts with the sections, in the same task. A failed read counts as
dismissed: better to skip the introduction than to veil a tenured user's sections. On the
update that ships the onboarding, a content script that starts before the background's
write lands reads `false` and veils a tenured user's sections; only the watch below lifts
that veil. A tab that starts with the veil watches the item, and a dismissal in any tab,
or one sync delivers late, lifts the veils already drawn. While the veil shows, `j` and
`k` don't step through the files
([`entrypoints/content/diffs/file-keys.ts`](../entrypoints/content/diffs/file-keys.ts)),
and the what's-new block waits for the first page after the dismissal.

## The report link

`showReportLink` in
[`entrypoints/content/sidebar/report.ts`](../entrypoints/content/sidebar/report.ts) adds a
link after the docked file tree's filter-options button on each page. It opens a new issue
on gh-prism's repo with the **Report miscategorized file** form
([`.github/ISSUE_TEMPLATE/miscategorized.yml`](../.github/ISSUE_TEMPLATE/miscategorized.yml))
selected and the extension version prefilled. It prefills the diff's URL only when
`isPublicRepo` in [`files-page.ts`](../entrypoints/content/files-page.ts) confirms from
the page's `<head>` that the route's own repo is public; otherwise it leaves the URL out,
so a private diff's address never reaches a public issue.

## The commit message

On a commit's page, `showCommitMessage` in
[`entrypoints/content/commit/message-view.ts`](../entrypoints/content/commit/message-view.ts)
shows the commit message rendered as GitHub-flavored Markdown in place of GitHub's
monospace box. A message with only a subject line stays in GitHub's box, since rendering
it would change nothing a reader needs, and so does one past the renderer's length or
parse-cost caps, which `withinCaps` checks without parsing.

The message's place is held from the visit's start. `showCommitMessage` mounts its
container at once, hiding GitHub's box, with a pulsing skeleton in the body and
`aria-busy` set, so the column or the slot above the diffs is there from the page's first
frame and nothing moves when the rendering lands. It renders once the sidebar's sections
have landed, or a second has passed without them, and the browser is idle, through the
`afterSections` that [`index.ts`](../entrypoints/content/index.ts) passes, so the parse
never holds up the sidebar or the diffs. The rendering then takes the skeleton's place,
fading in on the motion scale's spatial row, or at once under reduced motion. When it
can't render, the container unmounts and GitHub's box shows again. GitHub's hydration
swaps the tree's list, which shows the visit's page again, so `index.ts` hands every show
in a visit one `CommitMessageVisit`: a later show reuses the visit's rendering at once,
keeps GitHub's box after a failure, and starts its skeleton as far along as the visit is,
so the loading state never starts over.

`renderCommitMessage` in
[`entrypoints/content/commit/message.ts`](../entrypoints/content/commit/message.ts) reads
the message's text from GitHub's box and writes each of GitHub's links in it as a
placeholder. It parses that text with micromark's GFM extension into an mdast tree (a
Markdown syntax tree), then builds plain DOM from the tree, never HTML, so raw HTML in a
message shows as text. Each placeholder becomes a clone of GitHub's link, so `#123`
references, mentions, and SHAs keep GitHub's `href`s and hovercards. Any other link keeps
its `href` only for an `https:`, `http:`, or `mailto:` URL, and an image renders as a
link, so no image loads. The first line becomes an `h1`, and the rest reflows like a
README. Trailers that close the message, such as `Closes #12` and `Signed-off-by: Ada`,
each keep a line of their own. They do so only when the last paragraph holds nothing else,
so prose with a line that starts with `Note:` still reflows. `message-view.css` steps
`markdown-body`'s headings down, so the title reads one step above the text and no heading
in the body outshouts it. A message over 50,000 characters, or nested deeper than 32
levels, stays in GitHub's box. So does a message whose paragraphs would cost too much to
parse: micromark's inline parse grows with a paragraph's length times its emphasis and
bracket delimiters, and with its length squared after an unclosed `[`.
`renderCommitMessage` estimates that cost per paragraph and refuses a message past a
budget, because a crafted message well under 50,000 characters would otherwise freeze the
page for seconds.

A conventional title leads with its type label. `parseConventionalTitle` in
[`entrypoints/content/commit/title-badge.ts`](../entrypoints/content/commit/title-badge.ts)
reads the prefix as Refined GitHub, a GitHub browser extension, reads it on a commits
list: one of eleven types in any case, an optional scope in parentheses, an optional `!`
for a breaking change, then a colon. A title with an unknown type, or with nothing after
the prefix, stays as written. `titleBadge` builds the label from GitHub's own `IssueLabel`
classes, which the commit page's sheets already style, and the scope in muted text.
`renderCommitMessage` puts them at the start of the `h1` and parses only the description
as Markdown.

A subject-only commit keeps GitHub's box, so `badgeSubject` in
[`entrypoints/content/commit/subject-badge.ts`](../entrypoints/content/commit/subject-badge.ts)
badges the title there. React owns that title, so `badgeSubject` leaves it in place,
hidden by `subject-badge.css`, and stands a copy led by the label in front of it. It
copies the title again whenever GitHub re-renders it, and removes the copy when the
visit's signal aborts. The copy's `title` holds GitHub's title as written, so a reader can
still read the prefix the label replaced. The plain-text view shows the message as
written.

A switch at the rendering's top-right corner flips between it and GitHub's box and saves
the pick as `commitMessageView` in [`utils/prefs.ts`](../utils/prefs.ts). `index.ts` reads
it before watching, as it does the sidebar side and the counter's view, and hands every
page the tab's one choice, so a commit opens in the view last picked. The message's
container mounts with its `data-view` already set, so a reader who picked GitHub's box
never sees the rendering first.

On a window with room for it, the view moves the message and its switch into
`aside.gh-prism-commit-column`, a sticky column it prepends to the flex row around the
sidebar that `findCommitColumnRow` finds. The column takes only what a window has past
1012px, so the diffs keep the room a pull request's docked layout gives them; a commit's
own tree docks down to 768px. The column takes the tree pane's geometry and sorts first by
`order`, wherever the pane is docked. The window stays the scroller, so GitHub's sticky
file headers and lazy diff loading are untouched; the message scrolls inside the column.
While the message is in the column, a hidden `span.gh-prism-commit-slot` stands just
before GitHub's box and hides it in the message's place, in both views. The column's
plaintext view shows `div.gh-prism-commit-message-plain` instead: copies of the box's
children, taken when the message mounts, laid out as the box is, as a flex column.

The switch sits in `div.gh-prism-commit-controls`, ahead of the title and the rest of the
message, so every line below the controls runs the message's full width. In the column,
the controls take a row of their own, and the message is inset 24px, as GitHub insets its
file tree and diffs. Above the diffs, they float beside the title's first line, and the
message keeps GitHub's box's 8px 12px inset.

The column is 320px wide until the reader resizes it. `columnSeparator` in
[`entrypoints/content/ui/column-width.ts`](../entrypoints/content/ui/column-width.ts),
which the pinned Conversation panel and the Files overlay share, builds a
`role="separator"` on the column's inner edge; each caller sizes its column in `onSize`.
The separator is styled by the `ui/column-width.css` partial, copying the Primer pane
divider on GitHub's file tree: dragging it, or its arrow keys at 3px a press, sets the
width, which saves as `commitColumnWidth` in [`utils/prefs.ts`](../utils/prefs.ts) and
carries to every commit in the tab. The width holds between Primer's 256px pane minimum
and what the window has past 1012px, so the column narrows with the window, and moves back
above the diffs once the window can't spare 256px, below 1268px. A `resize` listener
applies both, and a commit page with no row keeps the message above the diffs at any
width.

A toggle hides the message, column and all, and shows it again. `showMessageToggle` in
[`entrypoints/content/commit/message-toggle.ts`](../entrypoints/content/commit/message-toggle.ts)
puts it first in the toolbar row above the diffs, which `findFilesToolbar` finds, so it
stays on screen whether the message shows or not. It is named "Commit message" and carries
`aria-expanded`. Shift+\ moves focus to the toggle without a focus ring, then presses it.
`toggleKeyOf` in [`ui/toggle-keys.ts`](../entrypoints/content/ui/toggle-keys.ts) reads the
key, as it reads the Conversation panel's. Focus held inside the message moves to the
toggle as the message hides. While the message is hidden, only `span.gh-prism-commit-slot`
stands before GitHub's box, keeping the box hidden. Where gh-prism can't find the toolbar
row, it adds no toggle, and a commit hidden before shows its message.

`mountMessage` in `message-view.ts` moves the message with the Web Animations API. The
column slides off the row's start edge by its start margin, at its full width, so its text
never rewraps and the tree and the diffs move with its edge. Above the diffs, the message
folds its height shut, and GitHub's box folds with it in the plaintext view. Hiding takes
160 ms and showing 280 ms, the "State, closing" and Spatial rows of the motion scale in
[`design/tokens.md`](../design/tokens.md). The message stays mounted until its slide out
ends. A toggle pressed again before then reverses the running animation. Under reduced
motion the message takes its new state at once.

The pick holds for every commit, as GitHub's file tree's does: `index.ts` saves it as
`commitMessageHidden` in [`utils/prefs.ts`](../utils/prefs.ts). It reads it before
watching and keeps the tab's copy current, so a soft navigation to another commit opens as
the reader last left it. Another tab's pick shows on its next full load. The background
removes `local:hiddenCommitMessages`, the per-commit list a released version wrote, on
each install or update. A message that opens hidden renders nothing until the reader shows
it, and then renders at once.

gh-prism never edits GitHub's box: the view's sheet only hides it, and it shows again when
the reader switches to it above the diffs, when the visit aborts, or when gh-prism can't
render the message.

## A commit's Older and Newer links

On a commit's page, `showStepLinks` in
[`entrypoints/content/commit/step-links.ts`](../entrypoints/content/commit/step-links.ts)
adds **Older** and **Newer** links after the copy button in the card's row that names the
commit's parents and SHA, which `findCommitHeader` in
[`files-page.ts`](../entrypoints/content/files-page.ts) finds. That row shows wherever the
message is, in the column, above the diffs, or hidden. Both links mount with the page, so
they hold their place from its first frame. Each is a plain `<a>` inside GitHub's React
tree, so GitHub's router follows it as a soft navigation, and the next visit starts as any
other does. A link with nowhere to go is held off: it loses its `href` and stays in place,
greyed out, with `aria-disabled` and a tooltip saying why.

Older goes to the commit's first parent, read from the row's parent link with no request.
A root commit has none. Newer comes from `readNextCommit` in
[`utils/github/next-commit.ts`](../utils/github/next-commit.ts), which reads through
github.com with the viewer's session, in at most three requests and never paging:

1. GitHub's commit search for `parent:<sha>` in the repository, sorted by committer date.
   The earliest result is the next commit. Search covers only the default branch.
2. When search finds none, `/<owner>/<repo>/branch_commits/<sha>` lists the branches
   holding the commit, in GitHub's order. It names only the default branch when that
   branch holds the commit.
3. The first branch's commits list, its newest page only. The commit listed just above
   this one is the next. When this one is listed first, it is that branch's newest commit.
   When the page doesn't list it, Newer finds none. On the default branch, this step
   decides for a commit with no child yet, and for one whose child search hasn't indexed.

`index.ts` starts the read once per visit through the same `afterLanding` as the message's
render, which waits for the sidebar's sections, or a second, and then for the browser to
be idle. So the read never holds up the sidebar, the diffs, or the message. Until it
lands, Newer is held off, its tooltip reading "looking it up". A failed read logs one
warning and leaves Newer held off, reading "none found".

A commit can have several children, so Older then Newer could land on a different child
than the one the reader left. `index.ts` keeps a map for the tab: each commit page records
itself as the child of the parent its row names, and a visit to that parent takes Newer
from the map with no request. So Older then Newer returns to where the reader started, for
as long as the tab's content script runs; a full reload clears the map.

Shift+J follows Older and Shift+K follows Newer. Each link names its key in
`aria-keyshortcuts` and shows it as a keycap that GitHub's own `kbd` rule draws. `keycap`
in [`ui/keycap.ts`](../entrypoints/content/ui/keycap.ts) builds it, and the Conversation
button, the tree toggle, and the commit guide's buttons use it too. `showStepLinks`
listens for `keydown` on the document, in the capture phase as the `j` and `k` file keys
do, until the visit aborts. It clicks the link whose `aria-keyshortcuts` matches the key,
so GitHub's router follows it as it follows a click. It ignores a key pressed in a text
field, which `isEditable` in [`ui/dom.ts`](../entrypoints/content/ui/dom.ts) detects for
both the step links and the file keys. It also ignores a key pressed with Alt, Ctrl, or
Meta, a held key's repeats, a capital letter typed without Shift, and a held-off link. The
file keys compare `event.key` to lowercase `j` and `k`, so the two bindings never take the
same key.

## The commit guide

The commit guide shows a pull request's Files changed one commit at a time, oldest first.
GitHub already serves each commit's diffs at `/pull/<n>/changes/<sha>`, so the guide draws
rows around that page and moves the reader between those pages. It never moves or copies
GitHub's diffs, which is why comments, reviews, and drafts work as usual, and why the page
holds one commit's diffs however many commits there are.

[`guide/guide.ts`](../entrypoints/content/guide/guide.ts) decides on each visit whether
the guide shows. It shows while it is on and the URL names either:

- one commit, or
- every change, with no hash and no owner filter. A hash or an owner filter means the
  reader followed a link to a file, a comment, or an owner's files, so the guide stays out
  of the way.

On the every-change URL, the guide goes on to the next unreviewed commit, unless the
reader came by Back or Forward: then it lists every commit closed. Three things keep it
off a page while it is on:

- The reader pressed "See all changes". It stays off that pull request until they press
  the button again or reload the tab.
- The commit list can't be read. The page stays as GitHub's, with a notice that offers to
  try again.
- The list lacks the commit the URL names. The page stays as GitHub's, with a notice that
  says so.

`index.ts` passes each page of a pull request to `guide.ts` and gets back the intent the
page lands: the open commit's own, or, with no commit open or the guide off, the one the
page lands without the guide. Structural mode stays unavailable, as on any commit-filtered
page. The rest of `guide/` splits the work:

| Module | What it does |
| --- | --- |
| `tour.ts` | follows the reader on one page: opens, closes, and marks commits by click or key, and holds the open commit's row in place while GitHub swaps the diffs |
| `chapters.ts` | draws the commits as rows around the diffs |
| `stack.ts` | draws the commits around the sidebar's sections, pinned to the window's edges |
| `trip.ts` | moves between commits |
| `commit-reader.ts` | reads a commit's intent, from when a trip sets out for it |
| `review.ts` | holds one pull request's commits, sizes, and reviewed marks for the tab |
| `marks.ts` | saves the reviewed marks |
| `toolbar.ts` | draws the button, the progress, and the notice for why the guide can't show |
| `intro.ts` | draws the "New" badge or question mark, and the dialog it opens |
| `commit-text.ts`, `review-box.ts` | word a commit's title and size, and draw the Reviewed box, for the rows, the sidebar, and the dialog |

**In the sidebar.** The sidebar's own modules don't name the guide. `stack.ts` marks the
block that comes before the sections with `data-gh-prism-lead`, and `sections-view.ts`
keeps its notices and sections after any block so marked. The commits to come follow the
sections, in a second block pinned to the window's bottom edge. `stack.ts` also sets
`--gh-prism-list-inset-top` and `--gh-prism-list-inset-bottom` on the nav, the heights it
covers at the list's two ends, and `section-tree.ts` scrolls a file's row clear of them.

**Reading.** The content script reads the commit list as JSON from the pull request's
Commits tab, in one request
([`utils/github/pr-commits.ts`](../utils/github/pr-commits.ts)). A read that takes longer
than 10 seconds counts as failed, because the page hides its diffs while it waits. The
JSON names no parents, so gh-prism tells a merge commit by the title git or GitHub gives
it. The content script holds the list for the tab, and each later page shows it at once
and reads it again behind the page, to pick up a push. A read that finds the same commits
keeps the same array, because the rows are rebuilt for another one. Each commit's size
comes from the pull request's `.patch`, which the background streams and counts without
keeping it ([`utils/github/commit-sizes.ts`](../utils/github/commit-sizes.ts)). The tab
asks for it only after the first commit has landed, and asks again only after a push or a
failed read. A merge commit has no size, takes no Reviewed mark, and doesn't count toward
the progress.

**A trip.** A trip is the guide's move from the diffs on screen to a commit's, or to every
change's. GitHub can change the URL well before it swaps the diffs, and it can render the
page twice on the way. So a trip arrives only when the diffs it left are gone, and
placeholders stand in for them meanwhile. Until it arrives, Shift+R and the open commit's
Reviewed do nothing, because the reader hasn't seen the diffs yet. A trip ends early when
the reader:

- goes back to the commit whose diffs are still on screen, before the URL has changed. The
  guide shows those diffs at once, and has GitHub drop the move.
- leaves the pull request's Files changed, opens any page of it but the one the trip goes
  to, or presses Back or Forward. Once the URL has changed, that includes going back to
  the page the trip set out from with GitHub's own controls.
- turns the guide off. When the page isn't already showing every change, a new trip goes
  there.

While the guide shows, it treats a move between commits made with GitHub's own controls as
a trip too. While it is off, it leaves those moves alone. `trip.ts` follows a link in
`<body>`, outside GitHub's React app, because a link inside the app reloads the page. When
GitHub's router isn't ready within 5 seconds, as in a tab opened in the background, or the
trip hasn't arrived after 12, it loads the page outright.

A trip the guide sets out on to a commit starts reading that commit's intent at once,
because GitHub can take a second or more to bring the page. The visit there takes the read
over, and a trip that ends anywhere else stops it. When GitHub renders another page first,
the trip sets out once more and its read carries on. A trip back to the commit the visit
already reads starts no second read. The guide reads only where the reader is going, never
the commit after that. A finished read is kept in extension storage by the commit's SHA,
so a return to that commit downloads nothing, however long the reader took. While the
background runs, it also keeps in memory the diffs of the last four commits asked for in
each repository, for a read the reader left before it finished and for Structural mode on
a commit's own page, which needs the diff itself. With Structural mode on, a return to
that page after the background has stopped downloads the diff again.

**A press on the button.** A press on a toolbar GitHub hasn't hydrated yet replaces the
button before the release, so a mouse press fires no click. `guide.ts` builds one
`pressGuard` for each visit, and `toolbar.ts` wires the button and the introduction's
badge to it. The guard leaves touch alone, because a tap's click reaches the re-mounted
button.

**Remembering.** Browser sync carries the choice and whether the reader has seen the
introduction. While the sidebar's onboarding shows, the introduction's badge waits as a
question mark, so a new user meets one introduction at a time. The reviewed marks stay on
this computer in `local:reviewedCommits`, as SHAs for the last 100 pull requests reviewed,
because they outgrow what browser sync holds. A rebase gives commits new SHAs, so they
come back unreviewed.

**Cost.** gh-prism builds only the open commit's sections, and GitHub only its diffs. The
sidebar builds a row only for a commit it shows, and the browser skips rendering the rows
off screen (`content-visibility`), so a move costs as much with 250 commits as with 10.

## The owner section

`showOwnerSection` in
[`entrypoints/content/sidebar/owner-section.ts`](../entrypoints/content/sidebar/owner-section.ts)
adds an "Only files owned by…" group to GitHub's file-tree filter menu on each page of a
pull request, from the visit's code owners and PR reviewers (see § Code owners and
reviewers). GitHub renders that menu in a portal only while it is open, so
`followFilterMenu` in [`files-page.ts`](../entrypoints/content/files-page.ts) watches
`body` with an undebounced `MutationObserver`, like `followOverlay`, and reports each open
with a signal that aborts when it closes. It reports the menu again when GitHub replaces
its list or mounts its owned-by item into an open menu, so "Me" joins late. The section is
added again on every report, before the menu first paints, and not at all in a repository
without CODEOWNERS. `findFilterMenu` recognizes the menu only by its labelling button
inside the filter row and the groups, divider, and items the section copies; anything
else, and gh-prism leaves the menu alone.

The entries are copies of GitHub's own divider, group, and first item (`copyMenuDivider`,
`copyMenuGroup`, and `menuEntry`, all in `files-page.ts`), so Primer's hover, focus, and
checkmark stay native. "Me" stands in for GitHub's "Only files owned by you" rather than
moving it, since React owns that node: a pick on "Me" forwards a `.click()` to GitHub's
item, whose group the sheet hides as the section's next sibling. The hidden item also gets
the `disabled` attribute, because a hidden item traps Primer's arrow keys and its focus
zone skips only disabled ones. "Me" shows only when GitHub's item does. The reviewers are
`owningReviewers` in [`utils/github/code-owners.ts`](../utils/github/code-owners.ts):
those who own a changed file, directly or through a team they review for, leaving out your
own login. A reviewer stays after submitting a review, since `review_requests` lists
reviews as well as requests. A code owner the page's owner filter names who isn't among
them, as a code owner's filter icon can set, follows them, checked. Without the PR
reviewers the section offers "Me" alone; without the code owners it adds nothing.

A reviewer pick loads the page, through `withOwner` in
[`utils/github/files-route.ts`](../utils/github/files-route.ts), because the owner filter
reads its owner once per page. "Me" picked while a gh-prism owner is on loads
`withViewerOwner`'s URL for the same reason. Each entry closes the menu by dispatching
`Escape` on itself, since Primer neither picks nor closes for an item it didn't render.

## Intent and its cache

gh-prism lists each changed file in one of five sections, such as Implementation or Tests.
A file's path picks its section, unless a hunk rule claims some of its changed blocks for
Docs & Comments or Tests by what they change. The docstring rule moves a file whole when
every hunk is docstring-only. Otherwise an Implementation or Tests file keeps its
docstring-only hunks while a hunk stays in its path section as code, and any other file's
docstring-only hunks go to Docs & Comments as a share. GitHub's generated flag on the page
(`readGeneratedPaths` in [`utils/github/pr-ref.ts`](../utils/github/pr-ref.ts)), or a
generator's marker in a file's leading comment block (scanned by
[`utils/hunk-rules/generated.ts`](../utils/hunk-rules/generated.ts)), moves a file whole
to Generated. Intent is where these rules place a diff's files. It also counts, per file,
the changed lines the comment scan confirms are comments or docstrings in hunks that stay
in Implementation or Tests; a line only an unread head could confirm counts as code.
`intentFor` in [`utils/intent/read.ts`](../utils/intent/read.ts) finds it in three steps,
cheapest first:

1. **Pin or commit hit.** A pull request's diff pin, the base and head commits that the
   page's embedded data names, keys a cache entry. A commit named by its full SHA is keyed
   by a hash of that SHA and the page's generated flags, which a commit's own page can
   carry and a pull request's page never does for it. A hit returns without connecting to
   the service worker.
2. **Diff-key hit.** Otherwise it fetches the diff's file list and, unless a commit's full
   SHA already keys it, hashes the list with the head commit and the page's generated
   flags. A hit returns the cached intent and also stores it under the pin.
3. **Read.** Otherwise `readIntent` places every file, reading each file's head where a
   hunk rule needs it, at most 24 at once. A file the page flags generated lands in
   Generated unread, and on a pull request so does each file whose key its per-file store
   holds: that file lands as an earlier read placed it and counts toward progress at once.
   An added file's patch holds its whole head, so its head is built from the patch rather
   than read. A file read only for its marker gets a prefix of at most 4 KiB instead,
   through `PrDataSource.prefix` in
   [`utils/github/pr-source.ts`](../utils/github/pr-source.ts). It caches the result under
   the diff key and the pin, or under a full SHA's commit key alone, unless a rate limit
   or failure cut a file's read short, and on a pull request replaces its per-file store
   with every file the page doesn't flag generated whose diff names its head blob, or that
   changes no line, and whose reads all succeeded but for a head too large to send. A read
   that found a head at another commit than its diff caches nothing, as below.

A commit-filtered view skips all three and keeps path-only sections. The exception is the
commit guide, which reads its open commit's own intent (§ The commit guide).

```mermaid
flowchart TD
    start([intentFor]) --> filtered{commit-filtered?}
    filtered -- yes --> pathOnly[path-only sections]
    filtered -- no --> pin{pin or commit key hit in cache?}
    pin -- yes --> done([landed intent])
    pin -- no --> list[fetch file list, hash with head and generated flags unless a commit key exists]
    list --> key{hit under that key?}
    key -- yes --> done
    key -- no --> prRead{pull request?}
    prRead -- yes --> known[load its per-file store]
    known --> read[readIntent: place each file not yet known]
    prRead -- no --> read
    read --> stale{a head from another commit than the diff?}
    stale -- yes --> done
    stale -- no --> cache[cache under diff key and pin, or commit key alone, unless a read was cut short]
    cache --> prStore{pull request?}
    prStore -- yes --> store[store its files]
    store --> done
    prStore -- no --> done
```

A read line-scans each head it fetches, unless the visit's `IntentSources` supplies
`headOutline`, which it asks for each file's outline at the listed head SHA, the revision
the head text is read at. Then `headFromOutline` in
[`utils/hunk-rules/head-scan.ts`](../utils/hunk-rules/head-scan.ts) builds the head from
the `HeadOutline` that [`utils/structural/outline.ts`](../utils/structural/outline.ts)
makes from a parse, and the inline-test rule uses its `testBlocks`. A file with no outline
(`headOutline` resolves `undefined`, throws, or rejects) is line-scanned as before.
Nothing supplies `headOutline` yet. A read made with it caches under its own pin, diff,
and commit keys, so an outlined result and a line-scanned one never stand in for each
other.

[`utils/intent/cache.ts`](../utils/intent/cache.ts) keeps intent in extension storage.
`index.ts` sizes it to 50 entries; a pinned diff takes two, one under its diff key and one
under its pin, and a commit takes one. Each store moves its key to the front of an index
and drops the entries past the limit, so the cache keeps the 50 most recently stored keys.
The limits count entries, not bytes, so when storage refuses an entry, as a full
`storage.local` does, the store drops the older half of the index's other entries and
tries once more. A cache hit alone does not refresh its entry. Entries live under the
`intent.v2` key prefix; a new stored shape takes a new prefix, so an older entry never
validates.

It also keeps each pull request's per-file results, so a read at a new head reads only the
files whose content changed. A file's key is a SHA-256 over its path, previous path,
status, kind, patch, and head blob, with how heads were read. The head blob, `headBlob` in
[`utils/github/pr-diff.ts`](../utils/github/pr-diff.ts), is the abbreviated head side of
the file's `index` line; it changes with the file's content at the head, so the same patch
over a different head file reads again. Each pull request is one storage item under
`file-intents.v1:<owner/repo#number>`, lowercased, holding its latest read's files and the
fingerprint they were stored under. A read replaces the whole item, so it never holds more
than one head's files. `index.ts` keeps 25 pull requests, evicting the least recently
stored the way the diff cache does. A commit gets no per-file store, since its diff never
changes.

The key names a file's head by the diff's `headBlob`, but the head is read at the client's
head SHA, and the two can disagree: a page loaded before a push asks for the diff at its
own head, and the worker fetches the latest `.diff`. So `PrDataSource.content` answers
each head with the git blob id of the bytes it read, `SHA-1("blob <length>\0" + bytes)`,
what `git hash-object` prints, and keeps it in the worker's cache beside the text. A head
whose blob id doesn't start with its `headBlob` was read at another commit than the diff
describes, which shows the client's head isn't the diff's. The read still lands for the
visit, but it stores no file and caches nothing whole, and it warns once. An added file's
head comes from its patch, so it needs no check. A prefix holds too little of its file to
check, so a file read only for its prefix is stored unless the same read found such a
head. A renamed file is never read whole, only for its marker's prefix. A file whose diff
changes no line, a pure rename or a mode-only change, has no `index` line and so no head
blob, and it is stored under a key without one, since its head holds the base's content;
otherwise a pull request full of renames would read every such file's prefix again after
each push.

Every cached diff and per-file item also carries the rules fingerprint, so a build whose
placement rules changed misses every entry an older build stored, which then ages out of
its index. The fingerprint is a SHA-256 over the path and source of each module
`utils/intent/read.ts` runs, found by following its imports past the type-only ones. The
service worker's reads sit outside it, so a worker constant that decides a placement lives
in one of those modules: `PREFIX_BYTES`, the prefix size, is in `generated.ts`.
`intentRulesFingerprint` in
[`scripts/tasks/intent-rules.ts`](../scripts/tasks/intent-rules.ts) computes it on every
build, a dev rebuild included, and `wxt.config.ts` hands it to the build as
`WXT_INTENT_RULES`, typed in `env.d.ts`. Its `gh-prism:intent-rules` plugin fails a build
whose content script lacks that fingerprint, as one built without the define would. A
release that leaves those modules alone keeps every cached diff, so the service worker
clears no intent on install, update, or dev reload. It only drops the retired `intent.v1`
entries.

## Code owners and reviewers

[`utils/github/code-owners.ts`](../utils/github/code-owners.ts) reads who owns each
changed file and who reviews the pull request from two endpoints GitHub's pull request
pages read, `/<owner>/<repo>/pull/<n>/page_data/codeowners` and
`/<owner>/<repo>/pull/<n>/page_data/review_requests`. The content script fetches them
itself, same-origin with your session, rather than through the service worker: they need
no host but github.com, and no cache, since a review submitted while the tab is open must
show on the next visit. `index.ts` starts two reads once per visit, `readCodeOwners` from
`codeowners` and `readPrReviewers` from `review_requests`, and hands their promises to
every page of that visit: `showVisit` and `showOwnerSection` take both, and on a pull
request so does `showReviewerFiles`. A commit page reads nothing. A pull request's header
visit reads both once per visit too, but only when a Reviewers list, its heading, or a
comment author first shows on the Conversation tab, and a classic visit only when a review
comment author first shows.

The code owners are each changed file's owners, in CODEOWNERS order, with whether you own
the file. The PR reviewers are everyone requested to review, then everyone who submitted a
review, commenting included, each as an `@user` or `@org/team` token with the teams GitHub
names them as reviewing for: those a review of theirs was on behalf of, and the team a
pending request was assigned from. GitHub names a team only to a viewer who can see it, so
a viewer outside the organization gets no teams. A reviewer also carries whether GitHub
marks their pending request as a code owner's, which it can do without naming the team. An
owner keeps its token as written and gets a link only when the token is a valid `@user` or
`@org/team`; gh-prism builds the URL and never takes one from the response.

A PR reviewer's teams are those GitHub names them as reviewing for, and the owning teams
whose members list them. A PR reviewer owns a file when its owners include the reviewer's
token or one of those teams, ignoring case. `ownerFilter` holds that rule, and
`filesOwnedBy` applies it to a login and its teams for the Conversation popup; the owner
section and the popup ask it, and the owner filter asks `ownershipOf`, falling back to
`ownerFilter` for a team or when the members time out, so picking a PR reviewer in the
section still keeps every file their popup lists.

A user may also belong to an owning team, whatever they own directly. `ownershipOf`
answers what any `@user` owns: the changed files CODEOWNERS names them for, and each
owning team's files whose members list them or, for a PR reviewer, that GitHub names them
as reviewing for, naming those teams. It reads each team among the changed files' owners
through `readTeamMembers`, from the JSON GitHub's team mentions read, and GitHub returns
only a large team's first members, so a member past them isn't counted. A team whose
members can't be read makes nobody an owner through its members. It reads them on every
pull request visit, whether or not GitHub shows the viewer a team, so a reviewer who owns
files only through a team is found; a viewer outside the organization gets a silent 404
for every team. `withMemberTeams` reads them for each PR reviewer and adds each team it
finds that GitHub doesn't already name for them to the teams they review for. `index.ts`
runs that once both reads land, and hands every reader the result, so every reader sees
the same teams. `conversation/reviewer-files.ts` asks `ownershipOf` what a comment author
who isn't a PR reviewer owns, before drawing their shield. `ownershipOf` and the code
owner details dialog both read through the visit's `teamMembersReader`, which asks each
team once, so a team is read once a visit however many logins are checked, and the dialog
reuses a read already made. Each read also carries the team's member count, which the
dialog's box header shows. That JSON lists only a large team's first members, with no
names, so the dialog's Show all and member search read the whole roster through the
visit's `teamRosterReader`, which reads each team at most once a visit, from
[`utils/github/team-roster.ts`](../utils/github/team-roster.ts): `readTeamRoster` reads
the team's members page as HTML, page by page, with `DOMParser`, and keeps each member's
login and display name. A team of more than nine members, which gets a member search,
reads it even when GitHub's first list holds every member, because only the members page
has display names. A team of nine or fewer never reads it, so it shows logins alone. A
team with more than 20 pages, about 600 members, answers `undefined` rather than a partial
roster, so the dialog links the team page as it does after a failed read. A team's avatar
takes a read of its own, once a visit, through the visit's `teamAvatarReader`, when a
surface first draws the team: `readTeamAvatar` finds the team's avatar ID in the hovercard
GitHub's team mentions open, a small HTML answer. For a team the viewer can't see, GitHub
answers 404 and the surface draws a placeholder. A user's avatar URL comes from their
login, with no read.

Each read settles on its own: one that fails, or whose response misses a field it expects,
resolves to `undefined` and logs one warning naming it, and the other read is unaffected.
A failed PR reviewers read drops the owner section's reviewer entries and narrows the
owner filter to the owner's own token. A repository without CODEOWNERS resolves to no
owners.

The owner filter is the first reader of the code owners. `index.ts` reads the
`gh-prism-owner` query parameter on a pull request's pages with `ownerOf` in
[`utils/github/files-route.ts`](../utils/github/files-route.ts), and `showVisit` turns it
and the visit's code owners and PR reviewers into the filter `land` applies to the tree's
files before sectioning them. A file is kept when the parameter's token owns it: a team's
files, or for a user the files `ownershipOf` gives them, counting the owning teams whose
members list them, PR reviewer or not. Every view therefore follows the narrowed listing
as it follows GitHub's own filters, while section line totals and the diffstat keep
counting the whole diff. `land` also hands the views the dropped files' diff anchors, kept
while the filter holds so a file stays hidden after its row leaves the tree, and
`diffs/order.ts` hides their diffs: by a rule on each region and virtualized row
(`#diff-…` and `data-path-digest`) that a pull request's `hiddenDiffSelectors` in
`files-page.ts` scopes to the diff list, and by a `data-gh-prism-hidden` attribute on a
progressive list's entries, to close their gaps. The filter applies only while the sidebar
shows. Then, with the parameter set, the page's first landing stays pending until the
reads the filter needs land: the code owners for a team, and the PR reviewers and team
members too for a user. It waits 10 s at most per read, then treats a read still out as
failed, so a failed code owners read keeps every file, a failed PR reviewers read keeps
the user's own, and team members still out keep what CODEOWNERS and the PR reviewers give
the user. The `showOwners` that `showVisit` returns narrows a landed page through `land`'s
`narrow`, without going pending, and lifts the filter when its signal aborts: the page
lists every file again at once, and a landing still pending stops waiting on the reads.

The sidebar's shields are another reader. The `showOwners` that `showVisit` in
[`visit/land.ts`](../entrypoints/content/visit/land.ts) returns hands the owners to the
sidebar group shown now once they land, and clears them when its signal aborts, closing
any owners popover or dialog the sidebar opened. `SectionTree` in
[`sidebar/section-tree.ts`](../entrypoints/content/sidebar/section-tree.ts) marks each
owned file's rows in every section and every folder row above one, and the `@pierre/trees`
patch draws a shield beside each: a file's in place of its icon, a folder's at its row's
end, while the row is hovered or focused. Resting the pointer on a shield for 200 ms or
focusing it opens a popover listing the file's owners or, for a folder, each file the
section shows under it, grouped by owner set, built by
[`sidebar/owners-popover.ts`](../entrypoints/content/sidebar/owners-popover.ts) and
removed, with its listeners, once it closes. Hover and focus go through
`followHoverIntent`, as the Conversation popup's do, following each tree's shadow root,
because a move between a row and its shield never reaches the document. A popover that
hover or focus opened closes as the pointer or focus leaves. The sections view also closes
it before moving into or out of the narrow layout's overlay, since a popover that leaves
the document closes without a toggle event. Showing a file's owners never changes its
section or the diffstat.

Each section header that lists an owned file has a shield too, built by `sectionShell` in
[`sidebar/sections-view.ts`](../entrypoints/content/sidebar/sections-view.ts) beside the
header's toggle. It goes through the same `followHoverIntent` and popover, listing every
file in the section from the repository root. Its dialog returns focus to the section's
toggle.

Clicking a shield, or Enter or Space on it, closes the popover and opens the code owner
details dialog, built by
[`ui/owners-dialog.ts`](../entrypoints/content/ui/owners-dialog.ts). The dialog repeats
the popover's list, then gives each owning team a box, built by
[`ui/team-box.ts`](../entrypoints/content/ui/team-box.ts), with its member count and its
members: all of a team of nine or fewer, otherwise eight and a Show all button, plus a
member search for a larger team. It mounts in the page's body with its own stylesheet, so
a shield in a shadow root and one in the light DOM can share it. Opening it moves focus to
the shield's row first. The dialog then hands focus back to the row, never the shield,
whose focus would reopen the popover.

The same dialog covers the whole pull request from a code owners button, built by
[`ui/pr-owners.ts`](../entrypoints/content/ui/pr-owners.ts). On Files changed it sits
right after the toolbar's Conversation button, or first when that button is off. It shows
once the visit's code-owner and PR reviewer reads settle and the code-owner read names an
owner for at least one changed file. A failed read, a pull request with no owned file, and
a commit page get no button. `describePullRequest` in `sidebar/owners-popover.ts` builds
the dialog's summary from those reads:

- every changed file, grouped by owner set as a folder's popover groups them;
- a mark on each owner that a PR reviewer is, or reviews for, either as GitHub names the
  team or through membership in it;
- a tag on each group no PR reviewer owns, under a call-out counting their files.

Opening it reads each owning team's members and the team's avatar; the visit reads both at
most once per team, so a later open sends nothing. When the pull request has reviewers,
the PR reviewer read has already fetched the members, so no open requests members. The
roster read waits for Show all or a member search. `showPrOwnersButton` in
[`ui/pr-owners-toolbar.ts`](../entrypoints/content/ui/pr-owners-toolbar.ts) mounts the
button on its own: once the reads settle, it finds the toolbar row with `findFilesToolbar`
and places the button right after the Conversation button when one is in the row, else
first. Its stylesheet, `ui/pr-owners.css`, is plain CSS that holds the button's base look
and imports `ui/tooltip.css` for its tooltip, and each host sizes and places it with its
own rules. On Files changed those rules live in `ui/pr-owners-toolbar.css`, which imports
`ui/pr-owners.css` and mounts as a head `<style>` while the button shows. On the
Conversation tab, `conversation/reviewer-files.ts` puts the same button just before each
Reviewers heading that `findReviewersHeadings` in `files-page.ts` finds, at the heading's
inline end. That button opens the dialog from the ownership the tab has already read.
`conversation/reviewer-files.css` imports `ui/pr-owners.css` too.

On the Conversation tab, a code-owner shield beside a PR reviewer in a Reviewers list
opens a popup listing the changed files that code owner owns, built by
[`conversation/reviewer-files.ts`](../entrypoints/content/conversation/reviewer-files.ts).
GitHub draws two Reviewers lists: the classic sidebar, server-rendered in
`#partial-discussion-sidebar`, and the React list of its pull request overview.
`findReviewerRows` in [`files-page.ts`](../entrypoints/content/files-page.ts) finds each
row's reviewer, GitHub's shield, and its column of status icons in either. GitHub shields
a code owner's pending request only, so a code owner who has reviewed loses the shield.
`findReviewersHeadings` finds each list's "Reviewers" heading, where the code owners
button goes. `followOwnerSpots` reports the rows and headings on each change to the page,
and the popup adds gh-prism's own shield to every row whose PR reviewer owns a changed
file, or whom GitHub marks a code owner, but has no shield, and takes it away from a row
where GitHub later draws its own. That shield is a button drawn as GitHub draws its own in
that list, placed just before the row's last icon, the status icon, where GitHub puts its
shield. Hovering or focusing either shield opens the popup. A click on either closes the
popup and opens the code owner details dialog from `ui/owners-dialog.ts`. One click
listener on the document serves both shields, because GitHub replaces the classic
sidebar's nodes mid-visit, and a listener on a shield would go with them. It listens in
the capture phase, because the new Files changed page's React root stops a review thread's
clicks from bubbling.

The same shield follows a comment author's name in the Conversation timeline and in Files
changed's review threads, new and classic. `findCommentAuthors` in `files-page.ts` finds
one author per Conversation comment in either layout, and `findFilesCommentAuthors` one
per Files changed review comment, both leaving out apps and bots. `showReviewerFiles`
takes the finder as its `findAuthors` option, and `followOwnerSpots` hands the authors it
finds to `reviewer-files.ts` alongside the Reviewers rows. A comment author who is a PR
reviewer gets the files their Reviewers row shows. Anyone else is looked up once a visit
through `ownershipOf`, and gets a shield once that lookup finds changed files they own.
Drawing is one synchronous pass that skips a name already followed by a shield, so
overlapping mutation batches never give a header two shields. A header GitHub re-renders
gets a fresh one. The comment shield opens the same popup and dialog as a Reviewers row's.

On Conversation the shield rides the header visit, so it runs only where `findHeaderPage`
finds the counter's slot. On the new Files changed page it rides the `watchFilesPages`
visit and reads that visit's code owners and PR reviewers, so it sends no request per
comment: at most one members read per owning team, shared with the sidebar. It shares the
sidebar's "Show only their files" filter. On the classic page it rides the visit
`watchClassicPages` carries, reads ownership lazily, and offers no filter, because the
classic page ignores `gh-prism-owner`.

The popup lists the files `ownerFilter` gives the shield's `@user` or `@org/team` token,
counting the reviewer's teams. It names those teams, each with its avatar and name linking
to its team page. A code owner GitHub marks without naming a team, and whose own token
owns nothing, gets one sentence saying GitHub hides the team. Any other code owner who
owns no changed file opens nothing. The popup's listeners sit on the document for the
whole visit, because GitHub replaces the classic sidebar's nodes mid-visit. When to open
and close it is `followHoverIntent` in
[`ui/hover-intent.ts`](../entrypoints/content/ui/hover-intent.ts). The popup and the file
and folder shields' popover share one placer,
[`ui/place.ts`](../entrypoints/content/ui/place.ts): below, else above, else on the
roomier side, capped so it never covers its anchor. They also share one file list,
[`ui/file-list.ts`](../entrypoints/content/ui/file-list.ts), which groups their files
under folders as the sidebar's tree flattens them, and one scroll cue,
[`ui/scroll-cue.ts`](../entrypoints/content/ui/scroll-cue.ts), which scrolls their list
above the footer and, through `ui/scroll-cue.css`, fades its bottom edge and offers a
"Scroll down" button while more sits below.

Every account the popover, the popup, and the dialog name is drawn by
[`ui/owner-identity.ts`](../entrypoints/content/ui/owner-identity.ts): its avatar and
name, as one link to the account's page. On a pull request a filter icon follows a code
owner's name: a link that sets the owner filter, named "Show only files owned by
`<owner>`". On Files changed it says "Show all files" for the code owner the page already
filters by, and clears the filter. The module also holds the one tooltip each surface
shows for those icons, in the top layer, so it never widens a scrolling surface. The same
tooltip shows a code owner's name whole while its one line cuts it off.

The popup, and the dialog it opens, offer the same filter for the reviewer they are about:
"Show only their files", a link built by `ownerFilterAction` in `ui/owners-dialog.ts`.
Neither draws a filter icon for that reviewer. The popup puts the link beside its hint,
and the dialog in its footer. The dialog's box for that reviewer has no filter icon, so
the footer's link and an icon never both filter to them. `index.ts` hands each surface an
`OwnerFilter`, the links from `ownerFilterLink` in
[`utils/github/files-route.ts`](../utils/github/files-route.ts) and a `navigate` that
loads a plain click's link as a new page, so the surfaces never read `location`. On the
Conversation tab the link goes to the pull request's `/files`, which GitHub redirects to
`/changes`. A commit page, and the Conversation panel's frame, get no `OwnerFilter`, so
they show no filter icon and no action.

The owner section is the third: it lists the reviewers who own a changed file (§ The owner
section).

## Section rows

[`entrypoints/content/sidebar/sections-view.ts`](../entrypoints/content/sidebar/sections-view.ts)
draws the sidebar's sections. GitHub's native tree stays mounted and hidden as the source
of truth, and each render re-reads its rows. A click on a section's row clicks the native
row's link. That link's handler mounts a diff that GitHub has virtualized away, which a
bare hash jump would not do. While the narrow layout's overlay is open, the sidebar moves
into the overlay's copy of the tree, which then serves as the source and takes the row
clicks, and it moves back to the docked tree when the overlay closes.

[`entrypoints/content/sidebar/section-tree.ts`](../entrypoints/content/sidebar/section-tree.ts)
renders each section, and the comment-lines sub-section, as its own `@pierre/trees` file
tree in a shadow root. A tree's height follows its visible rows, so the whole sidebar
scrolls as one. The sections view calls each tree's `sync()` when the sidebar scrolls or
resizes, and `sync()` renders only the rows near the viewport. A tree far out of view
renders none. Hovering or focusing a row lights its folder's whole hairline (a folder
row's own) until the pointer leaves the tree, focus leaves it, or the page scrolls;
`sections-view.ts` calls each tree's `clearPointed()` on a document scroll. Each tree fits
every flattened folder chain to its row
([`sidebar/chain-fit.ts`](../entrypoints/content/sidebar/chain-fit.ts)) with a per-path
style rule, and refits whenever rows render or the host resizes.

A truncated tree row or section header shows its full name on hover and focus, from an
`aria-hidden` copy of it. [`ui/reveal.css`](../entrypoints/content/ui/reveal.css),
imported by both the tree's and the sections view's sheets, decides when the copy shows:
after a wait, while its button is hovered or focus-visible.
[`ui/reveal.ts`](../entrypoints/content/ui/reveal.ts) decides how it moves: it marks a
copy whose name overflows and scrolls it back and forth once it shows.

Docs & Comments ends with the comment-lines sub-section when an Implementation or Tests
file has comment lines. It has its own header and tree inside Docs & Comments' collapsible
region, and its rows go through the same handlers that open, mark Viewed, count, and
scroll to file rows. `listingOf` resolves a row to the sub-section, so opening one reveals
the whole file, and `scrollToCurrent` prefers the file's own section row unless the
reviewer clicked the sub-section's.

[`entrypoints/content/diffs/on-screen.ts`](../entrypoints/content/diffs/on-screen.ts)
tracks which files' diffs are on screen. It observes the mounted diff regions with one
`IntersectionObserver`, its top inset by `coveredTop` (the band GitHub's sticky chrome
covers), and feeds each changed set of paths to the sections view's `onScreen`. Each tree
lights the piece of each on-screen file's folder hairline (a top-level file's row edge),
and a collapsed section marks its header instead. The mark never scrolls the sidebar.

[`entrypoints/content/diffs/viewed.ts`](../entrypoints/content/diffs/viewed.ts) tracks
which files the reviewer has marked Viewed. On the visit a full load started (before
GitHub's first navigation), `index.ts` seeds it from GitHub's route data
(`readViewedSeed`) when that data names the visit's pull request. It then reads each
header's toggle as diffs mount and as GitHub flips them (`observeViewed`), and keeps each
file's last-read state for the rest of the visit, so a file whose diff unmounts stays as
read. It feeds the viewed paths to the sections view's `viewed`, which dims their rows
and, once any file is Viewed, counts each section's viewed files in its header. The
sections view also gives each file row a checkbox (`SectionTree.showViewed`), which the
`@pierre/trees` patch renders beside the row. Ticking one, or Alt-clicking its row, has
`sections-view.ts` reveal the file's diff through `revealUntil` when its header isn't
mounted, then call `markViewed`, which clicks the header's toggle at most once and waits
for the page to show the result. Nothing dims, counts, or shows a checkbox unless the page
offers Viewed.

## Diff order and reveal

[`entrypoints/content/diffs/order.ts`](../entrypoints/content/diffs/order.ts) lays
GitHub's diffs out in the order the sidebar lists their files. It sets CSS `order` on each
diff's entry and moves no node that React renders, so comments, Viewed, and GitHub's own
scroll to a file keep working. While GitHub virtualizes a long diff list, placing each
diff absolutely, the diffs keep GitHub's order, so they no longer follow the sidebar. It
also hides the diffs of the files the owner filter leaves out (see § Code owners and
reviewers).

[`entrypoints/content/diffs/file-keys.ts`](../entrypoints/content/diffs/file-keys.ts)
has `j` and `k` reveal the next and previous file in the sidebar's order, from the file
the URL's hash names. CSS `order` leaves the diffs in GitHub's DOM order, so a stepper
that walks the DOM, such as Refined GitHub's, would jump around the page. The view cancels
the keys before the page's own listeners see them, and only while the diffs follow the
sidebar.

[`entrypoints/content/diffs/reveal.ts`](../entrypoints/content/diffs/reveal.ts) brings a
file's diff, or a line in it, into view. On a pull request it clicks the native row's link
and glides the window to where GitHub scrolls. On a commit it follows the link's hash
instead, since a click there would let GitHub's router undo the scroll. Once the diff
order first lifts its cover in a visit, `hashLanding` has `holdHashLine` scroll the URL's
line, or a range's first line, into view and hold it there, since GitHub lands a line link
only once, as it mounts, while the cover still hides the line. The hold lasts the visit,
not the page: on a commit page GitHub's client mount replaces the markup and scrolls to
the top after the cover lifts, so the hold re-finds the line in whatever markup shows,
until the user scrolls, clicks, or types, or 5 s pass.

## Wrap lines

[`entrypoints/content/diffs/wrap-lines.ts`](../entrypoints/content/diffs/wrap-lines.ts)
builds the "Wrap lines" item that
[`diffs/prism-menu.ts`](../entrypoints/content/diffs/prism-menu.ts) places in gh-prism's
group. `showPrismMenu` appends that group at the end of GitHub's diff settings menu on
every open that `followLayoutMenu` in
[`files-page.ts`](../entrypoints/content/files-page.ts) reports. The group is a copy of
the menu's Layout group, made by `copyMenuGroup`, after a copy of its first divider, made
by `copyMenuDivider`. Its heading reads "gh-prism" and ends with the mark's glyph.
Tailwind classes on the glyph add the gap between it and the text. Each item is a copy of
Compact line height, which `findCompactLineHeight` finds, built by `menuEntry`, the same
builder the owner section's entries use. The items carry no glyph. An item with a subtitle
gets a `data-gh-prism-label-stack` span in its label's place. The span holds the label
over a muted `data-gh-prism-subtitle` line, which the item's `aria-describedby` names, and
`prism-menu.css` styles both. `followLayoutMenu` and `followFilterMenu` share one private
loop, `followMenu`.

`prism-menu.ts` tracks whether the group can be offered, its gate: closed, open, or given
up. It passes each change to every item's `follow` callback. The gate opens once the
layout gear is found. It gives up for the page once a menu opens without Compact line
height, the Layout group's heading, or a divider. From then on the menu gets no group, and
Wrap lines wraps the diffs again. When the gear is missing, or the gate gives up, gh-prism
logs one warning.

The item saves the choice to `sync:wrapLines` in [`utils/prefs.ts`](../utils/prefs.ts),
where a missing value means wrapped. While the item is unchecked and the gate is open,
`wrap-lines.ts` sets `data-gh-prism-wrap="off"` on `<html>` and mounts
`diffs/wrap-lines.css`, which it removes again on rewrap. The sheet keys every rule on
that attribute, so files that render later come up unwrapped with no per-row work. The
attribute waits for the open gate, so a page without the gear, which has no item to rewrap
it, stays wrapped.

While the page is unwrapped, `wrap-lines.ts` runs
[`diffs/side-scroll.ts`](../entrypoints/content/diffs/side-scroll.ts). It measures each
side's reach, how far its widest line runs past its code's right edge, with one
`ResizeObserver` watching every diff table. It reads lines through `codeLines` in
`files-page.ts`, which skips hunk headers and takes a line's side from its position: only
the old code cell of a split row, the second of its four cells, is old. One passive,
capturing scroll listener on the diff list follows each file box's `scrollLeft`. The
observer writes each side's reach, and the listener the scroll offset, as custom
properties on the file's box, which `fileBox` and `isFileBox` find.

The sheet makes that box scroll sideways over an empty `::after` strip as wide as the
file's larger reach. The table is `position: sticky; left: 0`, so it stays put, and line
numbers and +/− markers with it. Each line's text shifts left by the smaller of the scroll
and its own side's reach, and is clipped clear of the +/− marker. The sheet clips each
line on its `code`, not its cell, so GitHub's add-comment button, action bar, and inline
markers, which hang past the cell's edges, stay whole. In Split and Structural mode, both
sides of a file share one box, so they scroll together, and a narrower side stops at its
own end. Hunk headers stay wrapped and don't shift. Structural's notice and loading line
share the box with the table, and the box is their scroll container, so the sheet holds
them at its left edge with `top: auto`, and they stop sticking under the file header.

## Click anywhere on a line to comment

[`entrypoints/content/diffs/click-to-comment.ts`](../entrypoints/content/diffs/click-to-comment.ts)
builds the second item in gh-prism's diff settings group, "Click anywhere on a line to
comment", with the subtitle "Hold Shift to select text". It saves the choice to
`sync:clickToComment` in [`utils/prefs.ts`](../utils/prefs.ts), where a missing or
unreadable value means off. gh-prism only drives GitHub's own controls: it never calls
GitHub's endpoints, writes into a comment box, or posts.

While the item is checked, the gate is open, and the page hasn't given up (see below), the
module sets `data-gh-prism-click-comment` on `<html>`, mounts
`diffs/click-to-comment.css`, and adds one delegated `pointerdown` listener on the diff
list. Unchecking removes all three, so with the option off gh-prism does no work per line.
The sheet's hover tint is keyed on GitHub's "+", `button[aria-label="Add comment"]`, which
GitHub mounts only in the hovered cell of a line it lets you comment on. So the tint lands
on exactly those lines, never on hunk headers, fillers, or a signed-out page, with no
script per row.

The same lines, and the cells a drag covers, show the `pointer` cursor, set on every
descendant too because an element's own cursor beats an inherited one. A cell holding a
thread or an open box keeps GitHub's cursors. While Shift is held, the module sets
`data-gh-prism-click-comment-select` on `<html>` from window key events, and the sheet
swaps the pointer for the `text` cursor, since a Shift press selects text. CSS can't see a
modifier key, and a pointer event's `shiftKey` only updates on the next move. The
attribute also clears on window `blur`, because a Shift released in another window sends
no `keyup` here, and it goes when the option turns off.

A plain left mouse press on a line, which `diffLineAt` in
[`files-page.ts`](../entrypoints/content/files-page.ts) resolves, starts a drag when the
line shows its "+". Touch, pen, and modified presses stay GitHub's. A Shift press
collapses the selection to the press point and leaves the native text drag to run. The
drag cancels the press's default and blocks `selectstart`, so no text gets selected. Its
move, release, cancel, Escape, and blur listeners live only for that drag. Each move finds
the row under the pointer in the start line's column. `columnSlots` walks the rows from
the start line to that row, in either direction, and `rangeEnd` ends the range at the last
line before the first hunk header on the way, skipping rows with no line in that column.
The covered cells carry `data-gh-prism-comment-range`, tinted with GitHub's selected-line
colour.

While the pointer rests within 48 px of the window's top or bottom, the drag scrolls the
page once per animation frame. Each scroll is instant (`behavior: "instant"`), because
GitHub sets `scroll-behavior: smooth` on `html`, and a smooth scroll restarted every frame
barely moves. The scroll distance grows linearly from 0 at 48 px from the edge to 24 px
per frame at the edge itself. After each frame's scroll, the drag finds the row under the
pointer again, so the range follows the rows that scroll under it. That lookup uses
`elementsFromPoint`, not `elementFromPoint`: near the top, the topmost element under the
pointer is GitHub's sticky header, but the full stack still holds the row beneath it. So
the range reaches rows the header covers. Scrolling stops when the pointer moves more than
48 px from the edge or the drag ends.

On release, the module replays the presses GitHub answers to. For a range, it presses the
first line's number cell, which `lineNumberCellOf` finds, then Shift-presses the last's.
It waits a microtask between the two, because GitHub's commit page applies a press in one.
A single line needs no presses. If the URL hash already names a line, though, the module
presses the line's number cell first, so the stale range doesn't widen the box. It then
hovers the last line and clicks its "+" once it mounts. When a number cell is missing, or
the "+" hasn't mounted within 5 frames, the page gives up: gh-prism logs one warning, and
click to comment stops responding on this page, though its diff settings item stays
checked.

## Mark files viewed when collapsed

[`entrypoints/content/diffs/mark-on-collapse.ts`](../entrypoints/content/diffs/mark-on-collapse.ts)
builds the "Mark files viewed when collapsed" item in gh-prism's diff settings group,
offered on a pull request's full Files changed view only, since a commit page and a
commit-filtered pull request have no Viewed. It saves the choice to
`sync:markViewedOnCollapse` in [`utils/prefs.ts`](../utils/prefs.ts), off by default.

While the item is checked and the gate is open, the module adds one capture-phase `click`
listener on the diff list. GitHub collapses the diff during the click's dispatch and
detaches the chevron's `<svg>` target before the click bubbles, so the header must be
resolved, with `fileHeaderAt`, while capturing. A click counts only when it lands inside
the chevron, but any chevron click counts, gh-prism's own included, so a sidebar jump
(`revealDiffLine` in `diffs/reveal.ts`) that expands a collapse-marked file unmarks it, as
the chevron would. After a `setTimeout`, outside GitHub's dispatch, it reads whether the
file is collapsed and calls `markViewed`.

A set of diff anchors, scoped to the visit and shared by its pages, records which files
collapsing marked:

- A collapse marks the file and adds it, unless it is already viewed.
- An expand unmarks the file only if it was in the set, so a file marked Viewed by hand
  stays viewed.
- A file the reviewer unticks by hand, seen through `observeViewed`, leaves the set.
  Turning the item off clears it.

An Alt-click, which collapses or expands every file, marks nothing. The set lives in
memory only, so a reload forgets which files collapsing marked, and expanding them then
leaves them viewed.

## Clickable file headers

[`entrypoints/content/diffs/file-headers.ts`](../entrypoints/content/diffs/file-headers.ts)
makes a file header's whole bar toggle its diff on every Files changed page, whatever the
settings. GitHub's bar ignores clicks; only its chevron collapses or expands. One
delegated `click` listener on the diff list forwards a click on the bar's blank area to
the chevron, deferred with `setTimeout` so GitHub sees it outside the original dispatch.
The forward is dropped when anything clicked the chevron during that dispatch, as Refined
GitHub's `easy-toggle-files` does from `document`. A second toggle would undo the first.
The listener that notices those chevron clicks is a capture listener on `document`, so it
sees them before [`file-fold.ts`](#file-folds) can stop them on the diff list. A click on
a control in the bar, which `onHeaderControl` in
[`files-page.ts`](../entrypoints/content/files-page.ts) matches against `HEADER_CONTROL`,
stays the control's. A click held with Alt, Ctrl, Meta, or Shift is not forwarded. The
forwarded click is a plain chevron click, so mark-on-collapse counts it like any other.

Its sheet, `diffs/file-headers.css`, tints a hovered bar unless the pointer is over a
control, and shows the pointer cursor. The sheet's `:has()` list repeats `HEADER_CONTROL`,
so the two change together.

## File folds

[`entrypoints/content/diffs/file-fold.ts`](../entrypoints/content/diffs/file-fold.ts)
folds a file's diff up into its header as a chevron click collapses the file, and back out
as one expands it, on every Files changed page. GitHub keeps the diff region's header and
drops its body, the region's second child, during the click's dispatch, so there is
nothing left to fold once GitHub has collapsed it. A capture listener on the diff list
therefore holds the chevron's click with `stopPropagation()` while the body folds shut,
then clicks the chevron again to hand the click to GitHub. A flag set around that click
lets it past the listener. A second chevron click while the fold runs reverses it, and
nothing reaches GitHub. An expanding click goes straight through, and the next animation
frame folds open the body GitHub has just added. Both directions fold only the part of the
body the window shows, and the chevron's `<svg>` turns a quarter alongside.

While the header is stuck over its diff, a fold would shrink the region under the sticky
header and pull the header off screen, so the body clips up to the header instead, and
GitHub then scrolls the header back to where it stuck. An Alt-click, which toggles every
file, and a reader who prefers reduced motion get no fold. The keyframes come from
[`ui/fold.ts`](../entrypoints/content/ui/fold.ts), which the commit message's fold shares.
Timings follow the "State, closing" and "State, opening" rows of the motion scale in
[`design/tokens.md`](../design/tokens.md).

Mark-on-collapse's capture listener sees a held click too. The file is still open then, so
it marks nothing; the handed-on click collapses the file, and that click marks it.

## Structural painter

[`entrypoints/content/diffs/structural.ts`](../entrypoints/content/diffs/structural.ts)
paints structural mode onto GitHub's own mounted diff rows. A quiet row is one GitHub
shows as added or deleted in which structural mode finds no changed token, such as a
reindented line; [`CONTEXT.md`](../CONTEXT.md) defines both terms. It marks the changed
tokens and each quiet row, and moves, inserts, or re-renders no GitHub node. Each page of
a visit holds a `startableStructural` view, which keeps only the latest on-screen paths
and sections and constructs the painter only once started: at once when `showVisit` is
given `structural`, which `index.ts` gives only while Structural mode is on, or later
through the `startStructural` that `showVisit` returns, which replays both into it. So the
default path mounts no `<style>`, registers no highlight, and adds no observer. A Split
table whose anchored lines yield no changed cell logs one `gh-prism:` warning per file,
the sign that GitHub's diff markup changed (`holdsLines`).

Structural mode is saved as `structuralMode` in [`utils/prefs.ts`](../utils/prefs.ts).
`index.ts` reads it before watching, narrowing it with `=== true`, and builds one
`StructuralChoice` with `structuralChoiceOf`, both in
[`diffs/structural-mode.ts`](../entrypoints/content/diffs/structural-mode.ts), shared by
every visit. It does not watch the saved value live: another tab's change shows on its
next full load. The choice holds `on`; `whileOn`, a signal that aborts when the mode next
turns off and is already aborted while it is off; and `set(on)`, which records and saves
the value. A page starts no `StructuralMode` while the mode is off, on a pull request
filtered to one commit, or while the commit guide shows. Otherwise the visit builds one,
on the first page that starts it, living until the visit or `whileOn` aborts:
`structuralFiles` in
[`diffs/structural-files.ts`](../entrypoints/content/diffs/structural-files.ts) opens the
visit's own port on the first request, asks for each on-screen file once, keeps every
answer until the visit ends, and closes the port when the visit aborts, so a soft
navigation cancels in-flight engine work. `showStructural` in
[`diffs/structural-mode.ts`](../entrypoints/content/diffs/structural-mode.ts) requests the
files `followOnScreen` reports while the diffs read Split, and, when an answer settles,
calls the painter's `sections` again with its last arguments, which is how a late answer
gets painted. Once it sees GitHub's Unified layout, it calls `set(false)`, which saves the
choice off and aborts `whileOn`, ending the visit's mode and the page's paint, so later
pages mount nothing. Nothing sets the head outline yet.

The diff view control,
[`diffs/view-control.ts`](../entrypoints/content/diffs/view-control.ts), is the reviewer's
way to choose the mode: a Unified, Split, and Structural group of `aria-pressed` buttons
that `index.ts` mounts on every page, immediately before the toolbar's layout gear that
`findLayoutGear` finds. Apart from `showStructural`, which calls `set(false)` on seeing
Unified, the control is the only caller that sets the mode, both ways, through a
page-scoped choice whose `set(true)` also calls the page's `startStructural`. It shows the
segment `shownView` derives from `certainLayout` and the choice, never a stored state, and
re-renders on each `observeDiffs` report and when `whileOn` aborts. A press first drives
GitHub's own Layout menu when the layout must change (`chooseLayout`: a synthetic gear
click, then the Unified or Split item); for Structural it then waits until `showsUnified`
reads false, and only then sets the mode. Pressing Unified or Split with the mode off
writes nothing to storage. The control shows its name, "Diff view", before its segments,
and drops the name before it hides itself when the toolbar runs short of room. While the
control is drawn, it watches the gear's `aria-expanded` and hides the Layout group of each
menu the gear opens. `findLayoutGroup` in `files-page.ts` finds the group. A menu whose
group it can't identify stays as GitHub drew it. When the gear opens no menu within a
second, as before GitHub hydrates the page, the press chooses nothing and the control
stays for another press. When a menu opens without the wanted Layout item, the control
closes the menu, leaves the mode alone, and removes itself for the rest of the page. When
the item already reads checked, it closes the menu without clicking. A press stops after
any wait once its page aborts. GitHub's toolbar never wraps, so the control hides while
the toolbar has no room for it. It measures that on mount, on a toolbar resize, and on a
child-list change in a pull request's toolbar, which sits outside the diffs. It moves its
resize observer, and on a pull request its child-list observer, to a replacement toolbar.
Hydration can re-mount the control between `pointerdown` and `pointerup`, so a mouse press
fires no click: a `pressGuard` from
[`ui/press-guard.ts`](../entrypoints/content/ui/press-guard.ts), which `index.ts` builds
once per visit for this control, the sidebar's side switch, and the Conversation and code
owners buttons, keeps the press and runs it on a release over the same control re-mounted,
or the re-mounted segment of the same view, once the original has left the page; a release
or cancel anywhere else, or a new press, forgets it. It leaves touch alone, because a
tap's click reaches the re-mounted control. A commit-filtered pull request page, or one
showing the commit guide, shows Structural disabled. Hovering or focusing the Structural
segment opens the Structural popover, with the segment's `aria-description` and a link to
the Structural diffs doc;
[`diffs/structural-intro.ts`](../entrypoints/content/diffs/structural-intro.ts) builds it
through `followHoverIntent` from
[`ui/hover-intent.ts`](../entrypoints/content/ui/hover-intent.ts).

Until the reviewer dismisses it, the Structural popup points at the Structural segment,
saying Structural diffs are new and linking the same doc. `structuralIntro` in the same
module builds it. The control moves it to the new segment when it re-mounts, and hides it
while the control isn't drawn, while Structural is already on, and on a commit-filtered
pull request page or one showing the commit guide, where Structural is disabled. Its close
button dismisses it, as do a press that turns Structural on or off and Escape pressed
while focus is in the popup, on the segment, or on no control. A re-mount never does. At
startup, `index.ts` reads the dismissal from `structuralIntroDismissed` in
[`utils/prefs.ts`](../utils/prefs.ts), treating a failed read as dismissed. `index.ts`
shares the dismissal across the tab's pages, keeps it current from other tabs, and saves
it on dismissal. On `runtime.onInstalled` with reason `install`,
[`entrypoints/background.ts`](../entrypoints/background.ts) saves it dismissed, so only an
update shows the popup.

The painter takes a `StructuralPainting`. Its `annotationsOf(path)` returns a file's
`StructuralFile` from [`utils/structural/changes.ts`](../utils/structural/changes.ts): the
line annotations and the text they were computed from. Its `report(path, outcome)` is
called with `painted` or `mismatch` for a mounted file when that outcome is first known
and whenever it changes.

- **Marks** show a line's changed tokens. `markRanges` in
  [`diffs/structural-marks.ts`](../entrypoints/content/diffs/structural-marks.ts) joins
  the tokens that have only whitespace between them. A line changed in full gets no mark,
  so GitHub's line tint alone shows it. Each mark is a `Range`.
- **A mask draws each mark.** A marked line's text inner, `.diff-text-inner` or
  `[data-diff-text-inner]`, carries `data-gh-prism-marks` and a `--gh-prism-marks` custom
  property: an SVG of padded, rounded rectangles that `maskOf` builds. The sheet,
  [`diffs/structural.css`](../entrypoints/content/diffs/structural.css), paints a
  `::before` behind the text in the mark's colour and masks it with that image, so the
  mark adds no node and takes no space.
- **A `ResizeObserver` measures the marks.** Each pass hands each marked line to the
  observer, whose callback reads the ranges' client rects and writes the masks. The
  observer reports after layout, so the read forces none, and it reports again when a
  resize wraps a line another way.
- **The painter also registers the ranges** in two `Highlight`s, `gh-prism-added` and
  `gh-prism-removed`. Their `::highlight()` rules paint only under
  `forced-colors: active`, where the browser drops the masked background. The painter
  reaches the highlight registry through the diffs element's own window.
- **A quiet row** carries `data-gh-prism-quiet` with the quiet side: `old`, `new`, or both
  sides, space-separated, and a painted table carries `data-gh-prism-structural`. The
  sheet keys on both.
- **A row with a marked line** carries `data-gh-prism-part` with that side, in the same
  form. The sheet steps its tint down as it does a quiet row's. A line changed in full
  carries no attribute, and keeps GitHub's tint at full strength.
- **A word GitHub's own diff picked keeps its syntax colour.** GitHub gives its `.x` spans
  a background and the line's plain colour. In a painted table the sheet clears the
  background and sets each span's colour back to its syntax class's.
- **Rows are re-paired before painting.** A `StructuralFile` carries the engine's line
  `matches`. At the start of each pass,
  [`diffs/structural-pairing.ts`](../entrypoints/content/diffs/structural-pairing.ts) asks
  `pairedRows` in [`utils/structural/pairing.ts`](../utils/structural/pairing.ts) how each
  changed block of a Split table should pair, then moves GitHub's own cell pairs between
  the block's rows so each line faces its matching line. Each `LineMatch` counts the
  tokens two lines share and the tokens on the `shorter` of them; two lines pair only when
  they share at least two tokens and half the shorter line's. A line split onto several
  lines faces the first of them, and unpaired lines between pairs share rows, one old and
  one new, ending against the block's first pair and starting after any other. GitHub's
  rows are reused first; extra rows are gh-prism `tr`s marked `data-gh-prism-added-row`,
  and created empty space is GitHub's own empty cells or filler cells marked
  `data-gh-prism-filler`. Each table's original cells are kept in a snapshot, which undoes
  the re-pairing when the mode ends. A table is re-paired only when every changed cell's
  text equals the file's line, the same check the painter makes (`matchedText`); otherwise
  GitHub's rows stay, and an empty snapshot lets the table settle. A block is also left
  alone when GitHub drew it with other than one row per line of its longer side, or a row
  lacks four cells. A table whose snapshot rows are all mounted and whose file is
  unchanged is left alone, so the writer's own mutations settle. A table re-paired in a
  pass is repainted in it.
- **One pass per animation frame.** The `sections` hook and every `observeDiffs` report
  schedule a frame, and a pending frame is reused. Past re-pairing, the pass first reads
  every table, then writes, so its reads (`querySelectorAll`, `dataset`, `textContent`)
  never force a layout after a write.
- **Per-table repainting.** A map from each table to what it holds lets a pass repaint
  only the tables that changed. A table counts as changed when `annotationsOf` returns a
  different `StructuralFile` object (compared by identity), when its cells' text elements
  are no longer the ones painted, or when one of its ranges has collapsed. A replaced
  table's ranges collapse onto a surviving ancestor rather than detaching, so the pass
  drops them by that test. Nothing else marks a table changed: text GitHub replaces inside
  a kept text element, under a cell that holds no range (a quiet cell, or any cell of a
  mismatched table), goes unnoticed until one of those three changes.
- **A mismatch skips the whole file.** Every mounted changed cell with an annotation needs
  text equal to the expected line. If one fails, the table gets no mark, no quiet row, and
  no table attribute, and the file reports `mismatch`. Annotations for lines the page does
  not mount are fine. A `StructuralFile` holds every line of the `.diff`'s hunks, context
  lines on both sides, because a page that hides whitespace changes draws `git diff -w`:
  its alignment marks some of the `.diff`'s context lines as changed. A changed cell
  outside the `.diff`'s hunks has no annotation: the line is the same in both versions, so
  it is quiet, with no text check, and re-pairing still runs.
- **Split only, per table.** The painter reads each table's own layout from `diffTables`
  and paints it only when split, so it skips a unified page and a one-sided file's
  three-column table.
- **Selected lines are left to the sheet.** GitHub marks a selected line by an attribute
  `observeDiffs` does not report, so the sheet never tints a selected cell. A selected
  line keeps its marks, as it keeps GitHub's own word marks.
- **Annotations are pulled each pass.** The painter calls `annotationsOf` again on every
  pass and repaints a table whose `StructuralFile` changed. Nothing pushes a pass when a
  file's annotations arrive.

On abort the painter cancels its frame, deletes both highlights, disconnects its observer,
puts re-paired cells back in GitHub's rows, removes its added rows
(`data-gh-prism-added-row`) and filler cells (`data-gh-prism-filler`), removes
`data-gh-prism-structural`, `data-gh-prism-quiet`, `data-gh-prism-part`,
`data-gh-prism-marks`, and each mask, and removes its `<style>`.

`showStructural` also mounts the notices, `showStructuralNotices` in
[`diffs/structural-notices.ts`](../entrypoints/content/diffs/structural-notices.ts), under
the same signal as the painter, so they too run only while the mode is on. While the diffs
read Split, each mounted file whose request failed for any reason but `not-applicable`
(the answer for binary, added, deleted, and pure-rename files), or whose table the painter
reported as `mismatch`, gets a one-sentence notice. The `unsupported` notice ends in a
link to the language request form
([`.github/ISSUE_TEMPLATE/language_request.yml`](../.github/ISSUE_TEMPLATE/language_request.yml)),
which `languageRequestUrl` prefills with the file's extension and nothing else of its
path. A file whose request is still pending, which `StructuralFiles`' `pending(path)`
reports, gets a loading line once it has been pending 150 ms (`LOADING_DELAY_MS`), so a
faster run shows nothing. Only a file whose own table is drawn in Split gets the line,
since the painter paints no other. Both are gh-prism's own nodes, inserted directly before
the file's `table[data-diff-anchor]`; GitHub's nodes are left as they are. A pass reads
every table before writing, and leaves a node that is already right untouched. It removes
every node of its own that no mounted table claims, which sweeps a notice left in the card
after a switch to GitHub's rich diff. A notice is `position: sticky` in the file's card,
so it stays under the file's sticky header while the diff scrolls, and scrolling runs no
script. Its `top` is the sum of two readings: `stuckHeaderTop` in `files-page.ts`, the
`top` GitHub computes for a sticky file header, and the height of that file's own header,
which a `ResizeObserver` reports. `observeCoveredTop` reports a window resize or a change
to `body`'s `style`, where GitHub writes `--base-sticky-header-height`, and the notices
then call `stuckHeaderTop` again. On abort the notices clear their timers and frame,
disconnect the observer, and remove every node by class and the `<style>` built from
[`diffs/structural-notices.css`](../entrypoints/content/diffs/structural-notices.css).

On [cli/cli#14805 in Split](https://github.com/cli/cli/pull/14805/changes?diff=split) on
2026-11-10, in Chromium and Firefox alike, the painter held 260 ranges (46 added, 214
removed) across 25 mounted split tables, none stale.

## Styling

New UI uses Tailwind CSS v4 utilities with a `tw:` prefix. Colors, radii, and type come
from GitHub's Primer design tokens through
[`entrypoints/content/ui/tailwind.css`](../entrypoints/content/ui/tailwind.css), so themes
follow GitHub. Each content-script feature's sheet sits beside its module and is imported
with `?inline`, then mounted only on the pages that need it. The settings view's
`popup/popup.css` is imported plainly from `popup/main.ts`, since the popup is gh-prism's
own page. The rules for writing styles are in
[`docs/agents/styling-rules.md`](agents/styling-rules.md).

The sidebar, the diffstat's tooltips, the code owner details dialog, the classic page
notice, the commit message column, and the Structural popup (`diffs/structural-intro.ts`)
each append the `prismMark` built by [`ui/mark.ts`](../entrypoints/content/ui/mark.ts).
The code owners popover and the code owner's files popup get theirs from `detailsHint`,
the footer they share. Every one of these surfaces' sheets `@import`s the mark's partial,
`ui/mark.css`. The diff view control's sheet imports it too. `diffs/view-control.ts`
builds the Structural segment's icon, the mark's glyph and the coloured copy that pulses,
from `prismGlyph` in `ui/mark.ts`, with no name. `diffs/view-control.css` runs the pulse
while the segment is hovered or shows keyboard focus.

## Source layout

```text
entrypoints/
  background.ts          service worker: PR data port, the Conversation panel's framing rule, retired-key clearing, what's-new mark, and onboarding rule on install
  structural-engine.ts   the structural engine's dedicated Worker script
  structural-offscreen/  Chrome only: the offscreen document that owns the engine's Worker and answers the service worker's relayed requests
  conversation-frame.content.ts  content script in the Conversation panel's frame
  popup/                 the settings view, the toolbar icon's popup: its page, its entry, the view that draws and saves each switch, and its sheet
  content/
    index.ts             content script entry: wires the watchers, intent, and views
    live-settings.ts     each setting's live value in the tab, and mountWhileOn, which mounts a feature while its setting is on
    files-page.ts        every GitHub Files view selector; page kinds; the classic page; the header tabs' counter slot; a file header's lines-changed counts; the filter-options menu; the Reviewers lists' rows and code-owner shields; Conversation and Files changed comments' authors; a commit's message box and the row its message column joins; the toolbar row the Conversation button or a commit's message toggle starts; a diff's changed cells, its layout, and the layout gear; the diff settings menu and its Compact line height item
    commit/              a commit's message rendered as Markdown in GitHub's box's place, or in a resizable column beside the diffs, with its switch back to GitHub's box and the toolbar toggle that hides it; a conventional title's type label
    guide/               the commit guide: whether it shows, the commits around the diffs and around the sidebar's files, the moves between them, the reviewed marks, and its toolbar button and introduction
    classic/             dialog on a pull request's classic Files changed page
    visit/               visit and page lifecycle; landing intent on views
    sidebar/             section trees, sidebar side switch, code owners popover, what's-new block, onboarding, report link, owner section
    diffs/               diff order, reveal, j/k file keys, on-screen and Viewed tracking; structural.ts and structural.css, the structural painter and its sheet; structural-files.ts, a visit's structural answers; structural-mode.ts, Structural mode on a page; structural-notices.ts and structural-notices.css, its per-file notices and loading line; view-control.ts and view-control.css, the Unified, Split, and Structural control before the layout gear; structural-intro.ts, the Structural segment's popover and popup; prism-menu.ts and prism-menu.css, gh-prism's group in the diff settings menu; click-to-comment.ts and click-to-comment.css, click anywhere on a line to comment; mark-on-collapse.ts, marking files Viewed when collapsed; file-headers.ts and file-headers.css, the clickable file header bar; file-fold.ts, a file's diff folding into and out of its header; wrap-lines.ts and wrap-lines.css, the Wrap lines item and the unwrapped view; side-scroll.ts, each file's sideways scroll
    header/              diffstat breakout
    conversation/        a code owner's files popup and gh-prism's shield, in the Reviewers lists and beside Conversation and Files changed comment authors; the Conversation panel and its button, dressing its frame, and the messages the frame posts
    ui/                  shared DOM helpers, file list, popup placer, hover intent, loading view, placeholder diffs, code owner details dialog, gh-prism's mark, Markdown subset, the link GitHub's router follows, name reveal, column separator, block fold keyframes, view-transition glide, keycaps and the Shift+\ toolbar button, Primer's Buttons and tooltip, a visit's press guard for controls GitHub re-mounts mid-press, Tailwind tokens
utils/
  github/                routes, diff parsing, the PR data port and source, code owners and reviewers
    conversation-frame.ts  the per-tab session rule that lets only the Conversation panel frame a PR's Conversation tab, and the panel's request for it
  intent/                reading, caching, and landing intent
  hunk-rules/            the docstring and inline-test rules, and the generator-marker scan; a head is line-scanned, or built from a head outline when one is given
  path-rules/            each section's globs and directory names, and the glob matcher they share
  structural/            rebuilding a changed file's old text from its patch; the tree-sitter token-diff engine, its grammar table, and the rules that pair a named value and drop a diff's chance pairings; outlining a head file's multi-line comments, strings, and test blocks from a parse; mapping an engine's structural changes onto diff lines; the request shape a message carries, the runner that compiles the packaged WebAssembly, the one-at-a-time host, the engine Worker's message channel, Chrome's offscreen relay, the engine thread the host runs requests on, and the list of packaged files; building and caching a file's structural changes for the port; reading changed regions from hunks; the engine's default limits
  sections.ts            the five sections, and a changed file's path section
  settings.ts            the settings the settings view shows, each an on/off switch
  prefs.ts               saved preferences
  commit-guide.ts        which commit to review next, the progress, and the reviewed commits storage keeps
  once.ts                runs a function at its first call and answers with that result after
  whats-new.ts           when the what's-new block shows
tests/                   Vitest unit tests, mirroring the source tree
e2e/                     Playwright smoke tests against the built extension, and the structural painter's bundled harness and spec
bench/                   large-diff benchmark, the module bundler the harness shares, and the structural painter's live parity smoke
```
