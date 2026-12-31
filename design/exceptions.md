# gh-prism design exceptions

*Audience: coding agents changing how gh-prism looks, moves, or reads, and the people who
maintain its design direction.*

The `/taste` skill starts every repo from the same defaults, the maintainer's design taste
across projects. gh-prism departs from those defaults on purpose in the places below. Each
entry names the default it replaces and why, so `/taste review` and a human reviewer read
the departure as intended.

- **Palette: Primer's, not a palette of gh-prism's own.** The default is a palette with
  near-black and warm-light grounds. gh-prism paints inside GitHub's page, where grounds
  of its own would clash with the page around them, and Primer's variables already follow
  the reviewer's theme.
- **Colour: a type label takes GitHub's label colours, not Primer's variables.**
  `brief.md` takes every colour from a Primer variable. A conventional commit's type label
  (`patterns.md` § Conventional commit titles) takes the labels Refined GitHub draws on a
  commits list, because the maintainer asked for them. Its colours are the fixed RGB
  values of GitHub's default issue labels, which no Primer variable holds. GitHub's own
  label rules still paint them, so they follow the reviewer's theme. The label's text
  names the type, so colour is never the only signal.
- **Faces: GitHub's font stacks, not Berkeley Mono for code.** Reviewers don't have
  Berkeley Mono installed. A file name in the sidebar should also match its diff header,
  which GitHub sets in its own monospace stack.
- **Line length: wider than 80 characters in the commit guide's message, not 45–75.** The
  default holds prose to 45–75 characters a line, 80 at most. The maintainer asked for a
  wide message. It shares a wide column with the diffs it explains, and most bodies are a
  few lines long. At 80 characters, a hard-wrapped body still looks hard-wrapped after it
  reflows. `decisions.md` has the pick.
- **Radius: one medium radius for sections and their controls, not a 12px, 6px, and 3px
  hierarchy.** A 12px section looked too round beside GitHub's file cards, which use the
  same medium radius.
- **Motion: a 240 ms decelerating open and a 160 ms close, not 240 ms `ease-out` both
  ways.** Reviewers fold sections often, and a close as slow as the open reads as lag.
- **Motion: a truncated name's reveal loops, not a brief motion.** The default keeps
  motion brief and never animates a repeated action. The scroll runs only while the
  reviewer holds a row on hover or focus, which they do to read it.
- **Motion: the commit guide's "New" badge moves by itself.** The default moves only to
  confirm an action or show a state change. The badge's glow breathes five times, because
  the maintainer asked for a glowing call to action on a first run. It does so on a tab's
  first page only, and holds still under reduced motion.
- **Key hints: in the tooltip, not on the control.** The default puts a keycap on every
  control. GitHub shows its own shortcuts in tooltips, and keycaps at rest would make the
  sidebar louder than the page around it. Seven controls are exceptions to this rule,
  because the maintainer asked for keys a reader can see without hovering: a commit's
  Older and Newer, the Conversation button (⇧\), the commit message toggle (⇧\), GitHub's
  file-tree toggle (\), and the commit guide's Reviewed and the button after its diffs (⇧R
  both). Each shows its key as a keycap at rest unless the reviewer turns keycap hints off
  in the settings view. Every other control keeps its key in its tooltip.
- **Keys: no `?` help and no `/` search.** The default binds both. On this page, GitHub
  binds `?` to its shortcut list and `/` to search, and gh-prism takes no key GitHub
  binds.
- **Sound: none, not on by default.** gh-prism runs inside github.com, where a sound would
  surprise the reviewer. Every change gh-prism makes is already visible, so a sound would
  add nothing, and the settings view has no switch to turn one on.
- **Section edge: a different Primer variable per theme.** Every other colour gh-prism
  paints, except the file icons, is one Primer variable that GitHub themes. The edge needs
  a darker ground in a dark theme, because the border variable it mixes into in a light
  theme would brighten the section. `tokens.md` § Section edge has the recipe.
- **Header icons: grey until hover, not in their section's hue.** `patterns.md` gives
  every section's icon its hue. Beside GitHub's own header controls, hued icons pulled the
  eye away from the review, so the header counter's icons, and each file header's
  counter's, stay `--fgColor-muted` until the counter is hovered or focused. The sidebar's
  icons keep their hue.
- **Keycap edges: GitHub's, below the 3:1 floor.** gh-prism's keycaps take GitHub's own
  `kbd` rule, whose border and raised bottom edge are `--borderColor-neutral-muted`: 1.2:1
  against Older's and Newer's buttons in a light theme and 1.3:1 in a dark one. The
  Conversation button's and the tree toggle's keycaps sit on the default Button's
  `--button-default-bgColor-rest` fill, the same fill as Older's and Newer's. The commit
  message toggle's keycap sits on that fill too, or on `--button-default-bgColor-active`
  while the message shows, as the tree toggle's does while its tree shows. The keycap's
  text holds the text floor, and the keycap is no control of its own, so its edge only
  frames a key that already reads.
- **Header hairlines: decoration, below the 3:1 floor.** The floor holds hairlines to 3:1.
  The short rules between the pills of the header counter and each file header's counter
  only echo the spacing and icons that already separate the sections, so they stay
  `--borderColor-default`. `decisions.md` has the pick.
- **Team box edges: Primer's Box border, below the 3:1 floor.** The floor holds non-text
  UI to 3:1. Each team's box in the code owner details dialog takes Primer's Box border,
  `--borderColor-default`, which is 1.43:1 against `--overlay-bgColor` in a light theme
  and 2.09:1 in a dark one. The rules inside the box stay below the floor too: the
  header's bottom border takes the same token, and the footer's `--borderColor-muted` rule
  is 1.28:1 and 1.57:1. The box is no control, and the edge isn't what groups the team.
  The header row puts the team's avatar, name, and member count above its members, and the
  boxes sit 12px apart where the rows inside sit 4px apart. The header's `--bgColor-muted`
  fill only echoes the edge, at 1.06:1 and 1.19:1. `decisions.md` has the pick.
- **Settings view edges: Primer's Box border, below the 3:1 floor.** The floor holds
  non-text UI to 3:1. In the settings view, the master switch's card, the Features group,
  the header's bottom rule, and the footer's top rule take Primer's Box border,
  `--borderColor-default`, which is 1.43:1 against `--bgColor-default` in a light theme
  and 1.92:1 in a dark one. The rules between the group's rows take `--borderColor-muted`,
  1.28:1 and 1.52:1. None of them is a control, and none is what sets the master switch
  apart from the switches it governs: its title-size label, its medium switch, the
  "Features" heading, and the 20px between the card and that heading do. Each switch's own
  edges hold 3:1 (`patterns.md` § Switches). The header's and footer's `--bgColor-muted`
  fill only echoes their rules, at 1.06:1 in a light theme and 1.09:1 in a dark one.
  `decisions.md` has the pick.
