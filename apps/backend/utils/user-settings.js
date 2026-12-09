const { db } = require('../config/firebase');

const MAX_NAME_LENGTH = 50;
const THEME_VALUES = ['light', 'dark', 'system'];
const DEFAULT_THEME = 'light';

function userSettingsRef(uid) {
  return db.collection('user_settings').doc(uid);
}

function isTheme(value) {
  return THEME_VALUES.includes(value);
}

function parseTheme(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: 'Please choose a theme' };
  }
  const theme = value.trim().toLowerCase();
  if (!isTheme(theme)) {
    return { error: 'Theme must be light, dark, or system' };
  }
  return { value: theme };
}

/** Stored theme, or null when the account has never set one. */
function readStoredTheme(settings) {
  return isTheme(settings?.theme) ? settings.theme : null;
}

function normalizeTheme(settings) {
  return readStoredTheme(settings) || DEFAULT_THEME;
}

async function setTheme(uid, theme) {
  const parsed = parseTheme(theme);
  if (parsed.error) {
    const error = new Error(parsed.error);
    error.status = 400;
    throw error;
  }
  const now = new Date().toISOString();
  await userSettingsRef(uid).set({
    user_id: uid,
    theme: parsed.value,
    updated_at: now,
  }, { merge: true });
  return parsed.value;
}

async function getUserSettings(uid) {
  if (!uid) return null;
  const snapshot = await userSettingsRef(uid).get();
  return snapshot.exists ? snapshot.data() : null;
}

async function getSmsOptIn(uid) {
  const settings = await getUserSettings(uid);
  return settings?.sms_opt_in === true;
}

async function setSmsOptIn(uid, smsOptIn) {
  const now = new Date().toISOString();
  const optedIn = smsOptIn === true;
  await userSettingsRef(uid).set({
    user_id: uid,
    sms_opt_in: optedIn,
    updated_at: now,
    ...(optedIn ? { sms_opt_in_at: now } : { sms_opt_out_at: now }),
  }, { merge: true });
  return optedIn;
}

function parseName(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: `Please enter your ${label}` };
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_NAME_LENGTH) {
    return { error: `${label[0].toUpperCase()}${label.slice(1)} must be ${MAX_NAME_LENGTH} characters or fewer` };
  }
  return { value: trimmed };
}

/** Split a settings-style full name into first / remaining last parts. */
function splitFullName(fullName) {
  const trimmed = typeof fullName === 'string' ? fullName.trim().replace(/\s+/g, ' ') : '';
  if (!trimmed) return { firstName: null, lastName: null };
  const parts = trimmed.split(' ');
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

async function updateProfileFields(uid, fields) {
  const now = new Date().toISOString();
  const payload = {
    user_id: uid,
    updated_at: now,
    ...fields,
  };
  await userSettingsRef(uid).set(payload, { merge: true });
  return getUserSettings(uid);
}

async function markOnboardingComplete(uid) {
  const now = new Date().toISOString();
  await userSettingsRef(uid).set({
    user_id: uid,
    onboarding_completed: true,
    onboarding_completed_at: now,
    updated_at: now,
  }, { merge: true });
  return getUserSettings(uid);
}

/**
 * Existing users who already have a verified phone should not be forced through
 * the wizard. Only runs when onboarding_completed has never been set.
 */
async function maybeGrandfatherOnboarding(uid, hasPhoneNumber) {
  const settings = await getUserSettings(uid);
  if (settings && typeof settings.onboarding_completed === 'boolean') {
    return settings;
  }
  if (!hasPhoneNumber) {
    return settings;
  }
  return markOnboardingComplete(uid);
}

module.exports = {
  MAX_NAME_LENGTH,
  THEME_VALUES,
  DEFAULT_THEME,
  userSettingsRef,
  getUserSettings,
  getSmsOptIn,
  setSmsOptIn,
  parseName,
  splitFullName,
  parseTheme,
  isTheme,
  readStoredTheme,
  normalizeTheme,
  setTheme,
  updateProfileFields,
  markOnboardingComplete,
  maybeGrandfatherOnboarding,
};
