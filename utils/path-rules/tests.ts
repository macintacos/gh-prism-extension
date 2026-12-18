import { glob } from "./glob";

/**
 * Dirs that put every file under them in Tests: upstream's, plus `e2e`, `unit`, `jstests`, and
 * Xcode and SwiftPM test targets' case-sensitive `*Tests`, `Tests` itself included.
 */
export const TEST_DIRS = glob("{tests,test,spec,__tests__,testdata,e2e,unit,jstests,*Tests}");
/**
 * Upstream's test file names, plus `*.e2e.*`, `*Tests.java`, XCTest's `*Tests.swift` and
 * `*Tests.m`, and Xcode test plans.
 */
export const TEST_FILES = glob(
  "{*_spec.*,*_test.*,*.test.*,*.spec.*,*.e2e.*,*Tests.java,*Tests.swift,*Tests.m,*.xctestplan," +
    "test_*.py,conftest.py,*.bats}",
);
