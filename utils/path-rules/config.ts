import { glob } from "./glob";

/**
 * Upstream's config file names, plus `*.config.*` tool configs, `*.bazel` build files, and Apple
 * projects' build settings, property lists, and package manifests.
 */
export const CONFIG_FILES = glob(
  "{*.toml,*.yaml,*.yml,*.pkl,*.json,*.ini,*.cfg,*.config.*,*.bazel,.*,Makefile,Dockerfile," +
    "go.mod,*.xcscheme,*.xcconfig,*.plist,*.entitlements,*.xcprivacy,*.modulemap," +
    "Package.swift,Package@swift-*.swift,Podfile,*.podspec,Cartfile,Cartfile.private," +
    "Mintfile,Brewfile,Gemfile}",
);
/**
 * Dirs whose files are Config, except {@link SCRIPT_FILES} and files an earlier section claims:
 * `.github`, `fastlane`, and Xcode's project and workspace bundles.
 */
export const CONFIG_DIRS = glob("{.github,fastlane,*.xcodeproj,*.xcworkspace}");
/** Files a {@link CONFIG_DIRS} directory alone doesn't put in Config. */
export const SCRIPT_FILES = glob("{*.sh,*.bash,*.py,*.rb,*.js,*.ts,*.rs,*.go,*.lua}");
/** Xcode asset catalogs, whose `Contents.json` files describe images and colors, not a build. */
export const ASSET_DIRS = glob("{*.xcassets}");
