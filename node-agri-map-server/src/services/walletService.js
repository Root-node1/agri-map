const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');
const ApiError = require('../utils/ApiError');
const { round2 } = require('../utils/money');

const getOrCreateWallet = async userId => {
  const id = String(userId);
  let wallet = await Wallet.findOne({ userId: id });
  if (!wallet) {
    wallet = new Wallet({ userId: id, currency: 'KES', balance: 0 });
    await wallet.save();
  }
  return wallet;
};

const addTransaction = async ({ wallet, userId, amount, type, category, description, reference, status = 'completed' }) => {
  const value = round2(amount);
  if (!Number.isFinite(value) || value <= 0) throw new ApiError(400, 'Invalid transaction amount');

  const balance = round2((Number(wallet.balance) || 0) + (type === 'credit' ? value : -value));
  if (balance < 0) throw new ApiError(400, 'Insufficient wallet balance');

  const transaction = new Transaction({
    walletId: String(wallet._id),
    userId: String(userId),
    amount: value,
    type,
    category,
    status,
    description,
    reference: reference || null,
    completedAt: status === 'completed' ? new Date() : null
  });
  await transaction.save();

  wallet.balance = balance;
  if (type === 'credit') wallet.totalCredited = round2((Number(wallet.totalCredited) || 0) + value);
  else wallet.totalDebited = round2((Number(wallet.totalDebited) || 0) + value);
  wallet.lastTransactionDate = new Date();
  await wallet.save();
  return transaction;
};

module.exports = { getOrCreateWallet, addTransaction };
