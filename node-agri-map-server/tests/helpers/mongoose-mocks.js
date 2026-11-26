const { beforeEach, afterEach } = require('node:test');
const mongoose = require('mongoose');

// shortcut: in-memory stand-ins for Mongo; every test starts from empty stores.
const modelNames = ['Wallet', 'Transaction', 'Loan', 'CarbonCredit', 'Payment', 'AuditLog'];
const models = Object.fromEntries(modelNames.map(name => [name, require(`../../src/models/${name}`)]));
const idFields = {
  Wallet: 'walletId', Transaction: 'transactionId', Loan: 'loanId',
  CarbonCredit: 'creditId', Payment: 'paymentId', AuditLog: 'eventKey'
};
const idPrefixes = {
  Wallet: 'wallet', Transaction: 'txn', Loan: 'loan', CarbonCredit: 'cc', Payment: 'pay'
};

let stores = {};
let originals = [];

const matches = (doc, query = {}) => Object.entries(query).every(([key, value]) => {
  if (value === undefined) return true;
  if (key === '_id') return String(doc._id) === String(value);
  return String(doc[key]) === String(value);
});

const install = () => {
  stores = {};
  originals = [];
  for (const [name, Model] of Object.entries(models)) {
    const store = [];
    stores[name] = store;
    originals.push({
      Model,
      findOne: Model.findOne,
      find: Model.find,
      create: Model.create,
      deleteOne: Model.deleteOne,
      save: Model.prototype.save
    });

    Model.prototype.save = async function save() {
      if (!this._id) this._id = new mongoose.Types.ObjectId();
      const field = idFields[name];
      if (field && idPrefixes[name] && !this[field]) {
        this[field] = `${idPrefixes[name]}_${store.length + 1}`;
      }
      this.createdAt = this.createdAt || new Date(Date.now() + store.length);
      this.updatedAt = new Date();
      if (!store.includes(this)) store.push(this);
      return this;
    };

    Model.findOne = async query => store.find(doc => matches(doc, query)) || null;
    Model.find = query => {
      const rows = store.filter(doc => matches(doc, query));
      rows.sort = () => Promise.resolve(
        Array.prototype.sort.call(rows, (a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      );
      return rows;
    };
    Model.create = async data => {
      const doc = new Model(data);
      await doc.save();
      return doc;
    };
    Model.deleteOne = async query => {
      const index = store.findIndex(doc => matches(doc, query));
      if (index >= 0) store.splice(index, 1);
    };
  }
};

const restore = () => {
  for (const original of originals) {
    original.Model.findOne = original.findOne;
    original.Model.find = original.find;
    original.Model.create = original.create;
    original.Model.deleteOne = original.deleteOne;
    original.Model.prototype.save = original.save;
  }
  originals = [];
};

beforeEach(install);
afterEach(restore);

const getStore = name => stores[name];

module.exports = { getStore };
