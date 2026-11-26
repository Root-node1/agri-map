import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { FiAlertCircle, FiLoader } from 'react-icons/fi'
import { useAuth } from '../../contexts/AuthContext'

const Register = () => {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'farmer', phone: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { register } = useAuth()
  const navigate = useNavigate()

  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }))

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const result = await register(form)
      if (result.success) navigate(result.needsProfile ? '/farmer/register' : '/dashboard', { replace: true })
      else setError(result.error || 'Registration failed')
    } catch {
      setError('An unexpected error occurred')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950/40 p-4">
      <motion.form
        onSubmit={handleSubmit}
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md frosted-panel p-8 rounded-3xl border-white/10 space-y-4"
      >
        <div>
          <h1 className="text-3xl font-bold text-white mb-2">Create your account</h1>
          <p className="text-slate-400">Join AgriMap to monitor fields and access finance.</p>
        </div>

        {error && (
          <div role="alert" className="flex items-start gap-2 bg-red-500/15 border border-red-500/40 text-red-200 px-4 py-3 rounded-2xl text-sm">
            <FiAlertCircle aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {[
          ['name', 'Full name', 'text'],
          ['email', 'Email address', 'email'],
          ['phone', 'Phone number (optional)', 'tel'],
          ['password', 'Password (8+ characters)', 'password'],
        ].map(([field, label, type]) => (
          <div key={field}>
            <label htmlFor={`register-${field}`} className="block text-sm font-medium text-slate-300 mb-1.5">{label}</label>
            <input
              id={`register-${field}`}
              name={field}
              type={type}
              autoComplete={field === 'password' ? 'new-password' : field}
              value={form[field]}
              onChange={update(field)}
              required={field === 'email' || field === 'password'}
              minLength={field === 'password' ? 8 : undefined}
              className="w-full px-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-white placeholder:text-slate-500 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/40 focus-visible:outline-none"
            />
          </div>
        ))}

        <div>
          <label htmlFor="register-role" className="block text-sm font-medium text-slate-300 mb-1.5">Account type</label>
          <select
            id="register-role"
            name="role"
            value={form.role}
            onChange={update('role')}
            className="w-full px-4 py-3 rounded-2xl bg-white/5 border border-white/10 text-white focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/40 focus-visible:outline-none"
          >
            <option value="farmer">Farmer</option>
            <option value="cooperative">Cooperative</option>
            <option value="investor">Investor</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full py-3 px-4 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-2xl disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 agrimap-focus"
        >
          {loading && <FiLoader size={16} className="animate-spin" aria-hidden="true" />}
          {loading ? 'Creating account...' : 'Create account'}
        </button>

        <p className="text-center text-sm text-slate-400">
          Already registered? <Link to="/login" className="text-emerald-400 rounded agrimap-focus">Sign in</Link>
        </p>
      </motion.form>
    </main>
  )
}

export default Register
