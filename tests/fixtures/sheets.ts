/**
 * Whether a rule of the document's sheets that matches `node` sets `display: none`. Reads the rules
 * themselves, since happy-dom's `getComputedStyle` never returns once a custom property is an alias
 * of its parent's.
 */
export const isHiddenBySheets = (node: Element): boolean =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .some(
      (rule) =>
        rule instanceof CSSStyleRule &&
        rule.style.display === "none" &&
        node.matches(rule.selectorText),
    );
