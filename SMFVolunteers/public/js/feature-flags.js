// ============================================================
// Feature Flags
// Central on/off switches that control other functions.
//
// Set a flag to 1 (or true) to ENABLE the feature, 0 (or false)
// to DISABLE it. Guards and features should read these flags and
// skip their behaviour when the flag is off.
//
// Usage (inside a <script type="module"> tag):
//   import { FEATURES, isEnabled } from "./js/feature-flags.js";
//   if (isEnabled("NO_PHONE")) { ... }
// ============================================================

export const FEATURES = {
  // Block access on non-smartphone devices (device-guard.js).
  // 1 = guard is ON (redirect desktops), 0 = guard is OFF.
  NO_PHONE: 0,
};

// Returns true when the given feature flag is enabled.
export function isEnabled(name) {
  return Boolean(FEATURES[name]);
}
