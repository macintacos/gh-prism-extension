import { glob } from "./glob";

/** Lockfile names: the Generated section's path rule. */
export const GENERATED_FILES = glob("{*.lock,*-lock.json,*-lock.yaml,go.sum}");
