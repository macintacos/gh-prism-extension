# gh-prism

gh-prism groups the changed files of a GitHub pull request or commit into sections, so a
reviewer can read implementation, tests, docs, config, and generated files apart. This
glossary names the concepts the extension, its code, and its issues share.

## Language

### Diffs and pages

**Diff ref**: The diff a Files view shows: a pull request's, or a single commit's.
_Avoid_: PR, when a commit is meant too

**Diff head**: A diff ref pinned to the commit its diff ends on. _Avoid_: head ref

**Diff pin**: The two commits a pull request's page says its diff runs between, its base
and its head. A revisit with the same pin lands its intent without reading the diff.

**Files view**: A page that lists a diff's files: a pull request's Files changed tab, or a
commit's page. _Avoid_: files page, diff page

**Header tab**: A pull request's Conversation, Commits, or Checks tab. It shares the Files
changed tab's header, so gh-prism shows the diffstat there. _Avoid_: other tab

**Page kind**: Which Files view shows the diff: a pull request's Files changed tab or a
commit's page. _Avoid_: page type, view type

**Diff-line markup**: How GitHub draws a diff table's rows: the **class markup** (global
classes such as `td.diff-text-cell`; commit pages) or the **data-cell markup** (hashed
classes and `data-diff-*` attributes; signed-in pull requests). Not a page kind: one pull
request can serve either. _Avoid_: new markup, React markup, data-diff markup

**Visit**: One stay on a Files view's address, or on one pull request's header tabs.
Changing the address ends it, except a move between those header tabs; changing only the
hash never does.

**Page**: One render of a visit's markup: the Files view's, or a header tab's diffstat
slot. GitHub may replace it several times in one visit.

**Classic page**: A pull request's Files changed tab in GitHub's older form, at
`/pull/<n>/files`, or `/pull/<n>/commits/<sha>` for one commit, which GitHub shows to a
signed-out viewer or with its New Files Changed Experience preview off. gh-prism doesn't
split files into sections there; it opens a dialog that says why and shields review
comment authors who own changed files. _Avoid_: old page, legacy page

**Native tree**: GitHub's own file tree, kept mounted but hidden as the source of truth
for which files the sidebar lists and in what order. _Avoid_: GitHub tree, original tree

**Commit-filtered**: A pull request's Files view narrowed to one commit or a range of
commits.

### Sections

**Section**: One of five groups a changed file is listed in: Implementation, Tests, Docs &
Comments, Config, and Generated / lockfiles. _Avoid_: category, group, bucket

**Path section**: The section a file's path alone puts it in. _Avoid_: default section

**Rule section**: A section a rule can claim whatever the path says: Docs & Comments,
Tests, or Generated, which only the generated rule claims, and only whole.

### Placing files

**Hunk**: One block of a diff: changed lines plus a few unchanged lines around them.

**Head**: A changed file's contents at the diff head, read when a hunk rule needs more
than the patch, or in part to look for a generator's marker.

**Prefix**: The first few KiB of a changed file's head, read when only a generator's
marker is in question.

**Hunk rule**: A rule that claims hunks for a rule section by what they change, not where
the file lives, except that the docstring rule moves an Implementation or Tests file only
whole. There are two: the docstring rule and the inline-test rule. _Avoid_: classifier,
detector

**Generated rule**: The rule that claims a file whole for Generated when GitHub flags it
generated or a generator's marker heads its leading comment block. _Avoid_: detector

**Docstring-only change**: A hunk that changes only comments or docstrings. The docstring
rule claims it for Docs & Comments. In an Implementation or Tests file it claims the file
whole when every hunk is docstring-only; otherwise the hunk stays in the file's path
section while some other hunk stays there as code, and goes to Docs & Comments when none
does.

**Inline-test change**: A hunk whose changes all sit inside a source file's test blocks.
The inline-test rule claims it for Tests.

**Comment lines**: The changed lines in a hunk left in Implementation or Tests that the
comment scan confirms are comments or docstrings. They count toward Docs & Comments, in
the comment-lines sub-section.

**Comment-lines sub-section**: The sub-section at the end of Docs & Comments, headed
Comment lines, that lists each Implementation or Tests file with comment lines, counted by
them. Its files don't count toward Docs & Comments' own file count. _Avoid_: comment-lines
item, phantom item, phantom row

**Intent**: Where the hunk rules and the generated rule place a diff's files, once read. A
file it doesn't mention keeps its path section. _Avoid_: classification

**Pending intent**: Intent still being read, with its progress so far.

**Placement**: Where intent moves one file: whole, into one rule section, or split across
sections hunk by hunk.

**Share**: One section's part of a split file: the hunks placed there and the lines they
add and remove. _Avoid_: slice, part

**Partial**: The sidebar's word for an entry holding only part of its file's lines: a
share, an Implementation or Tests entry whose comment lines moved, or a comment-lines
sub-section entry. _Avoid_: share, in anything a reviewer reads

**Landing**: Every file's resolved place in the sections, whole or as shares, with each
section's line totals, built from intent or from paths alone.

**Path-only**: The fallback when intent can't be read, or when the view is commit-filtered
and the commit guide is off: every file keeps its path section. The sidebar says "Grouped
by path". _Avoid_: degraded mode

### Code owners

**Code owner**: A user, team, or email that the base branch's CODEOWNERS names for a
changed file, kept as its token (`@user`, `@org/team`). _Avoid_: owner, when the viewer's
own ownership is meant

**PR reviewer**: An account requested to review a pull request, or that submitted a review
of it, commenting included. Someone who only commented outside a review isn't one. A PR
reviewer owns the changed files whose code owners name them, a team GitHub says they
review for, or a team whose members GitHub lists them among. _UI copy_: "current
reviewer". _Avoid_: reviewer alone, which names the person reading the diff

**Owner filter**: gh-prism's narrowing of a pull request's files, in the sidebar and the
diff list, to the files one code owner owns, set by the `gh-prism-owner` query parameter,
which the owner section, a code owner's filter icon, and the code-owner popup and dialog's
"Show only their files" set. It applies while the sidebar and the code owners setting are
both on. _Avoid_: owned by, which names GitHub's own filter to the viewer's files

**Owner section**: The "Only files owned by…" group gh-prism adds to GitHub's file-tree
filter menu: "Me", standing in for GitHub's "Only files owned by you", then each PR
reviewer who owns a changed file, then the code owner the page filters by when none of
those is that owner. Picking a reviewer sets the owner filter. Unlike a **Section**, it
lists owners in GitHub's menu, not changed files in gh-prism's sidebar. _Avoid_: owner
menu

### What the reviewer sees

**Sidebar**: gh-prism's sectioned list of changed files, shown in place of the native
tree. _Avoid_: file tree, which is GitHub's

**Side**: The edge the sidebar docks on, left or right. _Avoid_: position

**Slide**: The sidebar's animated move when it switches sides, collapses, or expands.
_Avoid_: glide

**What's new**: The sidebar's block of the installed version's release notes, shown above
the sections after an update, from the first page the onboarding doesn't veil, until the
reviewer dismisses it or 3 days after it first shows. _Avoid_: section, changelog

**Onboarding**: The veil over a new user's sidebar sections that introduces gh-prism,
until they dismiss it; once dismissed, it never shows again in any of their tabs or synced
browsers. _Avoid_: cover (the diffs' cover until their order lands), reveal (see Reveal),
tour, welcome, intro (the Structural popup's term)

**Current file**: GitHub's `aria-current` file, shown as the sidebar's selected row. There
is at most one.

**On-screen file**: A file whose diff region shows below GitHub's sticky chrome. There can
be many. _Avoid_: in view

**Viewed file**: A file whose Viewed toggle on GitHub is pressed. The sidebar dims its
rows and never hides them, and once any file is Viewed, each section's header counts how
many of its files are Viewed; gh-prism stores none of this state. Only a page that offers
Viewed, a pull request's full Files changed view signed in, has Viewed files. _Avoid_:
reviewed file, seen

**Diff order**: The order gh-prism lays the diffs out in, matching the sidebar. Only the
visual order changes. _Avoid_: sort

**Reorderable**: A diff list whose order gh-prism can change. GitHub's virtualized lists
aren't.

**Reveal**: Bringing a clicked file's diff, or a share's first hunk, into view.

**Glide**: The smooth scroll that ends a reveal. _Avoid_: slide

**Conventional title**: A commit title that opens with a conventional commit prefix
gh-prism knows: a type such as `fix`, an optional scope in parentheses naming the area
changed, an optional `!` for a breaking change, then a colon.

**Type label**: The label a conventional title leads with in place of its prefix, naming
the type, such as Feature for `feat`. The label and the scope after it are the title's
badge. _Avoid_: tag; pill, which names the diffstat's per-section labels

**Diffstat**: A lines-changed counter gh-prism stands in for, the header's or a file
header's, shown as a breakout or a total. One view applies to every diffstat on the page.
A setting turns the stand-in off, leaving GitHub's counter.

**Breakout**: The diffstat view with one pill per section.

**Pill**: One section's label in the breakout: its icon and the lines it adds and removes.

**Total**: The diffstat view that shows GitHub's own count.

### The commit guide

**Commit guide**: gh-prism's optional mode, in beta, that shows a pull request's changes
one commit at a time, oldest first, each under its own message. It is a saved choice, off
until the reviewer turns it on. _Avoid_: tour, walkthrough, commit mode

**Open commit**: The one commit whose message and diffs the commit guide shows. Every
other commit is a row. There is at most one.

**Reviewed commit**: A commit the reviewer marked Reviewed in the commit guide. gh-prism
stores the mark, and GitHub knows nothing of it. _Avoid_: viewed commit, because Viewed is
GitHub's mark on a file

**Trip**: The commit guide's move from the diffs on screen to a commit's, or to every
change's. It ends when those diffs arrive, or early when the reader goes elsewhere.
_Avoid_: navigation

**Guide introduction**: The dialog that explains the commit guide, and the badge that
opens it: "New" until the reviewer opens the dialog or turns the guide on, then a question
mark. While the sidebar's onboarding shows, it is a question mark too. _Avoid_:
onboarding, which is the introduction over the sidebar

### Structural diffs

**Structural mode**: gh-prism's optional diff mode that compares a changed file's old and
new tokens and marks, on GitHub's own diff rows, only the tokens that changed. It is a
saved choice, off until the reviewer picks Structural; it applies in GitHub's Split layout
and turns off when GitHub's Unified layout is seen. _Avoid_: split, which is a placement
and GitHub's two-column layout; semantic diff; syntactic diff; difftastic mode

**Quiet row**: A diff row GitHub shows as added or deleted in which structural mode finds
no changed token, as in a line that was only reindented or reformatted. Structural mode
dims it. _Avoid_: dimmed row, unchanged row, whitespace-only row

**Mark**: The rounded highlight structural mode draws behind changed tokens. Changed
tokens with only whitespace between them share one mark. A marked line takes a quiet row's
fainter tint, so its marks are the only strong colour on it. A mark covers part of a line,
never all of it: a line changed in full has no mark, and GitHub's line tint, left at full
strength, shows it. _Avoid_: chip, pill, word mark (GitHub's own highlight)

**Changed block**: A run of consecutive diff rows that each hold an added or deleted line,
between two unchanged rows or a hunk's edge. _Avoid_: block alone (see Unit), change group

**Matching line**: The line on the other side of the same changed block that a line shares
the most matched tokens with, at least half the shorter line's; of the lines a line was
split onto, the first. In Split, structural mode re-pairs a changed block's rows so each
line sits opposite its matching line, keeping each side in file order. _Avoid_: partner
line, aligned line

**Re-pair**: To move a changed block's cells between its rows so each line sits opposite
its matching line. _Avoid_: pair, for the engine's matching of a named value's old and new
sides

**Unit**: In structural mode, a stretch of syntax that has its lines to itself: a syntax
node that starts at its line's first token and ends at its line's last, with the `;` that
ends it. A statement, a method, and a function are units. In a list that separates its
entries with commas, an entry on one line, such as a name in a wrapped import, is not, and
an entry on several lines is. _Avoid_: block (GitHub and Markdown both use it), node (a
unit can be a node and its `;`)

**Diff view control**: gh-prism's Unified, Split, and Structural control beside GitHub's
diff settings gear. It picks GitHub's layout, Unified or Split, or Structural mode;
picking a layout turns Structural mode off. _Avoid_: layout control, because "layout" is
GitHub's word for its two-way choice alone

**Engine**: What compares a changed file's old and new tokens for structural mode and
reports each version's changed tokens, or why it can't: no grammar for the file, a file
past its limits, or text of an indentation-sensitive language that parses with errors.
_Avoid_: differ, parser

**Head outline**: What a parse of a changed file's head tells the hunk rules: where its
multi-line comments and strings sit, and its test blocks. Used only in structural mode;
otherwise the hunk rules line-scan the head. _Avoid_: parse tree, syntax tree

### The Conversation panel

**Conversation panel**: A panel on the left edge of a pull request's Files changed tab
that shows the same pull request's Conversation tab, loaded from GitHub's own page. A
button at the left end of the toolbar opens and closes it. A setting turns the panel off.
Unpinned, it overlays the page. For a viewer GitHub serves its pull request overview in
that tab's place, the panel shows the overview and reads "Overview" on screen; the term
stays Conversation panel. _Avoid_: sidebar, drawer

**Pinned**: The Conversation panel's mode as the page's leftmost column, pushing the rest
of the page over instead of covering it. _Avoid_: docked, which is the sidebar's term

**Setting**: An on/off switch in gh-prism's settings view, such as one that turns a whole
feature off. A feature that follows a setting mounts and unmounts on open pages as it
changes; only the master switch waits for a page's next load. _Avoid_: option, preference

**Master switch**: The settings view's first setting, which turns gh-prism off on every
GitHub page from its next load. _Avoid_: kill switch, global toggle

**Settings view**: The popup gh-prism's toolbar icon opens, listing every setting as a
switch. _Avoid_: options page

**Preference**: A choice the reviewer makes on the page itself, which gh-prism remembers,
such as the sidebar's side or Wrap lines. _Avoid_: setting

## Flagged ambiguities

- "PR" also covers single commits wherever commit pages are supported, including names in
  the data path. Say diff ref unless only a pull request is meant.
- "Intent" also names the pending read and the rule sections. Intent is the result; say
  pending intent and rule section for the others.
- "Glide" also names the sidebar's move. The sidebar slides; a reveal glides. The
  view-transition helper in `ui/glide.ts`, which runs the sidebar's slide, is not the
  reveal's glide.
- "Cover" is the diffs' cover; the onboarding's is the veil.
- "Source" names both the background's fetcher of diffs and file contents, and where
  intent is read from and cached. Keep it for the fetcher.
- "Pin" also names a diff head's one commit and the Conversation panel's Pinned mode. Say
  diff pin for the base and head pair, and pinned for the Conversation panel's column.
- "Reviewed" is the commit guide's mark on a commit. GitHub's mark on a file is Viewed.
- "Reviewer" names the person reading a diff, and in `code-owners.ts` a PR reviewer.
  "Viewer" (`ownedByViewer`) is GitHub's word for the person reading the diff.
- "Sidebar" is only gh-prism's sectioned file list, never the Conversation panel, though
  both sit at a page edge.
- "Side" is the edge the sidebar docks on. A diff's two versions of a file are its old
  side and new side; never call either one "side" alone.
- The Docs & Comments section's key is `docs`. They are the same section.
- "Diff settings" is GitHub's gear menu, where gh-prism's preferences such as Wrap lines
  sit; a setting is only a switch in gh-prism's settings view.
