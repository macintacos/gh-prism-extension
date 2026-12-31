# Styling Rules

*Audience: coding agents changing gh-prism's styles, and the people who maintain these
rules.*

These rules govern every sheet under `entrypoints/content/` (`**/*.css`), the shared token
sheet [`entrypoints/content/ui/tailwind.css`](../../entrypoints/content/ui/tailwind.css),
the settings view's sheet
[`entrypoints/popup/popup.css`](../../entrypoints/popup/popup.css), and any TypeScript
that imports a sheet or writes `tw:` classes. Rules about the GitHub markup a sheet
targets are in [`github-rules.md`](github-rules.md).

## Utilities

- **Style new UI with Tailwind CSS v4 utilities carrying the `tw:` prefix.** The prefix
  keeps gh-prism's classes from colliding with GitHub's.
- **Write each class name whole and literal, and the classes only one element uses beside
  its `gh-prism-*` name.** Tailwind finds classes by scanning source text, so a class name
  built from pieces never gets generated.
- **Draw a Primer Button that [`ui/button.ts`](../../entrypoints/content/ui/button.ts)
  holds from its class string.** Add what only that button needs after the shared string,
  and `@source` `ui/button.ts` in the sheet that styles it. Move a variant there once a
  second module draws it.
- **Take colors, radii, and type from the Primer tokens in `ui/tailwind.css`, and space on
  the 4px scale.** The tokens follow GitHub's theme, so no element needs a `dark:`
  variant.
- **Never put a shorthand utility beside one of its longhands on one element**
  (`tw:p-0 tw:px-2`). One sheet orders a shorthand before its longhands, but every sheet
  carries its own copy, and a later-mounted sheet's shorthand beats an earlier sheet's
  longhand.

## Sheets

- **Put each feature's sheet beside its module, opening with an `@import` of
  `ui/tailwind.css` with `prefix(tw)`.** Each sheet carries its own copy of the utilities
  it uses.
- **Put a partial that several features' sheets share in `ui/` beside its module, as plain
  CSS with no Tailwind import of its own, and `@import` it right after `ui/tailwind.css`
  in each sheet.** [`ui/reveal.css`](../../entrypoints/content/ui/reveal.css) is the
  model: its selectors start at `:host` or `.gh-prism-sections`, so they match in a shadow
  root and only gh-prism's own markup in the light DOM.
- **Give a builder that several features mount no `tw:` classes, and keep all its styling
  in its `ui/` partial, so no host sheet `@source`s it.**
  [`ui/mark.ts`](../../entrypoints/content/ui/mark.ts) is the model. A host places it with
  a hand-written rule more specific than the partial's, such as
  `.gh-prism-commit-column > .gh-prism-mark`, never a utility: utilities are unlayered
  single classes, and the partial is imported after them, so its base rules win a tie.
- **Draw a tooltip with a class from
  [`ui/tooltip.css`](../../entrypoints/content/ui/tooltip.css), and `@import` that partial
  in the control's sheet.** The class also positions the control, so the tooltip is placed
  against it. Its rules sit in `:where()`, so any class rule in that sheet adjusts them,
  whichever sheet mounts last.
- **`@source` every module whose classes land on elements the sheet styles.** Tailwind
  generates only the classes it finds in those sources. A module whose classes land in
  other sheets has no sheet of its own, so every caller's sheet `@source`s it:
  [`ui/line-counts.ts`](../../entrypoints/content/ui/line-counts.ts) is `@source`d by both
  `header/diffstat-view.css` and `sidebar/sections-view.css`.
- **In a content script, import a sheet with `?inline`, never a plain import, and say why
  in a comment on the import.** A plain import ships the sheet in the manifest, where it
  styles every github.com page. The `?inline` string mounts where its feature lives: the
  head sheets as a `<style>` removed on abort, the loading view's inside its root, and the
  section tree's in its shadow root.
- **Import `popup/popup.css` plainly from its page script, `popup/main.ts`.** The settings
  view is an extension page, not a GitHub page, so its sheet styles nothing else. No
  GitHub page sits under it to define Primer's variables or set the canvas, so the sheet
  brings its own, in this order:

  1. Primer's theme, typography, and size files from `@primer/primitives`.
  2. `ui/tailwind.css` with `prefix(tw)`, then `ui/mark.css`, and an `@source` each of
     `settings-view.ts` and `ui/button.ts`.
  3. A base of its own for `body`: the canvas, text colour, and type.

  Primer's theme files scope every colour to `data-color-mode`, `data-light-theme`, and
  `data-dark-theme`, so the page's `<html>` carries all three. Check those attributes when
  you upgrade `@primer/primitives`.
- **Keep rules that target GitHub's markup, keyframes, pseudo-elements, and parent-driven
  states as plain CSS in the sheet, and list each GitHub selector in the sheet's
  `GitHub hooks:` header.** Utilities can't express these, and the header is where an
  agent finds every place GitHub's markup can break the sheet.
- **Expect utilities to be unlayered, with no preflight.**
  [`ui/tailwind.css`](../../entrypoints/content/ui/tailwind.css) imports
  `tailwindcss/utilities.css` alone, so utilities meet GitHub's unlayered rules on
  specificity and nothing resets GitHub's page.
- **Raise `build.cssTarget` in [`wxt.config.ts`](../../wxt.config.ts) rather than let the
  build rewrite a CSS feature.** The build's CSS minifier, Lightning CSS, rewrites any
  feature that target lacks and can emulate. Its rewrite of `light-dark()` reads only a
  `color-scheme` set in gh-prism's own sheets, never GitHub's, so the section edge would
  lose its theme. After using a feature newer than the target, check the built sheet in
  `.output/chrome-mv3/`.
- **Set a scroll-driven animation through its longhands, never the `animation`
  shorthand.** Lightning CSS folds an `animation-timeline` written after the shorthand
  into it, and Chrome drops a shorthand that sets a timeline, so the animation never runs.
  It leaves longhands apart.

## Overrides

- **Override a utility with a hand-written rule only by higher specificity, never by
  coming later.** Sheets mount in feature order and each carries its own utilities, so a
  later sheet's copy of a utility can outrank an earlier hand-written rule.
- **Keep a declaration that a `@media`, `@container`, or reduced-motion block overrides as
  CSS on its base rule.** As a utility it could outrank the override.
- **Put no display utility on a `<dialog>` or on an element the `hidden` attribute
  toggles.** Their `display: none` comes from the user-agent sheet, which any author rule
  beats, so `tw:flex` on a closed dialog shows it. The same holds for a `[popover]`: give
  it its display through `tw:open:` (Tailwind 4 matches `:popover-open`), as both code
  owner hover cards do.
- **In the section tree's shadow root, use no utility that reads a `--tw-*` variable.**
  Shadow roots ignore `@property`, so those variables have no initial value. That rules
  out border, outline, shadow, ring, transform, gradient, leading, font-weight, and
  tabular-nums utilities there.
- **In the section tree, give no part of a row a transform, including one @pierre/trees
  sets.** While a folder's icon fades on hover, Chrome lifts every row painted after a
  transformed part into a layer of its own, and their text shifts by a fraction of a pixel
  until the fade ends. `section-tree.css` clears the library's nudge on each hairline
  piece for this. A collapsed folder's turned chevron is the one left, and its name still
  shifts while its icon fades.
- **Keep `:host { color-scheme: inherit; }` in the section tree's sheet.** @pierre/trees
  sets `color-scheme: light dark` on its host, so without the override the library's
  `light-dark()` palette, which colors the file icons, follows the OS instead of GitHub's
  theme. The file icons keep that palette rather than Primer tokens.

## Selector cost

- **Never put `:has()` left of a combinator in a rule that can match GitHub's diffs, not
  even behind a gating attribute.** Chrome re-checks such a `:has()` on every change under
  its anchor and restyles everything the rule could reach. Hovering a diff line mounts
  GitHub's "+", so a `:has()` on the diff list cost a commit page 25 s of style recalc
  over four hover sweeps, against 42 ms without gh-prism, and the hover tint trailed the
  pointer. The cost outlives the rule: one that applied only while
  `html[data-gh-prism-diffs="covered"]` stayed as slow after the cover lifted. Put
  `:has()` on the rule's subject, as `diffEntries` in
  [`files-page.ts`](../../entrypoints/content/files-page.ts) does.
- **Lead a subject that walks siblings with a cheap test of its place.** Chrome matches
  the subject first, so `A ~ :not(B)` walks back over the earlier siblings of every
  element on the page. `afterEntries` leads with `:is(<list> > *)`, so only the list's
  children walk.
- **Check a selector's cost in a real browser.** happy-dom keeps only the first compound
  inside `:is()`, `:where()`, and `:has()`, so a unit test can pin such a rule's text but
  not its matching. Read `RecalcStyleDuration` from the DevTools protocol's
  `Performance.getMetrics` around a scripted sweep of the pointer down a long diff, with
  and without gh-prism loaded.

## Testing styles

Vitest stubs every CSS import unless the sheet is opted in; see
[`testing-rules.md`](testing-rules.md#vitest-and-happy-dom).
