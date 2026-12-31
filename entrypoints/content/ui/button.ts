/**
 * Primer's Buttons, as the Tailwind classes several modules draw theirs with. A caller adds what
 * its own needs, never a second value for a property set here. Each sheet that styles one
 * `@source`s this module.
 */

/** The medium primary Button. */
export const PRIMARY_BUTTON =
  "tw:inline-flex tw:items-center tw:h-[var(--control-medium-size,32px)] tw:px-3 tw:rounded-medium tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-primary-borderColor-rest)] tw:bg-[var(--button-primary-bgColor-rest)] tw:text-[color:var(--button-primary-fgColor-rest)] tw:text-body-medium tw:font-medium tw:[font-family:inherit] tw:cursor-pointer tw:hover:bg-[var(--button-primary-bgColor-hover)] tw:active:bg-[var(--button-primary-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:outline-offset-2";

/** The medium default Button. */
export const DEFAULT_BUTTON =
  "tw:inline-flex tw:items-center tw:h-[var(--control-medium-size,32px)] tw:px-3 tw:rounded-medium tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-default-borderColor-rest)] tw:bg-[var(--button-default-bgColor-rest)] tw:text-[color:var(--button-default-fgColor-rest)] tw:text-body-medium tw:font-medium tw:[font-family:inherit] tw:cursor-pointer tw:hover:bg-[var(--button-default-bgColor-hover)] tw:active:bg-[var(--button-default-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:outline-offset-2";

/** A small Button's frame, without its font, border, fill, shadow, and text colour. */
export const SMALL_BUTTON_FRAME =
  "tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:h-[var(--control-small-size,28px)] tw:px-2 tw:rounded-medium tw:text-body-small tw:font-medium tw:whitespace-nowrap tw:cursor-pointer tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2";

/** The small default Button, without its font, corners, padding, and gap. */
export const DEFAULT_SMALL_BUTTON =
  "tw:inline-flex tw:items-center tw:h-[var(--control-small-size,28px)] tw:[border:var(--borderWidth-thin,1px)_solid_var(--button-default-borderColor-rest)] tw:bg-[var(--button-default-bgColor-rest)] tw:[box-shadow:var(--button-default-shadow-resting)] tw:text-[color:var(--button-default-fgColor-rest)] tw:text-body-small tw:font-medium tw:cursor-pointer tw:hover:bg-[var(--button-default-bgColor-hover)] tw:active:bg-[var(--button-default-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2";

/** The small invisible Button, without its text colour and gap. */
export const INVISIBLE_SMALL_BUTTON =
  "tw:inline-flex tw:items-center tw:h-[var(--control-small-size,28px)] tw:px-2 tw:[border:0] tw:rounded-medium tw:[background:none] tw:[font-family:inherit] tw:text-body-small tw:font-medium tw:cursor-pointer tw:hover:bg-[var(--button-invisible-bgColor-hover)] tw:active:bg-[var(--button-invisible-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2";

/**
 * The invisible IconButton, without its size, and without its `display: inline-grid`, which would
 * show one that `hidden` toggles.
 */
export const INVISIBLE_ICON_BUTTON =
  "tw:shrink-0 tw:place-content-center tw:p-0 tw:[border:0] tw:rounded-medium tw:[background:none] tw:text-[color:var(--button-invisible-iconColor-rest)] tw:cursor-pointer tw:hover:bg-[var(--button-invisible-bgColor-hover)] tw:hover:text-[color:var(--button-invisible-iconColor-hover)] tw:active:bg-[var(--button-invisible-bgColor-active)] tw:focus-visible:outline-2 tw:focus-visible:outline-focus-outline tw:focus-visible:-outline-offset-2";
