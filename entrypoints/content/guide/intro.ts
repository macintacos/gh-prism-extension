/**
 * Introduces Commit guide beside its button: a "New" badge until the reader first opens it or turns
 * the guide on, then a quiet question mark. Either opens a dialog that shows the guide at work on a
 * small example, and what makes a pull request read well in it.
 */

import { el, icon, X_ICON } from "../ui/dom";
import { prismMark } from "../ui/mark";
// ?inline: a plain import would ship in the manifest, styling every github.com page.
import css from "./intro.css?inline";
import { reviewBox } from "./review-box";

/** Whether the guide is still news. One per tab, so it carries to the next page. */
export interface GuideIntroChoice {
  seen: boolean;
  /** Whether the reader is still meeting gh-prism itself, so the guide's news waits its turn. */
  readonly waits?: boolean;
  /** Whether a page of this tab has drawn the badge, which draws the eye only once. */
  drawn?: boolean;
}

export interface GuideIntroOptions {
  readonly choice: GuideIntroChoice;
  /** Remembers that the guide is no longer news. */
  readonly save: () => void;
}

/** Octicons 19.15.0 (MIT, GitHub Inc.): question. */
const QUESTION =
  "M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.92 6.085h.001a.749.749 0 1 1-1.342-.67c.169-.339.436-.701.849-.977C6.845 4.16 7.369 4 8 4a2.756 2.756 0 0 1 1.637.525c.503.377.863.965.863 1.725 0 .448-.115.83-.329 1.15-.205.307-.47.513-.692.662-.109.072-.22.138-.313.195l-.006.004a6.24 6.24 0 0 0-.26.16.952.952 0 0 0-.276.245.75.75 0 0 1-1.248-.832c.184-.264.42-.489.692-.661.103-.067.207-.132.313-.195l.007-.004c.1-.061.182-.11.258-.161a.969.969 0 0 0 .277-.245C8.96 6.514 9 6.427 9 6.25a.612.612 0 0 0-.262-.525A1.27 1.27 0 0 0 8 5.5c-.369 0-.595.09-.74.187a1.01 1.01 0 0 0-.34.398ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z";

/** Marks the guide as no longer news, saving it the first time. */
export function settleIntro({ choice, save }: GuideIntroOptions): void {
  if (choice.seen) return;
  choice.seen = true;
  save();
}

/**
 * The badge or question mark, for the toolbar, whose dialog lasts until `signal` aborts. Unless
 * `guiding` already, the dialog offers to `start` the guide.
 */
export function guideIntro(
  doc: Document,
  signal: AbortSignal,
  options: GuideIntroOptions & { readonly guiding: boolean; readonly start: () => void },
): HTMLButtonElement {
  const { choice, guiding, start } = options;
  const style = Object.assign(doc.createElement("style"), { textContent: css });
  const button = el(doc, "button", "gh-prism-guide-about gh-prism-tipped");
  button.type = "button";
  button.setAttribute("aria-haspopup", "dialog");
  const isNews = () => !choice.seen && !choice.waits;
  const drawFace = () => {
    const news = isNews();
    button.toggleAttribute("data-new", news);
    button.setAttribute("aria-label", news ? "New: about Commit guide" : "About Commit guide");
    button.replaceChildren(news ? "New" : icon(doc, QUESTION, {}));
    // The badge draws its face with the ::after a tooltip would take.
    if (news) delete button.dataset.tip;
    else button.dataset.tip = "About Commit guide";
  };
  drawFace();
  button.toggleAttribute("data-steady", choice.drawn === true);
  if (isNews()) choice.drawn = true;

  const example = exampleOf(doc);
  const dialog = introDialog(doc, { example: example.root, start: guiding ? undefined : start });
  button.addEventListener("click", () => {
    const from = button.getBoundingClientRect();
    doc.body.append(dialog);
    dialog.showModal();
    growFrom(dialog, from);
    example.play();

    settleIntro(options);
    drawFace();
  });
  dialog.addEventListener("close", example.stop);

  doc.head.append(style);
  signal.addEventListener("abort", () => {
    example.stop();
    for (const node of [style, dialog, button]) node.remove();
  });
  return button;
}

/** Has `dialog` grow out of the box it was opened from. */
function growFrom(dialog: HTMLElement, from: DOMRect): void {
  const { offsetLeft, offsetTop } = dialog;
  const x = from.left + from.width / 2 - offsetLeft;
  const y = from.top + from.height / 2 - offsetTop;
  dialog.style.transformOrigin = `${x}px ${y}px`;
}

const TITLE_ID = "gh-prism-guide-intro-title";

const TIPS = [
  ["One idea per commit", "Small, complete steps are easy to follow, and easy to revert."],
  ["Say why in the body", "It becomes the text above that commit's changes."],
  ["Fold in the fixes", 'Squash "address review" into the commit it corrects.'],
] as const;

// Primer's medium Button, primary and invisible.
const BUTTON =
  "tw:inline-flex tw:items-center tw:h-[var(--control-medium-size,32px)] tw:px-3 tw:rounded-medium tw:text-body-medium tw:font-medium tw:[font-family:inherit] tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:outline-offset-2";
const PRIMARY = `${BUTTON} tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-primary-borderColor-rest)] tw:bg-[var(--button-primary-bgColor-rest)] tw:text-[color:var(--button-primary-fgColor-rest)] tw:hover:bg-[var(--button-primary-bgColor-hover)] tw:active:bg-[var(--button-primary-bgColor-active)]`;
const INVISIBLE = `${BUTTON} tw:[border:0] tw:[background:none] tw:text-fg-default tw:hover:bg-[var(--button-invisible-bgColor-hover)] tw:active:bg-[var(--button-invisible-bgColor-active)]`;

function introDialog(
  doc: Document,
  { example, start }: { example: HTMLElement; start: (() => void) | undefined },
): HTMLDialogElement {
  const heading = el(
    doc,
    "h2",
    "tw:m-0 tw:text-[length:20px] tw:leading-[1.35] tw:font-semibold tw:text-balance",
    "The commits already tell the story",
  );
  heading.id = TITLE_ID;
  const closingButton = (className: string, ...label: (Node | string)[]) => {
    const button = el(doc, "button", className, ...label);
    button.type = "button";
    button.addEventListener("click", () => dialog.close());
    return button;
  };
  const primary = closingButton(PRIMARY, start ? "Start the guide" : "Got it");
  primary.autofocus = true;
  if (start) primary.addEventListener("click", start);
  const close = closingButton(
    "tw:absolute tw:top-4 tw:right-4 tw:grid tw:place-content-center tw:size-[var(--control-small-size,28px)] tw:p-0 tw:[border:0] tw:rounded-medium tw:[background:none] tw:text-fg-muted tw:cursor-pointer tw:hover:bg-[var(--button-invisible-bgColor-hover)] tw:hover:text-fg-default tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2",
    icon(doc, X_ICON, {}),
  );
  close.setAttribute("aria-label", "Close");

  const dialog = el(
    doc,
    "dialog",
    "gh-prism-guide-intro tw:p-0 tw:w-[640px] tw:min-w-[296px] tw:max-w-[calc(100dvw-32px)] tw:max-h-[calc(100dvh-32px)] tw:overflow-auto tw:[border:0] tw:rounded-[var(--borderRadius-large,12px)] tw:bg-[var(--overlay-bgColor)] tw:text-fg-default tw:text-body-medium tw:leading-body-medium",
    example,
    el(
      doc,
      "div",
      "tw:px-6 tw:pt-5",
      heading,
      el(
        doc,
        "p",
        "tw:mt-1.5 tw:mb-0 tw:max-w-[62ch] tw:leading-[1.55] tw:text-pretty",
        "Commit guide, in beta, walks you through a pull request one commit at a time, oldest first. Each step opens with the author's own message, so you know why a change was made before you read it.",
      ),
    ),
    el(
      doc,
      "ul",
      "gh-prism-guide-tips tw:mt-[18px] tw:mb-0 tw:px-6 tw:list-none tw:text-body-small tw:leading-[1.5] tw:text-fg-muted",
      ...TIPS.map(([tip, why]) =>
        el(
          doc,
          "li",
          "tw:m-0",
          el(
            doc,
            "strong",
            "tw:block tw:mb-0.5 tw:text-body-medium tw:font-semibold tw:text-fg-default",
            tip,
          ),
          why,
        ),
      ),
    ),
    // Words, not keycaps, which the keycap hints setting can hide.
    el(
      doc,
      "p",
      "tw:mt-4 tw:mb-0 tw:px-6 tw:text-body-small tw:leading-[1.5] tw:text-fg-muted",
      "Shift+R marks a commit reviewed. Shift+J and Shift+K go to the next and previous one.",
    ),
    el(
      doc,
      "div",
      "gh-prism-guide-intro-footer tw:flex tw:items-center tw:gap-2 tw:px-6 tw:py-5",
      primary,
      ...(start ? [closingButton(INVISIBLE, "Not now")] : []),
      prismMark(doc),
    ),
    close,
  );
  dialog.setAttribute("aria-labelledby", TITLE_ID);
  dialog.setAttribute("closedby", "any");
  return dialog;
}

const STEPS: readonly { title: string; why: string; lines: readonly string[] }[] = [
  {
    title: "Add a setting for click to comment",
    why: "Off by default, because a stray click should never open a comment box.",
    lines: ["+ const clickToComment = setting(false);"],
  },
  {
    title: "Tint the line under the pointer",
    why: "Shows what a click will comment on before you click it.",
    lines: ["+ .line:hover { background: var(--tint); }"],
  },
  {
    title: "Open the comment box on a click",
    why: "Presses GitHub's own button, so drafts and suggestions still work.",
    lines: ["- if (onNumber(event)) open(line);", "+ if (onLine(event)) open(line);"],
  },
];

/** When the example reviews its first commits by itself, long enough apart to read each. */
const PLAYS_AT_MS = [1900, 3700];

interface Example {
  readonly root: HTMLElement;
  /** Starts over, reviewing the first commits by itself unless the reader asks for less motion. */
  play(): void;
  stop(): void;
}

/** Three small commits whose Reviewed boxes work as the guide's do. */
function exampleOf(doc: Document): Example {
  const win = doc.defaultView;
  const reviewed = new Set<number>();
  let open: number | undefined = 0;
  let timers: number[] = [];
  const stop = () => {
    for (const timer of timers) win?.clearTimeout(timer);
    timers = [];
  };

  const toggle = (step: number) => {
    if (!reviewed.delete(step)) reviewed.add(step);
    open = reviewed.has(step) ? STEPS.findIndex((_, i) => !reviewed.has(i)) : step;
    draw();
  };
  const steps = STEPS.map((step, i) =>
    exampleStep(doc, step, i + 1, () => {
      stop();
      toggle(i);
    }),
  );
  const draw = () => {
    for (const [i, { root, box }] of steps.entries()) {
      root.toggleAttribute("data-open", i === open);
      root.toggleAttribute("data-reviewed", reviewed.has(i));
      box.setAttribute("aria-pressed", String(reviewed.has(i)));
    }
  };

  const root = el(doc, "div", "gh-prism-guide-example", ...steps.map((step) => step.root));
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "An example of three commits");
  return {
    root,
    play() {
      stop();
      reviewed.clear();
      open = 0;
      draw();
      if (!win || win.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      timers = PLAYS_AT_MS.map((ms, i) => win.setTimeout(() => toggle(i), ms));
    },
    stop,
  };
}

function exampleStep(
  doc: Document,
  { title, why, lines }: (typeof STEPS)[number],
  number: number,
  press: () => void,
): { root: HTMLElement; box: HTMLButtonElement } {
  const box = el(
    doc,
    "button",
    "gh-prism-guide-example-box tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:h-[var(--control-small-size,28px)] tw:ml-auto tw:px-2 tw:[border:0] tw:rounded-medium tw:[background:none] tw:text-body-small tw:font-medium tw:[font-family:inherit] tw:text-fg-muted tw:cursor-pointer tw:hover:bg-[var(--button-invisible-bgColor-hover)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2",
    reviewBox(doc),
    "Reviewed",
  );
  box.type = "button";
  box.setAttribute("aria-label", `Reviewed, example commit ${number}`);
  box.addEventListener("click", press);

  const root = el(
    doc,
    "div",
    "gh-prism-guide-step",
    el(
      doc,
      "div",
      "tw:flex tw:items-center tw:gap-2 tw:h-[38px]",
      el(
        doc,
        "span",
        "tw:shrink-0 tw:w-4 tw:text-right tw:text-fg-muted tw:tabular-nums",
        String(number),
      ),
      el(doc, "span", "gh-prism-guide-step-title tw:min-w-0 tw:truncate", title),
      box,
    ),
    el(
      doc,
      "div",
      "gh-prism-guide-step-body",
      el(
        doc,
        "div",
        "tw:overflow-hidden tw:pl-6",
        el(doc, "p", "tw:mt-0 tw:mb-2 tw:text-body-small tw:text-fg-muted", why),
        ...lines.map((line) =>
          el(
            doc,
            "code",
            `gh-prism-guide-step-line ${line.startsWith("+") ? "gh-prism-guide-added" : "gh-prism-guide-removed"}`,
            line,
          ),
        ),
      ),
    ),
  );
  return { root, box };
}
