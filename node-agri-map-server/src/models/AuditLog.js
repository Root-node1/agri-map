const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
  eventKey: { type: String, required: true, unique: true, index: true },
  actorId: { type: String, default: null },
  action: { type: String, required: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });

module.exports = mongoose.model('AuditLog', auditLogSchema);
