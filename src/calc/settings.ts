/** Typed readers for settings, so a wrong type fails loudly at the node boundary. */
import type { SettingValue } from "../contracts/state.js";

export function intSetting(settings: Readonly<Record<string, SettingValue>>, key: string): number {
  const v = settings[key];
  if (typeof v !== "number" || !Number.isInteger(v)) throw new Error(`Setting ${key} must be a whole number, got ${String(v)}`);
  return v;
}

export function stringSetting(settings: Readonly<Record<string, SettingValue>>, key: string): string {
  const v = settings[key];
  if (typeof v !== "string") throw new Error(`Setting ${key} must be text, got ${String(v)}`);
  return v;
}
