import axios from 'axios'

// Both clients are host-only paths; every request below starts with /api/.
const host = (url, fallback) => (url || fallback).replace(/\/+$/, '').replace(/\/api$/, '')
const djangoHost = host(import.meta.env.VITE_DJANGO_API_URL || import.meta.env.VITE_API_URL, 'http://localhost:8000')
const nodeHost = host(import.meta.env.VITE_NODE_API_URL, 'http://localhost:5000')

export const getToken = () => localStorage.getItem('token')
export const setTokens = ({ access, refresh }) => {
  if (access) localStorage.setItem('token', access)
  if (refresh) localStorage.setItem('refreshToken', refresh)
}
export const clearTokens = () => {
  localStorage.removeItem('token')
  localStorage.removeItem('refreshToken')
}

let refreshing = null
const refreshAccessToken = () => {
  if (!refreshing) {
    refreshing = axios
      .post(`${djangoHost}/api/auth/refresh/`, { refresh: localStorage.getItem('refreshToken') })
      .then(({ data }) => {
        setTokens(data)
        return data.access
      })
      .catch(() => {
        clearTokens()
        return null
      })
      .finally(() => { refreshing = null })
  }
  return refreshing
}

const createClient = (baseURL) => {
  const client = axios.create({ baseURL, headers: { 'Content-Type': 'application/json' }, timeout: 60000 })
  client.interceptors.request.use((config) => {
    const token = getToken()
    if (token) config.headers.Authorization = `Bearer ${token}`
    if (config.data instanceof FormData) delete config.headers['Content-Type']
    return config
  })
  client.interceptors.response.use(
    (response) => response,
    async (error) => {
      const config = error.config
      const isRefresh = config?.url?.includes('/auth/refresh/')
      if (error.response?.status === 401 && config && !config._retry && !isRefresh && localStorage.getItem('refreshToken')) {
        config._retry = true
        const token = await refreshAccessToken()
        if (token) {
          config.headers.Authorization = `Bearer ${token}`
          return client(config)
        }
      }
      return Promise.reject(error)
    },
  )
  return client
}

export const djangoClient = createClient(djangoHost)
export const nodeClient = createClient(nodeHost)

/* ---------- response helpers ---------- */
const unwrap = (res) => res.data?.data ?? res.data
export const unwrapList = (res) => {
  const d = res.data?.data ?? res.data
  if (Array.isArray(d)) return d
  if (Array.isArray(d?.results)) return d.results
  if (Array.isArray(d?.users)) return d.users
  if (Array.isArray(d?.loans)) return d.loans
  if (Array.isArray(d?.credits)) return d.credits
  if (Array.isArray(d?.transactions)) return d.transactions
  return []
}
export const apiError = (err, fallback = 'Something went wrong. Please try again.') => {
  const d = err?.response?.data
  if (!d) return err?.message || fallback
  if (typeof d === 'string') return d
  if (d.detail) return d.detail
  if (d.error) return d.error
  const first = Object.entries(d)[0]
  if (first) return `${first[0]}: ${[].concat(first[1]).join(' ')}`
  return fallback
}

/* ---------- Auth (Django only) ---------- */
export const authAPI = {
  register: (data) => djangoClient.post('/api/auth/register/', data).then(unwrap),
  login: (data) => djangoClient.post('/api/auth/login/', data).then(unwrap),
  refresh: (refresh) => djangoClient.post('/api/auth/refresh/', { refresh }).then(unwrap),
  logout: (refresh) => djangoClient.post('/api/auth/logout/', { refresh }).then(unwrap),
  me: () => djangoClient.get('/api/auth/me/').then(unwrap),
  users: () => djangoClient.get('/api/auth/users/').then(unwrapList),
  forgotPassword: (data) => djangoClient.post('/api/auth/forgot-password/', data).then(unwrap),
  resetPassword: (data) => djangoClient.post('/api/auth/reset-password/', data).then(unwrap),
}

/* ---------- Django: fields, imagery, analysis ---------- */
export const fieldAPI = {
  getAll: () => djangoClient.get('/api/fields/').then(unwrapList),
  getById: (id) => djangoClient.get(`/api/fields/${id}/`).then(unwrap),
  create: ({ name, geometry, ...rest }) => djangoClient.post('/api/fields/', { name, geometry, ...rest }).then(unwrap),
  update: (id, data) => djangoClient.put(`/api/fields/${id}/`, data).then(unwrap),
  delete: (id) => djangoClient.delete(`/api/fields/${id}/`).then(unwrap),
  getGeoJSON: () => djangoClient.get('/api/fields/geojson/').then(unwrap),
}

export const satelliteAPI = {
  fetch: (data) => djangoClient.post('/api/satellite/fetch/', data).then(unwrap),
  process: (data) => djangoClient.post('/api/satellite/process/', data).then(unwrap),
  getImages: () => djangoClient.get('/api/satellite/images/').then(unwrapList),
  getImage: (id) => djangoClient.get(`/api/satellite/images/${id}/`).then(unwrap),
  getJobs: () => djangoClient.get('/api/satellite/jobs/').then(unwrapList),
  getJob: (id) => djangoClient.get(`/api/satellite/jobs/${id}/`).then(unwrap),
}

export const reportAPI = {
  getFieldReport: (fieldId) => djangoClient.get(`/api/reports/field/${fieldId}/`).then(unwrap),
}

export const carbonAPI = {
  getForField: (fieldId) => djangoClient.get(`/api/carbon/${fieldId}/`).then(unwrap),
  create: (fieldId, data) => djangoClient.post(`/api/carbon/${fieldId}/create/`, data).then(unwrap),
}

export const soilAPI = {
  getForField: (fieldId) => djangoClient.get(`/api/soil/${fieldId}/`).then(unwrap),
}

export const farmerAPI = {
  register: (data) => djangoClient.post('/api/farmers/register/', data).then(unwrap),
  getMe: () => djangoClient.get('/api/farmers/me/').then(unwrap),
}

export const cooperativeAPI = {
  getAll: () => djangoClient.get('/api/cooperatives/').then(unwrapList),
  getById: (id) => djangoClient.get(`/api/cooperatives/${id}/`).then(unwrap),
  create: (data) => djangoClient.post('/api/cooperatives/', data).then(unwrap),
  getMembers: (id) => djangoClient.get(`/api/farmers/cooperatives/${id}/members/`).then(unwrapList),
  addMember: (id, data) => djangoClient.post(`/api/farmers/cooperatives/${id}/members/`, data).then(unwrap),
  updateMember: (id, memberId, data) => djangoClient.put(`/api/farmers/cooperatives/${id}/members/${memberId}/`, data).then(unwrap),
  removeMember: (id, memberId) => djangoClient.delete(`/api/farmers/cooperatives/${id}/members/${memberId}/`).then(unwrap),
}

export const analysisAPI = {
  getVegetation: (id) => djangoClient.get(`/api/analysis/vegetation/${id}/`).then(unwrap),
  getDegradation: (id) => djangoClient.get(`/api/analysis/degradation/${id}/`).then(unwrap),
  getTrends: (id) => djangoClient.get(`/api/analysis/trends/${id}/`).then(unwrap),
  getCropArea: (id) => djangoClient.get(`/api/analysis/crop-area/${id}/`).then(unwrap),
  getBoundaries: (id) => djangoClient.get(`/api/analysis/boundaries/${id}/`).then(unwrap),
  predictCrop: (id, data) => djangoClient.post(`/api/analysis/crop-type/${id}/`, data).then(unwrap),
  predictSoil: (id, data) => djangoClient.post(`/api/analysis/soil-composition/${id}/`, data).then(unwrap),
  getSoil: (id) => djangoClient.get(`/api/soil/${id}/`).then(unwrap),
  getCropType: (id) => djangoClient.get(`/api/analysis/crop-type/${id}/`).then(unwrap),
}

// The AI pages use a flat alias over the same Django analysis endpoints.
export const aiAPI = {
  analyzeField: ({ fieldId }) => analysisAPI.getVegetation(fieldId),
  detectCrop: (data) => analysisAPI.predictCrop(data.fieldId || data.field_id, data),
  analyzeSoil: (data) => analysisAPI.predictSoil(data.fieldId || data.field_id, data),
  analyzeVegetation: ({ fieldId }) => analysisAPI.getVegetation(fieldId),
  predictYield: ({ fieldId }) => analysisAPI.getCropArea(fieldId),
}

export const healthAPI = {
  check: () => djangoClient.get('/api/health/').then(unwrap),
}

/* ---------- Node: finance ---------- */
export const loanAPI = {
  apply: (data) => nodeClient.post('/api/loans/apply', data).then(unwrap),
  getAll: () => nodeClient.get('/api/loans').then(unwrapList),
  getStatus: (id) => nodeClient.get(`/api/loans/${id}`).then(unwrap),
  getMyLoans: () => nodeClient.get('/api/loans').then(unwrapList),
}

export const carbonCreditAPI = {
  listVerified: () => nodeClient.get('/api/carbon-credits').then(unwrapList),
  tokenize: (data) => nodeClient.post('/api/carbon-credits/tokenize', data).then(unwrap),
  sell: (data) => nodeClient.post('/api/carbon-credits/sell', data).then(unwrap),
}

export const paymentAPI = {
  deposit: (data) => nodeClient.post('/api/payments/deposit', data).then(unwrap),
  repay: (data) => nodeClient.post('/api/payments/repay', data).then(unwrap),
  disburse: (data) => nodeClient.post('/api/payments/disburse', data).then(unwrap),
  initiate: (data) => paymentAPI.deposit(data),
}

export const walletAPI = {
  getBalance: () => nodeClient.get('/api/wallet').then(unwrap),
  getTransactions: () => nodeClient.get('/api/wallet/transactions').then(unwrapList),
  deposit: (data) => paymentAPI.deposit(data),
}

export const subscriptionAPI = {
  getPlans: () => nodeClient.get('/api/subscriptions/plans').then(unwrap),
  getMySubscription: () => nodeClient.get('/api/subscriptions/my-subscription').then(unwrap),
  create: (data) => nodeClient.post('/api/subscriptions/create', data).then(unwrap),
  generateApiKey: (data) => nodeClient.post('/api/subscriptions/generate-api-key', data).then(unwrap),
  getApiKeys: () => nodeClient.get('/api/subscriptions/api-keys').then(unwrapList),
  getUsage: () => nodeClient.get('/api/subscriptions/usage').then(unwrap),
  revokeApiKey: (id) => nodeClient.delete(`/api/subscriptions/api-keys/${id}`).then(unwrap),
}

export const chatbotAPI = {
  sendMessage: (message, context) => nodeClient.post('/api/chatbot/message', { message, context }).then(unwrap),
  getHistory: () => nodeClient.get('/api/chatbot/history').then(unwrap),
  clearHistory: () => nodeClient.delete('/api/chatbot/history').then(unwrap),
}

export const nodeHealthAPI = {
  check: () => nodeClient.get('/health').then(unwrap),
}

export default {
  fieldAPI, satelliteAPI, reportAPI, carbonAPI, soilAPI, farmerAPI, cooperativeAPI,
  analysisAPI, aiAPI, authAPI, healthAPI, loanAPI, carbonCreditAPI, paymentAPI,
  walletAPI, subscriptionAPI, chatbotAPI, nodeHealthAPI,
}
