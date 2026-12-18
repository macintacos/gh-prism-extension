import { glob } from "./glob";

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
export const TEST_FILES = glob(
  "{*_spec.*,*_test.*,*.test.*,*.spec.*,*.e2e.*,*Tests.java,test_*.py,conftest.py,*.bats}",
);
