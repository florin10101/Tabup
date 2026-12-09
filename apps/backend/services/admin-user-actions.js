async function setUserDisabled(auth, actorUid, targetUid, disabled) {
  if (!targetUid || typeof disabled !== 'boolean') {
    const error = new Error('A user ID and account status are required');
    error.status = 400;
    throw error;
  }
  if (actorUid === targetUid && disabled) {
    const error = new Error('You cannot deactivate your own administrator account');
    error.status = 403;
    throw error;
  }
  return auth.updateUser(targetUid, { disabled });
}

module.exports = { setUserDisabled };
