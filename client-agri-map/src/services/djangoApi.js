// Compatibility shim: api.js owns the single Django client and its interceptors.
export {
  djangoClient as default,
  djangoClient,
  authAPI,
  farmerAPI,
  cooperativeAPI,
  fieldAPI,
  satelliteAPI,
  analysisAPI,
  aiAPI,
  carbonAPI,
  soilAPI,
  reportAPI,
  healthAPI,
} from './api'
