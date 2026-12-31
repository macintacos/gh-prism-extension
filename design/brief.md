# gh-prism design brief

*Audience: coding agents changing how gh-prism looks, moves, or reads, and the people who
maintain its design direction.*

## The direction

gh-prism is a guest in GitHub's page, so it looks native to Primer, GitHub's design
system. It has an identity of its own in three places: the five section hues; the
spectrum, a band of all five hues that shows where gh-prism announces itself; and the
mark, the toolbar icon's prism, small and muted, on each of gh-prism's panels, dialogs,
popups, and tooltips. Everything else follows the GitHub page around it, in light and
dark.

gh-prism stays out of the reviewer's way. The sidebar is quiet at rest, left-aligned, and
dense without feeling cramped. Detail such as a chevron, a tooltip, or a key appears on
hover and focus, so a reviewer who never looks for it never sees it.

## Principles

- **Take every colour, face, size, and radius from Primer.** GitHub themes Primer's
  variables, so an element built from them follows the reviewer's theme with no variant of
  its own. The file icons are one exception, in `tokens.md` § Colour; a conventional
  commit's type label is the other, in `exceptions.md`. The settings view, an extension
  page, can't see GitHub's theme, so it reads the same variables from Primer's published
  tokens and follows the browser's light or dark preference.
- **Spend colour on four things only: sections, file types, lines added or removed, and a
  conventional commit's type label.** A file type's colour is its icon's, such as Rust's
  or npm's. Git status colours stay off file names and icons, because a coloured name
  would read as one of the four.
- **Dim a Viewed file within the text floors; never hide it.** A reviewer returns to
  Viewed files, and a hidden row would change the list they are scanning. The ticked box
  marks Viewed too, so the dimming is never the only signal.
- **Keep controls quiet at rest, and show their detail on hover and focus.** A section's
  icon gives way to its chevron, and a control's tooltip names its action and key. Focus
  shows the same detail as hover, so a keyboard user gets it too. A commit's Older and
  Newer, the Conversation button, the commit message toggle, the file-tree toggle, and the
  commit guide's Reviewed and the button after its diffs are the exceptions: by default
  each shows its key as a keycap at rest, so a reader sees the keys without hovering,
  because the maintainer asked for it. The keycap hints setting in the settings view turns
  those keycaps off. Every key still works, and gh-prism's own controls still name their
  keys in their tooltips.
- **Move only to confirm an action or show a state change.** Keep motion brief, never
  block input on it, and let a frequent action such as stepping through files with `j`
  land without a flourish. The one exception: a truncated name in the sidebar scrolls back
  and forth after a short hold of hover or focus (`tokens.md` § Motion), until the pointer
  or focus leaves.
- **Show the key a control takes in its tooltip, and never take a key GitHub binds on the
  page.** GitHub binds `?` to its shortcut list and `/` to search. gh-prism binds `j` and
  `k` to step through files in the sidebar's order, Shift+J and Shift+K to follow a
  commit's Older and Newer links or to open the commit guide's next and previous commit,
  Shift+R to mark the guide's open commit reviewed and go on, `\` to collapse and expand
  the file tree, and Shift+\ to open and close the Conversation panel on a pull request,
  or to hide and show the message on a commit's page.
- **Play no sound.** gh-prism runs inside github.com, where a sound would surprise the
  reviewer.
- **Say an empty or degraded state in one plain sentence, with no illustration and no
  icon.** The sidebar's "Grouped by path" notices are the model.
- **Hold a loading view back 150 ms, then show the spectrum with a label and a count.** A
  cached answer lands within 150 ms, so it never flashes a loading view, unless the owner
  filter is still waiting on the code owners.

## Floors

These floors hold for every change, and no design choice trades them away:

- Text holds 4.5:1 contrast against its background, and body text holds 7:1. Only large
  text and non-text UI, such as icons, hairlines, and the Viewed box, drop to 3:1.
- Colour is never the only signal.
- Targets are at least 24px, and focus is always visible.
- Under reduced motion, nothing moves on its own. An effect that only follows the
  reviewer's scroll, such as the what's-new notes' fade, isn't motion and stays.
- Text survives resizing to 200%.
- Check against the Web Content Accessibility Guidelines (WCAG) 2.2, with APCA (the
  contrast model proposed for WCAG 3) as an advisory second read.
