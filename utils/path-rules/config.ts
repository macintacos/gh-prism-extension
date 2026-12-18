import { glob } from "./glob";

/** Upstream's config file names, plus `*.config.*` tool configs and `*.bazel` build files. */
export const CONFIG_FILES = glob(
  "{*.toml,*.yaml,*.yml,*.pkl,*.json,*.ini,*.cfg,*.config.*,*.bazel,.*,Makefile,Dockerfile,go.mod}",
);
/** Dirs whose files are Config, except {@link SCRIPT_FILES} and files an earlier section claims. */
export const CONFIG_DIRS: ReadonlySet<string> = new Set([".github"]);
/** Files a {@link CONFIG_DIRS} directory alone doesn't put in Config. */
export const SCRIPT_FILES = glob("{*.sh,*.bash,*.py,*.js,*.ts,*.rs,*.go,*.lua}");
