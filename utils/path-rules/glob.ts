// ponytail: accepts only upstream's `{a,b}` form with `*`, and throws on anything else.
/**
 * A RegExp that matches a whole file or directory name against one alternative; `*` matches any
 * run, newlines included.
 */
export function glob(pattern: string): RegExp {
  const body = /^\{([^{}?[\]]*)\}$/.exec(pattern)?.[1];
  if (body === undefined) throw new Error(`Unsupported glob: ${pattern}`);
  const alternatives = body
    .split(",")
    .map((alt) => alt.replace(/[.+?^$()|[\]\\]/g, "\\$&").replaceAll("*", ".*"));
  return new RegExp(`^(?:${alternatives.join("|")})$`, "s");
}
