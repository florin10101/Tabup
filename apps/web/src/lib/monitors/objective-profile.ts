/**
 * Cached objective profile helpers. Resolving a profile (the model call) runs
 * on the API; the client only reads the saved result.
 */

import type { BudgetMonitorConfig, ObjectiveProfile } from "./types"

const PROFILE_VERSION = 2

/** The cached profile, but only while it still describes the current objective text. */
export function currentProfile(config: BudgetMonitorConfig): ObjectiveProfile | null {
  const objective = config.objective?.trim()
  const profile = config.objectiveProfile
  if (!objective || !profile || profile.objective !== objective) return null
  if (!Array.isArray(profile.vendors)) return null
  if (profile.version !== PROFILE_VERSION) return null
  return profile
}
