import React, { createContext, useContext, useEffect, useState } from 'react'
import { authAPI, apiError, clearTokens, getToken, setTokens } from '../services/api'
import { useUser } from './UserContext'

const AuthContext = createContext()

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within an AuthProvider')
  return context
}

export const AuthProvider = ({ children }) => {
  const { completeOnboarding, resetUser } = useUser()
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(getToken())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    const hydrate = async () => {
      if (!getToken()) {
        setLoading(false)
        return
      }
      try {
        const profile = await authAPI.me()
        if (!active) return
        setUser(profile)
        completeOnboarding(profile)
      } catch {
        if (!active) return
        clearTokens()
        setToken(null)
        setUser(null)
        resetUser()
      } finally {
        if (active) setLoading(false)
      }
    }
    hydrate()
    return () => { active = false }
  }, [completeOnboarding, resetUser])

  const applySession = (data) => {
    setTokens(data)
    setToken(data.access)
    setUser(data.user)
    completeOnboarding(data.user)
    return { success: true, user: data.user, needsProfile: data.needsProfile }
  }

  const login = async (email, password) => {
    try {
      return applySession(await authAPI.login({ email, password }))
    } catch (error) {
      return { success: false, error: apiError(error, 'Login failed') }
    }
  }

  const register = async (userData) => {
    try {
      return applySession(await authAPI.register(userData))
    } catch (error) {
      return { success: false, error: apiError(error, 'Registration failed') }
    }
  }

  const forgotPassword = async (email) => {
    try {
      const data = await authAPI.forgotPassword({ email })
      return { success: true, message: data.message, resetToken: data.reset_token }
    } catch (error) {
      return { success: false, error: apiError(error, 'Could not request a password reset') }
    }
  }

  const resetPassword = async (resetToken, newPassword) => {
    try {
      const data = await authAPI.resetPassword({ token: resetToken, new_password: newPassword })
      return { success: true, message: data.message }
    } catch (error) {
      return { success: false, error: apiError(error, 'Could not reset the password') }
    }
  }

  const logout = async () => {
    try {
      await authAPI.logout(localStorage.getItem('refreshToken'))
    } catch {
      // Local logout must still succeed when the API is unreachable.
    }
    clearTokens()
    setToken(null)
    setUser(null)
    resetUser()
  }

  const value = {
    user,
    token,
    loading,
    login,
    register,
    logout,
    forgotPassword,
    resetPassword,
    isAuthenticated: !!token || !!user,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthContext
