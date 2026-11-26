// Compatibility shim: api.js owns the single Node client and its interceptors.
export {
  nodeClient as default,
  nodeClient,
  loanAPI,
  carbonCreditAPI,
  paymentAPI,
  walletAPI,
  subscriptionAPI,
  chatbotAPI,
  nodeHealthAPI,
} from './api'
