/**
 * Each setting's value in this tab, kept current as the settings view or any tab changes it, and
 * the lifecycle of a feature that follows one: mounted while its setting is on, unmounted when it
 * turns off, live, leaving the rest of the page as it was.
 */

import { readSetting, type SwitchSetting, settingValueOf } from "@/utils/settings";

/** One setting's value in this tab. */
export interface LiveSetting {
  readonly on: boolean;
  /** Aborts when the setting next turns off; a new signal each time it turns on. */
  readonly whileOn: AbortSignal;
  /** Calls `mount` each time the setting turns on, until `signal` aborts. */
  onTurnOn(mount: () => void, signal: AbortSignal): void;
}

/** Every followed setting's value in this tab, by key. */
export type LiveSettings<K extends string> = { readonly [Key in K]: LiveSetting };

/** `settings`' values in this tab, read now and kept current until `signal` aborts. */
export async function followSettings<K extends string>(
  settings: readonly SwitchSetting<K>[],
  signal: AbortSignal,
): Promise<LiveSettings<K>> {
  const entries = await Promise.all(
    settings.map(async (setting) => [setting.key, await followSetting(setting, signal)] as const),
  );
  // Every key in `settings` has its entry.
  return Object.fromEntries(entries) as LiveSettings<K>;
}

/**
 * Mounts a feature that follows `setting`: now when it is on, and each time it turns on, until
 * `signal` aborts. Each mount's signal also aborts when the setting turns off, which unmounts it.
 */
export function mountWhileOn(
  setting: LiveSetting,
  signal: AbortSignal,
  mount: (signal: AbortSignal) => void,
): void {
  if (signal.aborted) return;
  const run = () => mount(AbortSignal.any([signal, setting.whileOn]));

  if (setting.on) run();
  setting.onTurnOn(run, signal);
}

async function followSetting(setting: SwitchSetting, signal: AbortSignal): Promise<LiveSetting> {
  const live = liveSettingOf(await readSetting(setting));

  // An abort event never replays, so a watch registered now would never stop.
  if (signal.aborted) return live;

  // ponytail: a change landing between the read and the watch is missed until the next change, as
  // with followOnboarding; watch first and skip a stale read if that ever bites.
  const unwatch = setting.item.watch((saved) => live.set(settingValueOf(setting, saved)));
  signal.addEventListener("abort", unwatch, { once: true });
  return live;
}

/** A live setting starting at `on`, changed only through its `set`. */
function liveSettingOf(on: boolean): LiveSetting & { set(on: boolean): void } {
  let current = on ? new AbortController() : undefined;
  let whileOn = current?.signal ?? AbortSignal.abort();
  const turnedOn = new EventTarget();

  return {
    get on() {
      return current !== undefined;
    },
    get whileOn() {
      return whileOn;
    },
    onTurnOn(mount, signal) {
      turnedOn.addEventListener("on", mount, { signal });
    },
    set(next) {
      if (next === (current !== undefined)) return;
      if (next) {
        current = new AbortController();
        whileOn = current.signal;
        turnedOn.dispatchEvent(new Event("on"));
      } else {
        current?.abort();
        current = undefined;
      }
    },
  };
}
