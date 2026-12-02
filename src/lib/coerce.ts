import type { Flag, FlagValue } from '@zenmanage/sdk';
import type { WidenFlagValue } from './types';

/**
 * Reads a flag as the type of `fallback`: a boolean, number or string, or a JSON object or array.
 * Values aren't converted: a flag of another type reads as `false`, `0`, `""` or `{}`.
 */
export function coerceFlagValue<T extends FlagValue>(flag: Flag, fallback: T): WidenFlagValue<T> {
  // Not asBool(), which is `true` for every flag that isn't a boolean.
  if (typeof fallback === 'boolean') {
    return flag.isEnabled() as WidenFlagValue<T>;
  }

  if (typeof fallback === 'number') {
    return flag.asNumber() as WidenFlagValue<T>;
  }

  if (typeof fallback === 'string') {
    return flag.asString() as WidenFlagValue<T>;
  }

  return flag.asJson() as WidenFlagValue<T>;
}
