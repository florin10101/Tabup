const express = require('express');
const { db, auth } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');
const { checkPhoneVerification, sendPhoneVerification } = require('../services/twilio-client');
const { normalizeE164, normalizePrimaryPhone, phoneMappingId } = require('../utils/phone');
const { getOrCreateInboundEmail } = require('../utils/inbound-email');
const {
  getSmsOptIn,
  setSmsOptIn,
  getUserSettings,
  MAX_NAME_LENGTH,
  parseName,
  splitFullName,
  parseTheme,
  readStoredTheme,
  normalizeTheme,
  setTheme,
  updateProfileFields,
  markOnboardingComplete,
  maybeGrandfatherOnboarding,
} = require('../utils/user-settings');
const router = express.Router();
const MAX_FULL_NAME_LENGTH = MAX_NAME_LENGTH * 2 + 1;

async function syncAuthDisplayName(uid, fullName) {
  const displayName = typeof fullName === 'string' ? fullName.trim().replace(/\s+/g, ' ') : '';
  if (!displayName) return;
  await auth.updateUser(uid, { displayName });
}

async function syncProfileFromFullName(uid, fullName) {
  const { firstName, lastName } = splitFullName(fullName);
  if (!firstName) return null;

  const settings = await updateProfileFields(uid, {
    first_name: firstName,
    last_name: lastName || '',
  });
  await syncAuthDisplayName(uid, `${firstName} ${lastName || ''}`.trim());
  return settings;
}

async function syncNameSignal(uid, firstName, lastName) {
  const fullName = `${firstName} ${lastName}`.trim().replace(/\s+/g, ' ');
  if (!fullName) return;

  const snapshot = await db.collection('identity_signals')
    .where('user_id', '==', uid)
    .get();
  const existing = snapshot.docs.find((doc) => doc.data().signal_type === 'name');

  if (existing) {
    await existing.ref.update({
      signal_value: fullName,
      updated_at: new Date().toISOString(),
    });
    return;
  }

  await db.collection('identity_signals').add({
    user_id: uid,
    signal_type: 'name',
    signal_value: fullName,
    label: null,
    created_at: new Date().toISOString(),
  });
}

function profileResponse(userRecord, settings) {
  return {
    phoneNumber: userRecord.phoneNumber || null,
    smsOptIn: settings?.sms_opt_in === true,
    firstName: settings?.first_name || null,
    lastName: settings?.last_name || null,
    email: userRecord.email || null,
    onboardingCompleted: settings?.onboarding_completed === true,
  };
}

function phoneLinkErrorStatus(error) {
  if (error.code === 'phone-already-linked' || error.code === 'auth/phone-number-already-exists') {
    return 409;
  }
  if (error.status >= 400 && error.status < 500) return error.status;
  return 500;
}

async function findOwnedVerifiedAlias(uid, normalizedPhone) {
  const snapshot = await db.collection('phone_aliases')
    .where('phone_number', '==', normalizedPhone)
    .get();
  return snapshot.docs.find((document) => {
    const data = document.data();
    return data.user_id === uid && data.verified === true && data.active !== false;
  }) || null;
}

async function phoneBelongsToAnotherUser(uid, normalizedPhone) {
  const existingSnapshot = await db.collection('phone_aliases')
    .where('phone_number', '==', normalizedPhone)
    .get();
  const mapping = await db.collection('phone_number_mappings')
    .doc(phoneMappingId(normalizedPhone))
    .get();

  return existingSnapshot.docs.some((document) => {
    const data = document.data();
    return data.user_id !== uid && data.verified === true && data.active !== false;
  }) || (mapping.exists && mapping.data().active === true && mapping.data().user_id !== uid);
}

async function upsertOwnPhoneMapping(uid, normalizedPhone, aliasId) {
  const now = new Date().toISOString();
  const mappingRef = db.collection('phone_number_mappings').doc(phoneMappingId(normalizedPhone));

  await db.runTransaction(async (transaction) => {
    const mapping = await transaction.get(mappingRef);
    if (mapping.exists && mapping.data().active === true && mapping.data().user_id !== uid) {
      const error = new Error('This phone number is already linked to another account');
      error.code = 'phone-already-linked';
      throw error;
    }

    const existing = mapping.exists && mapping.data().user_id === uid ? mapping.data() : null;
    transaction.set(mappingRef, {
      phone_number: normalizedPhone,
      user_id: uid,
      alias_id: aliasId || existing?.alias_id || null,
      active: true,
      verified_at: existing?.verified_at || now,
      updated_at: now,
    }, { merge: true });
  });
}

async function deactivatePrimaryOnlyMapping(uid, normalizedPhone) {
  if (!normalizedPhone) return;

  const mappingRef = db.collection('phone_number_mappings').doc(phoneMappingId(normalizedPhone));
  await db.runTransaction(async (transaction) => {
    const mapping = await transaction.get(mappingRef);
    if (!mapping.exists) return;

    const data = mapping.data();
    if (data.user_id !== uid || data.active !== true || data.alias_id) return;

    transaction.set(mappingRef, {
      ...data,
      active: false,
      deactivated_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  });
}

async function applySmsConsent(uid, smsConsent) {
  if (smsConsent === true) await setSmsOptIn(uid, true);
}

async function applyVerifiedPrimaryPhone(uid, normalizedPhone) {
  const userRecord = await auth.getUser(uid);
  const previousPhone = normalizeE164(userRecord.phoneNumber || '') || null;

  try {
    await auth.updateUser(uid, { phoneNumber: normalizedPhone });
  } catch (error) {
    if (error.code === 'auth/phone-number-already-exists') {
      const wrapped = new Error('This phone number is already linked to another account');
      wrapped.code = 'phone-already-linked';
      throw wrapped;
    }
    throw error;
  }

  const ownedAlias = await findOwnedVerifiedAlias(uid, normalizedPhone);
  await upsertOwnPhoneMapping(uid, normalizedPhone, ownedAlias?.id || null);

  if (previousPhone && previousPhone !== normalizedPhone) {
    await deactivatePrimaryOnlyMapping(uid, previousPhone);
  }
}

// ----------------------------------------------------
// INBOUND EMAIL
// ----------------------------------------------------
router.get('/inbound-email', requireAuth, async (req, res) => {
  try {
    const config = await getOrCreateInboundEmail(req.user.uid);
    res.json(config);
  } catch (error) {
    console.error('Failed to fetch inbound email:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch email config' });
  }
});

router.post('/inbound-email', requireAuth, async (req, res) => {
  try {
    const config = await getOrCreateInboundEmail(req.user.uid);
    res.json(config);
  } catch (error) {
    console.error('Failed to create inbound email:', error);
    res.status(500).json({ error: error.message || 'Failed to create email config' });
  }
});

// ----------------------------------------------------
// PROFILE
// ----------------------------------------------------
router.get('/profile', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const userRecord = await auth.getUser(uid);
    const settings = await maybeGrandfatherOnboarding(uid, Boolean(userRecord.phoneNumber));
    res.json(profileResponse(userRecord, settings));
  } catch (error) {
    console.error('Failed to fetch profile:', error.message);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

router.patch('/sms-opt-in', requireAuth, async (req, res) => {
  try {
    const smsOptIn = await setSmsOptIn(req.user.uid, req.body.smsOptIn === true);
    res.json({ smsOptIn });
  } catch (error) {
    console.error('Update SMS opt-in error:', error.message);
    res.status(500).json({ error: 'Failed to update text message preference' });
  }
});

// ----------------------------------------------------
// APPEARANCE
// ----------------------------------------------------
router.get('/appearance', requireAuth, async (req, res) => {
  try {
    const settings = await getUserSettings(req.user.uid);
    res.json({
      theme: readStoredTheme(settings),
      resolvedTheme: normalizeTheme(settings),
    });
  } catch (error) {
    console.error('Failed to fetch appearance:', error.message);
    res.status(500).json({ error: 'Failed to fetch appearance settings' });
  }
});

router.patch('/appearance', requireAuth, async (req, res) => {
  try {
    const parsed = parseTheme(req.body?.theme);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }
    const theme = await setTheme(req.user.uid, parsed.value);
    res.json({ theme });
  } catch (error) {
    console.error('Update appearance error:', error.message);
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ error: error.message || 'Failed to update appearance settings' });
  }
});

router.patch('/profile', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const body = req.body || {};
    const hasNameUpdate = 'firstName' in body || 'lastName' in body;
    const hasPhoneUpdate = 'phoneNumber' in body;
    const completing = body.completeOnboarding === true;

    if (!hasNameUpdate && !hasPhoneUpdate && !completing) {
      return res.status(400).json({ error: 'No profile fields to update' });
    }

    let settings = await getUserSettings(uid);
    const nameUpdates = {};

    if ('firstName' in body) {
      const parsed = parseName(body.firstName, 'first name');
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      nameUpdates.first_name = parsed.value;
    }

    if ('lastName' in body) {
      const parsed = parseName(body.lastName, 'last name');
      if (parsed.error) return res.status(400).json({ error: parsed.error });
      nameUpdates.last_name = parsed.value;
    }

    if (Object.keys(nameUpdates).length > 0) {
      settings = await updateProfileFields(uid, nameUpdates);
      const first = settings?.first_name;
      const last = settings?.last_name;
      if (first && last) {
        await syncNameSignal(uid, first, last);
        await syncAuthDisplayName(uid, `${first} ${last}`.trim());
      }
    }

    if (completing) {
      const first = settings?.first_name;
      const last = settings?.last_name;
      if (!first || !last) {
        return res.status(400).json({ error: 'Please add your name to finish' });
      }
      if (settings?.onboarding_completed !== true) {
        settings = await markOnboardingComplete(uid);
      }
    }

    // Name / complete-only updates - return full profile without touching phone.
    if (!hasPhoneUpdate) {
      const userRecord = await auth.getUser(uid);
      return res.json(profileResponse(userRecord, settings));
    }

    const userRecord = await auth.getUser(uid);
    const currentPhone = normalizeE164(userRecord.phoneNumber || '') || null;
    const rawPhone = body.phoneNumber;

    if (rawPhone == null || String(rawPhone).trim() === '') {
      await auth.updateUser(uid, { phoneNumber: null });
      if (currentPhone) await deactivatePrimaryOnlyMapping(uid, currentPhone);
      const refreshed = await auth.getUser(uid);
      return res.json({
        ...profileResponse(refreshed, settings),
        verificationSent: false,
      });
    }

    const normalizedPhone = normalizePrimaryPhone(rawPhone);
    if (!normalizedPhone) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit US phone number' });
    }

    if (await phoneBelongsToAnotherUser(uid, normalizedPhone)) {
      return res.status(409).json({ error: 'This phone number is already linked to another account' });
    }

    if (currentPhone === normalizedPhone) {
      const ownedAlias = await findOwnedVerifiedAlias(uid, normalizedPhone);
      await upsertOwnPhoneMapping(uid, normalizedPhone, ownedAlias?.id || null);
      await applySmsConsent(uid, body.smsConsent);
      settings = await getUserSettings(uid);
      return res.json({
        ...profileResponse(userRecord, settings),
        verificationSent: false,
        alreadyVerified: true,
      });
    }

    const ownedAlias = await findOwnedVerifiedAlias(uid, normalizedPhone);
    if (ownedAlias) {
      await applyVerifiedPrimaryPhone(uid, normalizedPhone);
      await applySmsConsent(uid, body.smsConsent);
      settings = await getUserSettings(uid);
      const refreshed = await auth.getUser(uid);
      return res.json({
        ...profileResponse(refreshed, settings),
        verificationSent: false,
        alreadyVerified: true,
      });
    }

    await sendPhoneVerification(normalizedPhone);
    await applySmsConsent(uid, body.smsConsent);
    settings = await getUserSettings(uid);
    res.json({
      ...profileResponse(userRecord, settings),
      phoneNumber: normalizedPhone,
      verificationSent: true,
      alreadyVerified: false,
      smsOptIn: body.smsConsent === true ? true : settings?.sms_opt_in === true,
    });
  } catch (error) {
    console.error('Update profile error:', error.message);
    res.status(phoneLinkErrorStatus(error)).json({
      error: error.message || 'Failed to update profile',
    });
  }
});

router.post('/profile/verify', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const normalizedPhone = normalizePrimaryPhone(req.body.phoneNumber);
    const code = String(req.body.code || '').trim();

    if (!normalizedPhone || !/^\d{4,10}$/.test(code)) {
      return res.status(400).json({ error: 'Enter a valid phone number and verification code' });
    }

    if (await phoneBelongsToAnotherUser(uid, normalizedPhone)) {
      return res.status(409).json({ error: 'This phone number is already linked to another account' });
    }

    const result = await checkPhoneVerification(normalizedPhone, code);
    if (result.status !== 'approved') {
      return res.status(400).json({ error: 'The verification code is invalid or expired' });
    }

    await applyVerifiedPrimaryPhone(uid, normalizedPhone);
    res.json({ phoneNumber: normalizedPhone });
  } catch (error) {
    console.error('Check primary phone verification error:', error.message);
    res.status(phoneLinkErrorStatus(error)).json({
      error: error.message || 'Failed to verify phone number',
    });
  }
});

// ----------------------------------------------------
// IDENTITY SIGNALS
// ----------------------------------------------------
router.get('/identity-signals', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const snapshot = await db.collection('identity_signals').where('user_id', '==', uid).get();
    
    let signals = [];
    snapshot.forEach(doc => signals.push({ id: doc.id, ...doc.data() }));
    
    res.json({ signals });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch signals' });
  }
});

router.post('/identity-signals', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { signal_type, signal_value, label } = req.body;
    
    if (!signal_type || !signal_value) {
      return res.status(400).json({ error: 'Missing type or value' });
    }

    const VALID_SIGNAL_TYPES = ['name', 'card_last_four', 'address'];
    if (!VALID_SIGNAL_TYPES.includes(signal_type)) {
      return res.status(400).json({ error: 'Invalid signal type' });
    }

    let normalizedValue = typeof signal_value === 'string' ? signal_value.trim() : signal_value;
    if (!normalizedValue) {
      return res.status(400).json({ error: 'Missing type or value' });
    }

    if (signal_type === 'name') {
      const { firstName } = splitFullName(normalizedValue);
      if (!firstName) {
        return res.status(400).json({ error: 'Please enter your name' });
      }
      if (normalizedValue.length > MAX_FULL_NAME_LENGTH) {
        return res.status(400).json({
          error: `Name must be ${MAX_FULL_NAME_LENGTH} characters or fewer`,
        });
      }
    } else if (signal_type === 'card_last_four') {
      const VALID_ISSUERS = ['visa', 'mastercard', 'amex', 'discover'];
      const parts = String(normalizedValue).split(':');
      if (parts.length !== 2) {
        return res.status(400).json({ error: 'Card must include issuer and last 4 digits' });
      }
      const [issuer, digits] = parts;
      if (!VALID_ISSUERS.includes(issuer.toLowerCase()) || !/^\d{4}$/.test(digits.replace(/\D/g, '').slice(-4))) {
        return res.status(400).json({ error: 'Invalid card issuer or last 4 digits' });
      }
      normalizedValue = `${issuer.toLowerCase()}:${digits.replace(/\D/g, '').slice(-4)}`;
    } else if (signal_type === 'address') {
      if (normalizedValue.length < 5) {
        return res.status(400).json({ error: 'Address must be at least 5 characters' });
      }
      if (normalizedValue.length > 200) {
        return res.status(400).json({ error: 'Address must be less than 200 characters' });
      }
    }
    
    const newDoc = {
      user_id: uid,
      signal_type,
      signal_value: normalizedValue,
      label: label || null,
      created_at: new Date().toISOString()
    };
    
    const ref = await db.collection('identity_signals').add(newDoc);
    if (signal_type === 'name') {
      await syncProfileFromFullName(uid, normalizedValue);
    }
    res.json({ signal: { id: ref.id, ...newDoc } });
  } catch (error) {
    res.status(500).json({ error: 'Failed to add signal' });
  }
});

router.patch('/identity-signals', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id, label, signal_value } = req.body;
    
    if (!id) return res.status(400).json({ error: 'Missing ID' });
    
    const ref = db.collection('identity_signals').doc(id);
    const doc = await ref.get();
    
    if (!doc.exists || doc.data().user_id !== uid) {
      return res.status(404).json({ error: 'Signal not found' });
    }

    const existing = doc.data();
    const updates = {};
    if (label !== undefined) updates.label = label;
    if (signal_value !== undefined) {
      const normalizedValue = typeof signal_value === 'string' ? signal_value.trim() : signal_value;
      if (!normalizedValue) {
        return res.status(400).json({ error: 'Missing value' });
      }
      if (existing.signal_type === 'name') {
        const { firstName } = splitFullName(normalizedValue);
        if (!firstName) {
          return res.status(400).json({ error: 'Please enter your name' });
        }
        if (normalizedValue.length > MAX_FULL_NAME_LENGTH) {
          return res.status(400).json({
            error: `Name must be ${MAX_FULL_NAME_LENGTH} characters or fewer`,
          });
        }
      }
      updates.signal_value = normalizedValue;
      updates.updated_at = new Date().toISOString();
    }
    
    await ref.update(updates);
    const updated = await ref.get();
    const updatedData = updated.data();

    if (existing.signal_type === 'name' && updates.signal_value) {
      await syncProfileFromFullName(uid, updates.signal_value);
    }
    
    res.json({ signal: { id, ...updatedData } });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update signal' });
  }
});

router.delete('/identity-signals', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id } = req.query; // client uses ?id=xxx
    
    if (!id) return res.status(400).json({ error: 'Missing ID' });
    
    const ref = db.collection('identity_signals').doc(id);
    const doc = await ref.get();
    
    if (!doc.exists || doc.data().user_id !== uid) {
      return res.status(404).json({ error: 'Signal not found' });
    }
    
    await ref.delete();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete signal' });
  }
});

// ----------------------------------------------------
// EMAIL ALIASES
// ----------------------------------------------------
router.get('/email-aliases', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const snapshot = await db.collection('email_aliases').where('user_id', '==', uid).get();
    
    let aliases = [];
    snapshot.forEach(doc => aliases.push({ id: doc.id, ...doc.data() }));
    
    res.json({ aliases });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch email aliases' });
  }
});

router.post('/email-aliases', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { email } = req.body;
    
    if (!email || typeof email !== 'string') return res.status(400).json({ error: 'Email is required' });

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const userRecord = await auth.getUser(uid);
    if (userRecord.email?.toLowerCase() === normalizedEmail) {
      return res.status(400).json({ error: 'This is already your primary email' });
    }

    try {
      await auth.getUserByEmail(normalizedEmail);
      return res.status(400).json({ error: 'This email is already associated with another account' });
    } catch (error) {
      if (error?.code !== 'auth/user-not-found') throw error;
    }

    const existingAlias = await db.collection('email_aliases').where('email', '==', normalizedEmail).limit(1).get();
    if (!existingAlias.empty) {
      return res.status(400).json({ error: 'This email alias already exists' });
    }
    
    const newDoc = {
      user_id: uid,
      email: normalizedEmail,
      created_at: new Date().toISOString()
    };
    
    const ref = await db.collection('email_aliases').add(newDoc);
    res.json({ alias: { id: ref.id, ...newDoc } });
  } catch (error) {
    res.status(500).json({ error: 'Failed to add email alias' });
  }
});

router.delete('/email-aliases', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id } = req.query;
    
    if (!id) return res.status(400).json({ error: 'Missing ID' });
    
    const ref = db.collection('email_aliases').doc(id);
    const doc = await ref.get();
    
    if (!doc.exists || doc.data().user_id !== uid) return res.status(404).json({ error: 'Not found' });
    
    await ref.delete();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete email alias' });
  }
});

// ----------------------------------------------------
// PHONE ALIASES
// ----------------------------------------------------
router.get('/phone-aliases', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const snapshot = await db.collection('phone_aliases').where('user_id', '==', uid).get();
    
    let aliases = [];
    snapshot.forEach(doc => aliases.push({ id: doc.id, ...doc.data() }));
    
    res.json({ aliases });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch phone aliases' });
  }
});

router.post('/phone-aliases', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { phoneNumber } = req.body;

    const normalizedPhone = normalizeE164(phoneNumber);
    if (!normalizedPhone) {
      return res.status(400).json({ error: 'Use international format, for example +12025550143' });
    }

    const existingSnapshot = await db.collection('phone_aliases')
      .where('phone_number', '==', normalizedPhone)
      .get();
    const ownedAlias = existingSnapshot.docs.find((document) => document.data().user_id === uid);
    const mappingRef = db.collection('phone_number_mappings').doc(phoneMappingId(normalizedPhone));
    const mapping = await mappingRef.get();
    const belongsToAnotherUser = existingSnapshot.docs.some((document) => {
      const data = document.data();
      return data.user_id !== uid && data.verified === true && data.active !== false;
    }) || (mapping.exists && mapping.data().active === true && mapping.data().user_id !== uid);

    if (belongsToAnotherUser) {
      return res.status(409).json({ error: 'This phone number is already linked to another account' });
    }

    const ownedAliasData = ownedAlias?.data();
    if (ownedAliasData?.verified === true && ownedAliasData.active !== false) {
      const now = new Date().toISOString();
      await db.runTransaction(async (transaction) => {
        const currentMapping = await transaction.get(mappingRef);
        if (currentMapping.exists && currentMapping.data().active === true && currentMapping.data().user_id !== uid) {
          const error = new Error('This phone number is already linked to another account');
          error.code = 'phone-already-linked';
          throw error;
        }
        transaction.set(mappingRef, {
          phone_number: normalizedPhone,
          user_id: uid,
          alias_id: ownedAlias.id,
          active: true,
          verified_at: ownedAliasData.verified_at || now,
          updated_at: now,
        }, { merge: true });
      });
      await applySmsConsent(uid, req.body.smsConsent);
      return res.json({
        alias: { id: ownedAlias.id, ...ownedAliasData },
        phoneNumber: normalizedPhone,
        verificationSent: false,
        alreadyVerified: true,
      });
    }

    await sendPhoneVerification(normalizedPhone);
    await applySmsConsent(uid, req.body.smsConsent);

    const now = new Date().toISOString();
    const newDoc = {
      user_id: uid,
      phone_number: normalizedPhone,
      verified: false,
      active: false,
      provider: 'twilio',
      verification_started_at: now,
      created_at: ownedAlias?.data().created_at || now,
      updated_at: now,
    };

    const ref = ownedAlias?.ref || db.collection('phone_aliases').doc();
    await ref.set(newDoc, { merge: true });
    res.json({
      alias: { id: ref.id, ...newDoc },
      phoneNumber: normalizedPhone,
      verificationSent: true,
    });
  } catch (error) {
    console.error('Start phone verification error:', error.message);
    const status = error.code === 'phone-already-linked'
      ? 409
      : (error.status >= 400 && error.status < 500 ? 400 : 500);
    res.status(status).json({ error: error.message || 'Failed to send verification code' });
  }
});

router.post('/phone-aliases/verify', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const normalizedPhone = normalizeE164(req.body.phoneNumber);
    const code = String(req.body.code || '').trim();

    if (!normalizedPhone || !/^\d{4,10}$/.test(code)) {
      return res.status(400).json({ error: 'Enter a valid phone number and verification code' });
    }

    const snapshot = await db.collection('phone_aliases')
      .where('phone_number', '==', normalizedPhone)
      .get();
    const ownedAlias = snapshot.docs.find((document) => document.data().user_id === uid);
    if (!ownedAlias) {
      return res.status(404).json({ error: 'Start phone verification first' });
    }

    const result = await checkPhoneVerification(normalizedPhone, code);
    if (result.status !== 'approved') {
      return res.status(400).json({ error: 'The verification code is invalid or expired' });
    }

    const updates = {
      verified: true,
      active: true,
      provider: 'twilio',
      verified_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const mappingRef = db.collection('phone_number_mappings').doc(phoneMappingId(normalizedPhone));
    await db.runTransaction(async (transaction) => {
      const mapping = await transaction.get(mappingRef);
      if (mapping.exists) {
        const mappingData = mapping.data();
        if (mappingData.active === true && mappingData.user_id !== uid) {
          const error = new Error('This phone number is already linked to another account');
          error.code = 'phone-already-linked';
          throw error;
        }
      }

      transaction.update(ownedAlias.ref, updates);
      transaction.set(mappingRef, {
        phone_number: normalizedPhone,
        user_id: uid,
        alias_id: ownedAlias.id,
        active: true,
        verified_at: updates.verified_at,
        updated_at: updates.updated_at,
      });
    });

    res.json({ alias: { id: ownedAlias.id, ...ownedAlias.data(), ...updates } });
  } catch (error) {
    console.error('Check phone verification error:', error.message);
    const status = error.code === 'phone-already-linked'
      ? 409
      : (error.status >= 400 && error.status < 500 ? 400 : 500);
    res.status(status).json({ error: error.message || 'Failed to verify phone number' });
  }
});

router.delete('/phone-aliases', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { id } = req.query;
    
    if (!id) return res.status(400).json({ error: 'Missing ID' });
    
    const ref = db.collection('phone_aliases').doc(id);
    const doc = await ref.get();
    
    if (!doc.exists || doc.data().user_id !== uid) return res.status(404).json({ error: 'Not found' });
    
    const aliasData = doc.data();
    const normalizedPhone = normalizeE164(aliasData.phone_number);
    if (normalizedPhone) {
      const mappingRef = db.collection('phone_number_mappings').doc(phoneMappingId(normalizedPhone));
      await db.runTransaction(async (transaction) => {
        const mapping = await transaction.get(mappingRef);
        transaction.delete(ref);
        if (mapping.exists && mapping.data().user_id === uid && mapping.data().alias_id === id) {
          transaction.set(mappingRef, {
            ...mapping.data(),
            active: false,
            deactivated_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
      });
    } else {
      await ref.delete();
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete phone alias' });
  }
});

// ----------------------------------------------------
// TWILIO CONFIG
// ----------------------------------------------------
router.get('/twilio-config', requireAuth, (req, res) => {
  res.json({ phoneNumber: process.env.TWILIO_PHONE_NUMBER || null });
});

module.exports = router;
