import React, { useState, useEffect } from 'react'
import PageHeader from '../../components/ui/PageHeader'
import { fieldAPI, carbonCreditAPI } from '../../services/api'
import LoadingSpinner from '../../components/ui/LoadingSpinner'

const Tokenization = () => {
  const [fields, setFields] = useState([])
  const [fieldId, setFieldId] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    fieldAPI.getAll().then((data) => {
      setFields(data)
      if (data.length) setFieldId(data[0].id)
    }).catch(() => setFields([]))
  }, [])

  const tokenize = async () => {
    if (!fieldId) return
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const { data } = await carbonCreditAPI.tokenize({ field_id: Number(fieldId) })
      setResult(data)
    } catch (err) {
      setError(err?.response?.data?.error || 'Tokenization failed. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <PageHeader eyebrow="Finance" title="Carbon Credit Tokenization" description="Convert verified field carbon into tradeable credits" />

      <div className="dashboard-grid dashboard-grid-2 gap-6">
        <div className="frosted-panel">
          <h3 className="text-lg font-semibold text-white mb-4">Select a field</h3>
          {fields.length === 0 ? <p className="text-slate-400">No fields available yet.</p> : (
            <div className="space-y-3">
              {fields.map((field) => (
                <button
                  key={field.id}
                  type="button"
                  onClick={() => { setFieldId(field.id); setResult(null) }}
                  aria-pressed={fieldId === field.id}
                  className={`w-full text-left p-4 rounded-xl border transition focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    fieldId === field.id ? 'border-emerald-500 bg-emerald-500/10' : 'border-white/10 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  <p className="font-semibold text-white">{field.name}</p>
                  <p className="text-sm text-slate-400">{field.area_ha ? `${field.area_ha} ha` : field.location}</p>
                </button>
              ))}
            </div>
          )}
          <button className="btn-primary w-full mt-4 justify-center" onClick={tokenize} disabled={!fieldId || loading}>
            {loading ? 'Tokenizing...' : 'Tokenize carbon'}
          </button>
          {error && <p role="alert" className="mt-3 text-sm text-rose-300">{error}</p>}
        </div>

        <div className="frosted-panel">
          <h3 className="text-lg font-semibold text-white mb-4">Result</h3>
          {loading ? <LoadingSpinner /> : result ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-4">
                <p className="text-xs text-slate-400">Credit ID</p>
                <p className="font-mono text-emerald-300 break-all">{result.creditId || result.id || result._id}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white/5 p-3"><span className="text-slate-400">Carbon</span><p className="text-white font-bold">{Number(result.amountInTons ?? result.carbon_tons ?? 0).toFixed(2)}t</p></div>
                <div className="rounded-xl bg-white/5 p-3"><span className="text-slate-400">Value</span><p className="text-white font-bold">KES {Number(result.totalValue ?? result.value_kes ?? 0).toLocaleString()}</p></div>
              </div>
              <p className="text-sm text-emerald-300">Credit added to your wallet and audit log.</p>
            </div>
          ) : (
            <p className="text-slate-400 text-sm">Select a field, then tokenize its verified carbon sequestration.</p>
          )}
        </div>
      </div>
    </div>
  )
}

export default Tokenization
