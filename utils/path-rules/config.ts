import { glob } from "./glob";

export const CONFIG_FILES = glob(
  "{*.toml,*.yaml,*.yml,*.pkl,*.json,*.ini,*.cfg,*.config.*,*.bazel,.*,Makefile,Dockerfile,go.mod}",
);
export const CONFIG_DIRS: ReadonlySet<string> = new Set([".github"]);
/** Files under a {@link CONFIG_DIRS} directory that stay out of Config. */
export const SCRIPT_FILES = glob("{*.sh,*.bash,*.py,*.js,*.ts,*.rs,*.go,*.lua}");
