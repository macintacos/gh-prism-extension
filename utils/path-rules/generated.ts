import { glob } from "./glob";

/**
 * Upstream's lockfile names, plus SwiftPM's, Carthage's, and Homebrew's, and the Xcode files
 * GitHub's Linguist flags as generated.
 */
export const GENERATED_FILES = glob(
  "{*.lock,*-lock.json,*-lock.yaml,go.sum," +
    "Package.resolved,Cartfile.resolved,Brewfile.lock.json,*.xcworkspacedata,*.nib}",
);
/**
 * Dirs not in upstream that put every file under them in Generated: fetched CocoaPods and Carthage
 * dependencies, and Xcode's per-user state.
 */
export const GENERATED_DIRS = glob("{Pods,Carthage,xcuserdata}");
