# gh-prism

gh-prism is a Chrome and Firefox extension that sorts a GitHub pull request's changed
files into sections, so you can review one part at a time. It started by copying how other
review tools split a pull request's lines changed, and has grown from there: it now also
works on commit pages and on a pull request's Conversation tab.

AI-assisted pull requests often look large when only a small part of them is
implementation, and gh-prism lets you review that part first. See
[what it does](#what-it-does).

Install it:

- Chrome:
  [Chrome Web Store](https://chromewebstore.google.com/detail/gh-prism-sectioned-pull-r/nbgincngpiakbeihobifpdahbhflplgh)
- Firefox: [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/gh-prism/)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" width="1408" alt="A pull request's Files changed tab with gh-prism. Beside the branch names are five lines-changed counts, one per section, and the sidebar on the right lists files under Implementation, Tests, and Docs & Comments, with render.rs marked Partial.">
</picture>

## What it does

gh-prism runs on commit pages and on a pull request's new Files changed tab
(`/pull/<number>/changes`), which GitHub offers as a feature preview; see
[Troubleshooting](#troubleshooting) to turn it on. Its code-owner shields also show on a
pull request's Conversation tab and beside review comment authors on Files changed, the
classic page included, and its lines-changed counts on the Conversation, Commits, and
Checks tabs.

### Sections in a sidebar

gh-prism replaces the file tree with a sidebar that sorts changed files into
Implementation, Tests, Docs & Comments, Config, and Generated / lockfiles. Turn it off in
gh-prism's settings to get GitHub's file tree and diff order back.

- A file whose changes belong in more than one section is listed under each, marked
  `Partial`.
- Comment-only changes count toward Docs & Comments. An Implementation or Tests file's
  comment lines are listed under **Comment lines**.
- The diffs follow the sidebar's order, except on very large pull requests, and clicking a
  section's heading collapses it.

<details>
<summary>Screenshot: the sidebar's five sections, each with its file count and lines changed</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/sections-dark.png">
  <img src="docs/images/sections-light.png" width="360" alt="The gh-prism sidebar with Implementation (3 files, render.rs marked Partial), Tests (2), Docs & Comments (4, ending in a Comment lines row), Config (2), and Generated / lockfiles (2), each with its lines added and removed.">
</picture>

</details>

### Code owners

On a pull request, a file with code owners shows a shield when you hover or focus its row.
Rest the pointer on the shield to see who owns the file, or click it for details. The
shield button at the left end of the Files changed toolbar lists every changed file by its
code owners, and marks the files no current reviewer owns. It sits after the Conversation
button when that button shows. The Code owners switch in gh-prism's settings turns all of
this off, and gh-prism then reads no code owners.

- On the Conversation tab, the shield beside a team or person in the Reviewers list lists
  the changed files they own. The shield button at the right end of the Reviewers heading
  lists every changed file by its code owners, as the toolbar button does.
- On the Conversation and Files changed tabs, the shield also shows beside a comment
  author who owns changed files, PR reviewer or not.
- **Only files owned by…** in the file tree's filter menu, or `gh-prism-owner=<owner>` in
  the Files changed URL, shows only one owner's files while the file sidebar is on. The
  owner is a team such as `org/team`, or a user's login.
- GitHub shows you teams only in your own organizations, so a user's filter leaves out
  files they own through a team you can't see.

<details>
<summary>Screenshot: a file's code-owner shield and the owners it lists</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/code-owners-dark.png">
  <img src="docs/images/code-owners-light.png" width="425" alt="The gh-prism sidebar with a shield on client.ts. Its popup reads Code owners, @excessive-dev/frontend, and Click the shield for details.">
</picture>

</details>

### Viewed tracking

Files you've marked Viewed are dimmed in every section, and each section's heading counts
them (`N/M`).

- Tick a row's checkbox, or Alt-click the row (Option-click on macOS), to mark the file
  Viewed. Do either again to unmark it.
- It stays in step with GitHub's own Viewed toggle.
- A click anywhere on a file header's blank area collapses or expands the file, as its
  chevron does. Either way, the diff folds up into the header and back out of it. With
  **Mark files viewed when collapsed** checked in gh-prism's diff settings group (off by
  default), collapsing a file marks it Viewed, and expanding it again unmarks it; a file
  you marked Viewed yourself stays viewed.

<details>
<summary>Screenshot: three files marked Viewed and each section's count</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/viewed-dark.png">
  <img src="docs/images/viewed-light.png" width="360" alt="The gh-prism sidebar with engine.rs and helpers.rs ticked and dimmed. The headings read Implementation 2/3, Tests 0/2, Docs & Comments 0/4, Config 0/2, and Generated / lockfiles 1/2, its collapsed section holding the ticked schema.rs.">
</picture>

</details>

### Lines changed by section

The lines-changed count in the header splits into one count per section. The Lines changed
by section switch in gh-prism's settings turns these counts off and leaves GitHub's own.

- It shows on Files changed and commit pages, and on a pull request's Conversation,
  Commits, and Checks tabs.
- Each file header splits that file's own count the same way.
- Click any of these counts to switch them all to GitHub's totals and back. gh-prism
  remembers your choice.

<details>
<summary>Screenshot: a pull request's header with one count per section</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/lines-changed-dark.png">
  <img src="docs/images/lines-changed-light.png" width="1248" alt="A pull request's header on the Overview tab. Beside the branch names are five counts, each with its section's icon: +6 −2, +12 −0, +6 −6, +2 −1, and +10 −1.">
</picture>

</details>

### Conversation panel

On Files changed, the Conversation button at the left end of the toolbar, or
<kbd>Shift</kbd>+<kbd>&#92;</kbd>, opens the pull request's Conversation tab in a panel on
the left, so you can read and reply to it without leaving the diffs. The Conversation
panel switch in gh-prism's settings turns it off and removes both the button and the key.

- Pin the panel to keep it open as a column beside the diffs, and drag its edge to resize
  it. Unpinned, it covers the page, and a click outside it or <kbd>Esc</kbd> closes it.
- Buttons in its header jump to the pull request's checks, and to its reviewers, labels,
  and projects.

<details>
<summary>Screenshot: the Overview tab pinned beside a pull request's diffs</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/conversation-dark.png">
  <img src="docs/images/conversation-light.png" width="950" alt="Files changed with the Overview panel pinned on the left. Its header holds the reviewers jump, the pressed pin, and close, over the merge box and the pull request's description. Beside it, the toolbar starts with the Conversation button and its Shift+backslash keycap.">
</picture>

</details>

### Commit pages

A commit message longer than its subject line renders as Markdown in a column beside its
diffs, and Older and Newer links step through its history.

- Drag the column's edge to resize it. **Show plain text** shows the message as GitHub
  does.
- The button at the left end of the toolbar above the diffs, a commit icon beside a
  <kbd>⇧&#92;</kbd> keycap, hides the message on every commit and shows it again. So does
  <kbd>Shift</kbd>+<kbd>&#92;</kbd>, unless you're typing.
- Press <kbd>Shift</kbd>+<kbd>J</kbd> for Older and <kbd>Shift</kbd>+<kbd>K</kbd> for
  Newer, unless you're typing.

<details>
<summary>Screenshot: a commit's message beside its diffs, its title led by a Feature label</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/commit-dark.png">
  <img src="docs/images/commit-light.png" width="1408" alt="Commit f98efef with Older and Newer beside its SHA and one lines-changed count per section it touches. On the left, under Show plain text, the message renders as a heading over a bulleted list; the heading opens with a Feature label and the scope owners in grey. The pressed message toggle, a commit icon beside a Shift+backslash keycap, starts the toolbar above the diffs.">
</picture>

</details>

### Commit guide (Beta)

Press **Commit guide** in the Files changed toolbar to read a pull request one commit at a
time, oldest first. Press it again to go back to every change at once. Each commit opens
with its own message, followed by GitHub's diffs for that commit alone, so you can comment
as usual. The guide is off until you turn it on, and gh-prism remembers the choice.

- Tick **Reviewed** on a commit, or press <kbd>Shift</kbd>+<kbd>R</kbd>, to close it and
  open the next one you haven't reviewed. GitHub offers no Viewed box on files while a
  commit is open, so you mark the whole commit instead. <kbd>Shift</kbd>+<kbd>J</kbd> and
  <kbd>Shift</kbd>+<kbd>K</kbd> open the next and previous commit. The keys do nothing
  while you're typing.
- gh-prism keeps your marks in this browser, and GitHub doesn't see them. A rebased commit
  counts as new, so it comes back unreviewed.
- The sidebar lists the commits around the open commit's files. Structural diffs are
  unavailable while the guide shows the commits, and it shows only a pull request's first
  250, because GitHub lists no more.

<details>
<summary>Screenshot: a pull request's first commit open in Commit guide, with the other commits listed in the sidebar</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/commit-guide-dark.png">
  <img src="docs/images/commit-guide-light.png" width="1408" alt="A pull request's Files changed with Commit guide pressed in the toolbar and 0 of 10 reviewed beside it. The first commit is open: its title, Group gh-prism's diff settings items, sits beside a Feature label, its size, and a Reviewed button with a Shift+R keycap, above its message and its first file's diff. The sidebar shows that commit above its Implementation and Tests files, with commits 2 to 4 and “6 more” pinned at the bottom.">
</picture>

</details>

### Structural diffs (Beta)

A control beside GitHub's diff settings gear, on a pull request's Files changed tab and on
a commit's page, picks how the diffs are drawn: **Unified**, **Split**, or **Structural**.
[What's a structural diff?](docs/STRUCTURAL-DIFFS.md) explains what Structural does and
links to example pull requests.

- Structural draws GitHub's Split layout and highlights the code that changed. A block
  added or removed whole, such as a function or a statement, or replaced by code that
  shares only stray tokens with it, shows only GitHub's line colour, with no highlight,
  and lines with a highlight, and lines whose change only reformats them, take a lighter
  tint. In a comment, a string, HTML or JSX text, a YAML value, a Markdown file, or a
  `.txt` file, it highlights the words that changed.
- It keeps GitHub's pairing of old and new lines, and doesn't mark code that moved.
- It works on Bash, C, C++, C#, CSS, Go, HTML, Java, JavaScript, JSON, Kotlin, Lua,
  Markdown, PHP, Python, Ruby, Rust, Swift, TOML, TSX, TypeScript, YAML, and `.txt` files,
  and leaves every other file as GitHub draws it. A file in a language it doesn't cover
  says so above its diff, with a **Request this language** link. The link opens a
  new-issue form on gh-prism's repository with the file's extension filled in, and nothing
  else about the file.
- While the control shows, GitHub's diff settings menu leaves out its own Layout choice,
  which the control replaces. On a window too narrow for the control, the menu offers
  Layout as before.
- gh-prism remembers the choice. Choosing Unified or Split turns Structural off, and so
  does choosing Unified from GitHub's own Layout menu. On a pull request filtered to one
  commit, Structural is unavailable. Structural is in beta, so it may have bugs.
- gh-prism adds **Wrap lines** in a "gh-prism" group at the end of GitHub's diff settings
  menu, checked by default. Uncheck it to keep each line of code on one line. Each file
  then scrolls sideways. In Split and Structural, both sides scroll together. gh-prism
  remembers the choice.
- The same group holds **Click anywhere on a line to comment**, off by default. When it's
  on, hovering a line you can comment on tints it and shows the pointer, and a click or a
  drag across lines opens GitHub's comment box for the line or the range. Hold Shift,
  which shows the text cursor, while you drag to select text instead. gh-prism only opens
  GitHub's own box, and never writes or posts a comment.

<details>
<summary>Screenshot: a Python file in Structural, with only the changed words highlighted</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/structural-dark.png">
  <img src="docs/images/structural-light.png" width="1280" alt="The toolbar's Diff view control, with Unified, Split, and Structural. Structural is pressed, leads with gh-prism's prism icon, and carries a Beta tag. The control sits beside GitHub's diff settings gear. Below, app/ledger.py in GitHub's split layout, where only the changed words of each edited line sit in a rounded highlight on a paler line colour, such as “integers in” becoming “whole” and the added “, never floats” in a comment. The added line “if amount:” is highlighted whole.">
</picture>

</details>

### Settings

Click gh-prism's icon in the browser toolbar to open its settings. The first switch turns
gh-prism off on every GitHub page, and applies when a page next loads. If any GitHub tab
is open, flipping it offers to reload those tabs. Every other switch applies to every open
GitHub tab at once, with no reload. The link at the bottom opens gh-prism's issue forms,
to report a bug or suggest a feature.

<details>
<summary>Screenshot: the settings view with its switches, gh-prism on GitHub, Conversation / Overview panel, File sidebar, Lines changed by section, Code owners, and Keycap hints, turned on</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-dark.png">
  <img src="docs/images/settings-light.png" width="400" alt="The gh-prism settings view, headed gh-prism Settings. A card at the top holds the gh-prism on GitHub switch, turned on, described as Turn it off to see GitHub's own pages. Below it, under a Features heading, a group holds five switches, all turned on: Conversation / Overview panel, described as Read and reply to a pull request's Conversation beside its diffs, from Files changed's toolbar or Shift+\; File sidebar, described as Groups changed files into sections and orders the diffs to match; Lines changed by section, described as Splits the lines-changed count in the header and each file header by section; Code owners, described as Shows who owns each changed file beside files, reviewers, and comment authors, and filters files by owner; and Keycap hints, described as Shows a control's key on it, such as Shift+J on Older. Off, every key still works. A footer links to Report a bug or suggest a feature.">
</picture>

</details>

## Install

Install gh-prism from the
[Chrome Web Store](https://chromewebstore.google.com/detail/gh-prism-sectioned-pull-r/nbgincngpiakbeihobifpdahbhflplgh)
or [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/gh-prism/), then
reload any GitHub tabs that were already open.

### Build from source

You need Git, Bun (a JavaScript runtime and package manager), and Chrome or Firefox. The
build uses Bun 1.4.2 and Node 24.21.0, the versions pinned in `mise.lock`.

1. Clone the repository, install its dependencies, and build it:

   ```bash
   git clone https://github.com/macintacos/gh-prism-extension.git
   cd gh-prism-extension
   bun install
   bun run build
   ```

   If Bun comes from mise, a tool version manager, and fails with an untrusted-config
   error, run `mise trust` in the clone, then rerun the command.
2. Load the build into your browser:
   - **Chrome:** open `chrome://extensions` and turn on **Developer mode**. Click
     **Load unpacked** and choose the clone's `.output/chrome-mv3` folder. The picker
     hides folders whose names start with a dot. Press
     <kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>.</kbd> on macOS, or
     <kbd>Ctrl</kbd>+<kbd>H</kbd> on Linux, to show them.
   - **Firefox:** open `about:debugging#/runtime/this-firefox`, click
     **Load Temporary Add-on…**, and choose the clone's
     `.output/firefox-mv3/manifest.json`. Firefox removes a temporary add-on when it
     quits, so load it again after a restart. If Firefox lists gh-prism without access to
     github.com, turn it on in `about:addons` → gh-prism → **Permissions**.
3. Reload any GitHub tabs that were already open.

To update, run `git pull`, `bun install`, and `bun run build` in the clone. Then click the
reload button on gh-prism's card in `chrome://extensions`, or **Reload** on gh-prism's
entry in `about:debugging`, and reload your GitHub tabs.

To rebuild a release from its sources zip, unzip it, then run
`bun install --frozen-lockfile` and `bun run build`. The Firefox build is
`.output/firefox-mv3`. A release build also sets `WXT_RELEASE_NOTES` to that version's
GitHub Release notes, which only fill the sidebar's What's new in
`content-scripts/content.js`. To match a release byte for byte, build with
`WXT_RELEASE_NOTES` set to that version's GitHub Release notes. The rebuild also
reproduces the structural engine's WebAssembly, the `.wasm` files under
`.output/firefox-mv3/structural/`. Each is copied unmodified from the npm package
`bun.lock` pins: `web-tree-sitter` and one grammar package per language. No npm package
carries the Markdown and Swift grammars, so `bun install` downloads those two from their
projects' GitHub releases into `.grammars/` and refuses a file whose SHA-256 differs from
the one [`utils/structural/packaged.ts`](utils/structural/packaged.ts) pins. No binary is
committed.

Upgrading the engine or adding a grammar:

1. Upgrade `web-tree-sitter` and the grammar packages together, to exact versions, because
   a grammar's ABI must be one the runtime loads. For a downloaded grammar, change its
   version, URL, and SHA-256 in `FETCHED_WASM`. The engine suite parses with every
   grammar, so `mise run test structural` fails on a mismatch.
2. For a new grammar, add its extensions to
   [`utils/structural/grammar.ts`](utils/structural/grammar.ts), its file to
   `utils/structural/packaged.ts`, and a row for it in
   [`tests/utils/structural/languages.test.ts`](tests/utils/structural/languages.test.ts).
3. Regenerate or drop `patches/web-tree-sitter@<version>.patch`, per
   [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) § Patched dependencies.
4. Update [`public/third-party-notices.txt`](public/third-party-notices.txt).
5. Run `mise run lint-firefox` and expect no warnings.
6. Build the Firefox sources zip and run the sources check: `bunx wxt zip -b firefox`,
   then `bun scripts/tasks/cli.ts check-sources`. It rebuilds from the zip and fails on
   any difference, the `.wasm` files included.

## Permissions

gh-prism needs no token or setup, because it reads through your signed-in GitHub session.
It sees only what your account can see.

It asks your browser for access to only these hosts:

- `https://github.com/*`: it runs on every GitHub page, so it catches GitHub's in-page
  navigation, and acts only on pull request and commit pages. It reads a pull request's or
  commit's diff and file contents, and a pull request's code owners and reviewers. While
  Commit guide is on, it reads the pull request's commits and how much each one changes.
  It reads each owning team's members, to tell who owns files through a team. On a commit
  page, it asks GitHub's commit search which commit comes next. When search finds none, it
  reads the branches that hold the commit and the first branch's commits. After you flip
  the settings view's first switch, it finds your open GitHub tabs, and it reloads them if
  you ask.
- `https://patch-diff.githubusercontent.com/*`: where GitHub redirects diff downloads.
- `https://raw.githubusercontent.com/*`: where GitHub serves raw files. gh-prism reads a
  public repository's files there directly, without your cookies, and a private one's
  through GitHub's redirect.

It also lets the Conversation panel show a pull request's Conversation tab in Files
changed. GitHub refuses to be shown inside another page, so gh-prism lifts that refusal
only for the panel's frame in that tab, and keeps the rest of GitHub's security policy.

It also uses the browser's extension storage. When Chrome sync or Firefox Sync is on, it
syncs these to your other computers:

- Which side the sidebar is on.
- Whether lines changed by section is on, and whether the header shows it or GitHub's
  total.
- Whether a commit's message shows as Markdown or plain text.
- Whether the Conversation panel is on, whether it's pinned, and whether it's open.
- Whether you hid the commit message.
- Whether Structural mode is on.
- Whether Commit guide is on, and whether you've seen its introduction.
- Whether diffs wrap long lines.
- Whether you've revealed the sidebar past its first-run introduction.
- Whether clicking a line opens a comment box.
- Whether collapsing a file marks it Viewed.
- Whether the file sidebar is on.
- Whether code owner features are on.
- Whether keycap hints are on.
- Whether gh-prism is on.

It keeps these on this computer only:

- The width of the commit message column.
- The width of the pinned Conversation panel.
- The width of the file tree's panel on narrower windows.
- Whether you closed the dialog on GitHub's classic Files changed tab.
- Whether you closed the popup announcing Structural diffs.
- Whether gh-prism was installed on this computer after its first-run introduction
  shipped.
- Which version's release notes, shown in the sidebar after an update, you dismissed or
  first saw, and when.
- Which commits you marked Reviewed in Commit guide, for the last 100 pull requests you
  marked any on.
- Which section it put each file in, for the diffs and pull requests it read most
  recently.

## Troubleshooting

- **No sections appear.** Reload the page, because tabs open before gh-prism was installed
  or reloaded don't run it. Then check that the URL contains `/pull/<number>/changes` or
  `/commit/<sha>`.
- **The Files changed tab looks like plain GitHub, and its URL ends in `/files` or
  `/commits/<sha>`.** That is GitHub's classic page, where gh-prism only shows a dialog
  and the shields beside review comments. To reopen the dialog, click
  **Why is gh-prism off?** in the toolbar above the files. Sign in to GitHub. If you are
  signed in, turn on the **New Files Changed Experience** preview: click your profile
  picture, click **Feature preview**, choose **New Files Changed Experience**, and click
  **Enable**. GitHub Docs covers this in
  [Exploring early access releases with feature preview](https://docs.github.com/en/get-started/using-github/exploring-early-access-releases-with-feature-preview).
- **gh-prism asks you to sign in while you're signed in.** Check that you're signed in to
  GitHub in the Chrome profile gh-prism is installed in, then reload. Chrome's "Block
  third-party cookies" setting is untested with gh-prism.
- **Firefox groups files by path and asks you to sign in.** gh-prism reads GitHub with the
  sign-in cookie Firefox sends to github.com. When Firefox withholds it, as in a container
  tab not signed in to GitHub or under strict Enhanced Tracking Protection, gh-prism
  groups files by path instead of sorting them into sections. Sign in to GitHub in that
  container, or turn off Enhanced Tracking Protection for github.com from the shield in
  the address bar, then reload.
- **gh-prism put a file in the wrong section.** Click **Report a miscategorized file**,
  the report icon beside the file tree's filter button. It opens a new-issue form on
  gh-prism's repository with your gh-prism version filled in, and, on a public repository
  only, the diff's URL.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) to set up a clone, and [docs/](docs/README.md) for
how gh-prism works.

## License

gh-prism is released under the [MIT License](LICENSE). The extension bundles third-party
software for structural diffing under its own licences, listed in
[`public/third-party-notices.txt`](public/third-party-notices.txt), which ships in the
extension.
