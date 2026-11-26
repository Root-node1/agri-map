const crypto = require('crypto');

// Node only mints subscription API keys; login tokens are issued by Django.
const generateAPIKey = () => `ak_${crypto.randomBytes(24).toString('hex')}`;

module.exports = { generateAPIKey };
