const AuditLog = require('../models/AuditLog');

// Returns false when the unique event key was already claimed (duplicate delivery).
const claim = async (eventKey, actorId, action, payload) => {
  if (await AuditLog.findOne({ eventKey })) return false;
  try {
    await AuditLog.create({ eventKey, actorId: actorId == null ? null : String(actorId), action, payload });
    return true;
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
};

const release = async eventKey => {
  await AuditLog.deleteOne({ eventKey });
};

module.exports = { claim, release };
