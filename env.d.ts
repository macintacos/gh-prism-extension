/** What `wxt.config.ts` defines for the build beyond WXT's own. */
interface ImportMetaEnv {
  /** The fingerprint of the rules that place files, `intentRulesFingerprint`'s answer. */
  readonly WXT_INTENT_RULES: string;
}
