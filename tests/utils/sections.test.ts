import { describe, expect, it } from "vitest";
import type { SectionKey } from "../../utils/sections";
import { classify, SECTIONS } from "../../utils/sections";

const cases: Record<SectionKey, string[]> = {
  generated: [
    "package-lock.json",
    "tests/fixtures/package-lock.json",
    "pnpm-lock.yaml",
    "Cargo.lock",
    "yarn.lock",
    "go.sum",
    "nvim-pack-lock.json",
    ".github/flake.lock",
  ],
  tests: [
    "tests/fixtures/data.json",
    "tests/README.md",
    "lua/plugins/test/init.lua",
    "spec/models/user.rb",
    "src/__tests__/a.js",
    "pkg/testdata/in.txt",
    "jstests/core/find.js",
    "src/mongo/jstests/helpers/fixture.json",
    "auth_spec.lua",
    "auth_test.go",
    "auth.test.ts",
    "auth.spec.ts",
    "test_auth.py",
    "conftest.py",
    "run.bats",
    "e2e/smoke.e2e.ts",
    "e2e/fixtures.ts",
    "src/login.e2e.ts",
    "unit/com/acme/billing/InvoiceUnitTests.java",
    "unit/com/acme/billing/InvoiceFixtures.java",
    "src/main/java/com/acme/billing/InvoiceTests.java",
    "unit/com/acme/billing/fixture.json",
    "unit/com/acme/billing/README.md",
    // On purpose: any `unit` dir is a test dir, a units-of-measure package included.
    "src/main/java/com/acme/unit/Meter.java",
  ],
  docs: [
    "README.md",
    "README",
    "CHANGELOG",
    "LICENSE",
    "LICENSE.txt",
    "LICENSE.md",
    "guide.mdx",
    "index.rst",
    "nested/dir/notes.md",
    "docs/usage.txt",
    "doc/help.txt",
    ".github/CONTRIBUTING.md",
    "a\n.md",
    "docs/man/man1/gh.1",
    "man/man5/gh-config.5",
  ],
  config: [
    "a.toml",
    "a.yaml",
    "a.yml",
    "hk.pkl",
    "tests/fixtures/app.pkl",
    "pkl-core/src/test/files/LanguageSnippetTests/input/basic/a.pkl",
    "app_test.pkl",
    "app.spec.pkl",
    "docs/a.pkl",
    "a.json",
    "setup.cfg",
    "tox.ini",
    ".gitignore",
    ".editorconfig",
    ".github/workflows/ci.yml",
    ".github/CODEOWNERS",
    "Makefile",
    "Dockerfile",
    "go.mod",
    "package.json",
    "pyproject.toml",
    "Cargo.toml",
    "tsconfig.json",
    "lock.json",
    "vite.config.ts",
    "vite.config.mjs",
    "vitest.config.mts",
    "apps/web/vite.config.js",
    "postcss.config.cjs",
    "BUILD.bazel",
    "pkg/BUILD.bazel",
    "MODULE.bazel",
  ],
  implementation: [
    "src/generated/schema.rs",
    "src/client/sdk.gen.ts",
    "plugin/lsp.lua",
    ".mise/tasks/test",
    "lua/plugins/changeset/init.lua",
    "notes.txt",
    ".github/scripts/a.sh",
    ".github/scripts/a.bash",
    ".github/scripts/a.py",
    ".github/scripts/a.js",
    ".github/scripts/a.ts",
    ".github/scripts/a.rs",
    ".github/scripts/a.go",
    ".github/scripts/a.lua",
    "a.json5",
    "notes.md.orig",
    "latest.ts",
    "contest.py",
    "testing/a.lua",
    "myjstests/a.js",
    "mydocs/a.txt",
    "src/man/page.ts",
    "src/config.ts",
    "src/main/java/com/acme/billing/Invoice.java",
    "src/main/java/com/acme/experiments/ABTest.java",
  ],
};

describe("classify", () => {
  for (const [section, paths] of Object.entries(cases)) {
    it.each(paths)(`puts %s in ${section}`, (path) => expect(classify(path)).toBe(section));
  }

  it.each(["tests/a_spec.lua", "README.md", "api.go", "hk.pkl"])(
    "puts flagged %s in generated",
    (path) => expect(classify(path, true)).toBe("generated"),
  );

  it("leaves an unflagged source file in implementation", () => {
    expect(classify("api.go", false)).toBe("implementation");
  });
});

describe("SECTIONS", () => {
  it("lists sections in sidebar display order", () => {
    expect(SECTIONS).toEqual(["implementation", "tests", "docs", "config", "generated"]);
  });
});
