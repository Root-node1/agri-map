import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import LoadingSpinner from '../ui/LoadingSpinner'
import { useAuth } from '../../contexts/AuthContext'

const ProtectedRoute = ({ children, requiredRole, requireFarmerProfile }) => {
  const { user, loading, isAuthenticated } = useAuth()
  const location = useLocation()

  if (loading) return <LoadingSpinner fullScreen />
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (requiredRole && user?.role !== requiredRole) return <Navigate to="/dashboard" replace />
  if (requireFarmerProfile && !user?.farmerProfile) return <Navigate to="/farmer/register" replace />

  return children
}

export default ProtectedRoute
