export const SETTINGS_SECTIONS = ['profile', 'appearance', 'matching', 'forwarding', 'groups', 'billing', 'account'] as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

export const SETTINGS_SECTION_TITLES: Record<SettingsSection, string> = {
  profile: 'Profile',
  appearance: 'Appearance',
  matching: 'Receipt Matching',
  forwarding: 'Forwarding',
  groups: 'Groups',
  billing: 'Plan and Billing',
  account: 'Account',
}

// Sections kept in the code but not reachable from the hub.
const HIDDEN_SECTIONS: readonly SettingsSection[] = ['matching']

export const VISIBLE_SETTINGS_SECTIONS = SETTINGS_SECTIONS.filter((s) => !HIDDEN_SECTIONS.includes(s))

export function isSettingsSection(value: string): value is SettingsSection {
  return (VISIBLE_SETTINGS_SECTIONS as readonly string[]).includes(value)
}

// Before the hub existed, Settings was one page with local tab values.
export const LEGACY_TAB_TO_SECTION: Record<string, SettingsSection> = {
  identity: 'profile',
  profile: 'profile',
  ingestion: 'forwarding',
  forwarding: 'forwarding',
  groups: 'groups',
}
