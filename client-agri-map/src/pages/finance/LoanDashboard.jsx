import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import PageHeader from '../../components/ui/PageHeader'
import { loanAPI, paymentAPI } from '../../services/api'
import { useAuth } from '../../contexts/AuthContext'
import { demoLoans } from '../../lib/demoData'

const LoanDashboard = () => {
  const { user } = useAuth()
  const [loans, setLoans] = useState([])
  const [activeLoan, setActiveLoan] = useState(null)
  const [phone, setPhone] = useState('')
  const [amount, setAmount] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    loanAPI.getAll()
      .then((data) => {
        setLoans(data)
        setActiveLoan(data.find((loan) => ['approved', 'active'].includes(loan.status)) || null)
      })
      .catch(() => {
        setLoans(demoLoans)
        setActiveLoan(demoLoans.find((loan) => loan.status === 'active') || null)
      })
  }, [])

  const disburse = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setMessage('')
    try {
      const result = activeLoan?.status === 'approved'
        ? await paymentAPI.disburse({
          loan_id: activeLoan.id || activeLoan._id,
          phone,
          ...(amount ? { amount: Number(amount) } : {}),
        })
        : await paymentAPI.disburse({ user_id: user?.id, phone, amount: Number(amount) })
      setMessage(`M-PESA transfer initiated. Reference: ${result.reference || 'pending'}`)
    } catch (error) {
      setMessage(error?.response?.data?.error || 'Could not initiate the transfer.')
    } finally {
      setSubmitting(false)
    }
  }

  const schedule = Array.from({ length: 6 }, (_, i) => ({
    date: new Date(2026, 6 + i, 15).toLocaleDateString(),
    amount: activeLoan?.amount ? Math.round(activeLoan.amount / 6) : 0,
    status: i === 0 ? 'upcoming' : 'scheduled',
  }))

  return (
    <div>
      <PageHeader eyebrow="Finance" title="Loan Dashboard" description="Active loans and repayment schedule" />

      {message && <div role="status" className="mb-6 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-200 text-sm">{message}</div>}

      {activeLoan ? (
        <>
          <div className="dashboard-grid dashboard-grid-4 mb-8">
            <div className="stat-card"><p className="text-xs text-slate-400">Original Amount</p><p className="text-2xl font-bold text-white mt-2">KES {Number(activeLoan.amount || 0).toLocaleString()}</p></div>
            <div className="stat-card"><p className="text-xs text-slate-400">Remaining</p><p className="text-2xl font-bold text-white mt-2">KES {Number(activeLoan.remaining ?? activeLoan.amount ?? 0).toLocaleString()}</p></div>
            <div className="stat-card"><p className="text-xs text-slate-400">Interest Rate</p><p className="text-2xl font-bold text-white mt-2">{activeLoan.interest ?? '—'}%</p></div>
            <div className="stat-card"><p className="text-xs text-slate-400">Next Payment</p><p className="text-2xl font-bold text-emerald-300 mt-2">{activeLoan.nextPayment || '—'}</p></div>
          </div>

          <div className="frosted-panel mb-8">
            <h3 className="text-lg font-semibold text-white mb-4">Withdraw to M-PESA</h3>
            <form onSubmit={disburse} className="grid gap-4 md:grid-cols-3">
              <div>
                <label htmlFor="mpesa-phone" className="block text-sm text-slate-300 mb-1">M-PESA phone (07…)</label>
                <input id="mpesa-phone" name="tel" type="tel" inputMode="tel" autoComplete="tel" required
                  value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712345678"
                  className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-emerald-400" />
              </div>
              <div>
                <label htmlFor="disburse-amount" className="block text-sm text-slate-300 mb-1">Amount (KES)</label>
                <input id="disburse-amount" type="number" min="1" required={activeLoan?.status !== 'approved'} value={amount} onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-2.5 text-white outline-none focus:ring-2 focus:ring-emerald-400" />
              </div>
              <button type="submit" disabled={submitting} className="btn-primary self-end justify-center disabled:opacity-60">
                {submitting ? 'Sending...' : 'Send to M-PESA'}
              </button>
            </form>
          </div>

          <div className="frosted-panel">
            <h3 className="text-lg font-semibold text-white mb-4">Repayment Schedule</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-slate-400 border-b border-white/10"><th className="py-3 text-left">Date</th><th className="py-3 text-left">Amount</th><th className="py-3 text-left">Status</th></tr></thead>
                <tbody>
                  {schedule.map((row, i) => (
                    <tr key={i} className="border-b border-white/5 text-slate-300">
                      <td className="py-3">{row.date}</td>
                      <td className="py-3">KES {row.amount.toLocaleString()}</td>
                      <td className="py-3"><span className={`px-2 py-0.5 rounded-full text-xs ${row.status === 'upcoming' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/5'}`}>{row.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <p className="text-slate-400">No active loans. <Link to="/finance/loans" className="text-emerald-300">Apply for a loan</Link></p>
      )}
      {loans.length > 0 && !activeLoan && <p className="mt-4 text-sm text-slate-400">{loans.length} application(s) awaiting review.</p>}
    </div>
  )
}

export default LoanDashboard
