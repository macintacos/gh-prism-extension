import { glob } from "./glob";

export const GENERATED_FILES = glob("{*.lock,*-lock.json,*-lock.yaml,go.sum}");
