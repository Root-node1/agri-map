require('dotenv').config();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const errorHandler = require('./src/middleware/errorHandler');
const logger = require('./src/utils/logger');

const authRoutes = require('./src/routes/authRoutes');
const loanRoutes = require('./src/routes/loanRoutes');
const carbonCreditRoutes = require('./src/routes/carbonCreditRoutes');
const walletRoutes = require('./src/routes/walletRoutes');
const paymentRoutes = require('./src/routes/paymentRoutes');
const paystackWebhookRoutes = require('./src/routes/paystackWebhookRoutes');
const webhookRoutes = require('./src/routes/webhookRoutes');
const aiRoutes = require('./src/routes/aiRoutes');
const chatbotRoutes = require('./src/routes/chatbotRoutes');
const subscriptionRoutes = require('./src/routes/subscriptionRoutes');

const farmersRoutes = require('./src/routes/farmersRoutes');
const cooperativesRoutes = require('./src/routes/cooperativesRoutes');
const satelliteRoutes = require('./src/routes/satelliteRoutes');
const analysisRoutes = require('./src/routes/analysisRoutes');
const carbonRoutes = require('./src/routes/carbonRoutes');
const reportsRoutes = require('./src/routes/reportsRoutes');

const app = express();

app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : '*',
  credentials: true,
  optionsSuccessStatus: 200
}));
app.use(compression());

if (process.env.NODE_ENV !== 'test') {
  app.use('/api', rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: { success: false, message: 'Too many requests' }
  }));
}

// Paystack needs the untouched bytes for HMAC verification; parse raw only here.
app.use('/api/webhooks/paystack', express.raw({ type: 'application/json' }));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('combined', { stream: { write: message => logger.info(message.trim()) } }));
}

app.get('/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? 'OK' : 'degraded',
    mongodb: connected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: process.env.NODE_ENV
  });
});

app.get('/', (req, res) => res.redirect('/api'));

app.use('/api/auth', authRoutes);
app.use('/api/loans', loanRoutes);
app.use('/api/carbon-credits', carbonCreditRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/webhooks/paystack', paystackWebhookRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/subscriptions', subscriptionRoutes);

app.use('/api/farmers', farmersRoutes);
app.use('/api/cooperatives', cooperativesRoutes);
app.use('/api/satellite', satelliteRoutes);
app.use('/api/analysis', analysisRoutes);
app.use('/api/carbon', carbonRoutes);
app.use('/api/reports', reportsRoutes);

app.get('/api', (req, res) => {
  res.json({
    success: true,
    message: 'AgriMap finance API',
    version: '2.0.0',
    endpoints: {
      me: '/api/auth/me',
      health: '/health',
      loans: '/api/loans',
      carbonCredits: '/api/carbon-credits',
      wallet: '/api/wallet',
      payments: '/api/payments',
      webhooks: '/api/webhooks/paystack'
    }
  });
});

app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found', path: req.path });
});

app.use(errorHandler);

if (require.main === module) {
  const connectDB = require('./src/config/database');
  connectDB().then(() => {
    const port = process.env.PORT || 5000;
    app.listen(port, () => logger.info(`AgriMap finance API listening on port ${port}`));
  });
}

module.exports = app;
