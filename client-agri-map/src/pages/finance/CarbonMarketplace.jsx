import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import PageHeader from '../../components/ui/PageHeader'
import { carbonCreditAPI } from '../../services/api'
import { demoCarbonCredits } from '../../lib/demoData'

const CarbonMarketplace = () => {
  const [credits, setCredits] = useState([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  useEffect(() => {
    carbonCreditAPI.listVerified()
      .then((data) => setCredits(data?.credits || data || []))
      .catch(() => setCredits(demoCarbonCredits))
      .finally(() => setLoading(false))
  }, [])

  const sell = async (credit) => {
    setMessage('')
    try {
      await carbonCreditAPI.sell({ credit_id: credit.id || credit._id })
      setCredits((prev) => prev.map((c) => (c === credit ? { ...c, status: 'sold' } : c)))
      setMessage('Credit sold; proceeds credited to your wallet.')
    } catch (error) {
      setMessage(error?.response?.data?.error || 'Could not sell this credit.')
    }
  }

  const tons = (c) => Number(c.amountInTons ?? c.carbon_tons ?? c.amount ?? 0)
  const total = credits.reduce((sum, c) => sum + tons(c), 0)
  const sold = credits.filter((c) => c.status === 'sold').reduce((sum, c) => sum + tons(c), 0)
  const stats = { total, available: total - sold, sold }

  return (
    <div>
      <PageHeader eyebrow="Finance" title="Carbon Credit Marketplace" description="Buy and sell verified carbon credits from agricultural fields" />

      {message && <div role="status" className="mb-6 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-200 text-sm">{message}</div>}

      <div className="dashboard-grid dashboard-grid-3 mb-8">
        <div className="stat-card text-center"><p className="text-xs text-slate-400">Total Credits</p><p className="text-3xl font-bold text-white mt-2">{stats.total.toFixed(1)}t</p></div>
        <div className="stat-card text-center"><p className="text-xs text-slate-400">Available</p><p className="text-3xl font-bold text-emerald-300 mt-2">{stats.available.toFixed(1)}t</p></div>
        <div className="stat-card text-center"><p className="text-xs text-slate-400">Sold</p><p className="text-3xl font-bold text-white mt-2">{stats.sold.toFixed(1)}t</p></div>
      </div>

      {loading ? <p className="text-slate-400">Loading credits...</p> : credits.length === 0 ? (
        <div className="frosted-panel">
          <p className="text-slate-400">No credits yet. Tokenize a field to create your first credit.</p>
          <Link to="/finance/tokenization" className="text-emerald-300 text-sm">Tokenize a field →</Link>
        </div>
      ) : (
        <div className="dashboard-grid dashboard-grid-2 gap-6">
          {credits.map((credit) => {
            const id = credit.id || credit._id
            const creditTons = tons(credit)
            return (
              <div key={id} className="frosted-panel">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="text-lg font-semibold text-white">{credit.field || `Field ${credit.fieldId || credit.field_id}`}</h3>
                    <p className="text-2xl font-bold text-emerald-300 mt-1">{creditTons.toFixed(1)}t CO₂</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs capitalize ${
                    credit.status === 'available' ? 'bg-emerald-500/20 text-emerald-300' :
                    credit.status === 'tokenized' ? 'bg-blue-500/20 text-blue-300' : 'bg-slate-500/20 text-slate-300'
                  }`}>{credit.status}</span>
                </div>
                <p className="text-slate-400 text-sm mb-4">Value: KES {Number(credit.totalValue ?? credit.value_kes ?? credit.price ?? 0).toLocaleString()}</p>
                {credit.status !== 'sold' && (
                  <button className="btn-primary text-sm" onClick={() => sell(credit)}>Sell credits</button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default CarbonMarketplace
