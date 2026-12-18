import { glob } from "./glob";

/** Dirs that put every file under them in Tests: upstream's, plus `e2e`, `unit`, and `jstests`. */
export const TEST_DIRS: ReadonlySet<string> = new Set([
  "tests",
  "test",
  "spec",
  "__tests__",
  "testdata",
  "e2e",
  "unit",
  "jstests",
]);
/** Upstream's test file names, plus `*.e2e.*` and `*Tests.java`. */
export const TEST_FILES = glob(
  "{*_spec.*,*_test.*,*.test.*,*.spec.*,*.e2e.*,*Tests.java,test_*.py,conftest.py,*.bats}",
);
