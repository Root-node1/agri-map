import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useUser } from './contexts/UserContext'
import { useAuth } from './contexts/AuthContext'
import Layout from './components/layout/Layout'
import ProtectedRoute from './components/auth/ProtectedRoute'
import UserOnboarding from './pages/public/UserOnboarding'
import Home from './pages/public/Home'
import About from './pages/public/About'
import PrivacyPolicy from './pages/public/PrivacyPolicy'
import TermsConditions from './pages/public/TermsConditions'
import Landing from './pages/public/LandingPage'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import ForgotPassword from './pages/auth/ForgotPassword'

import FarmerDashboard from './pages/dashboard/FarmerDashboard'
import CooperativeDashboard from './pages/dashboard/CooperativeDashboard'
import AdminDashboard from './pages/dashboard/AdminDashboard'

import Fields from './pages/farm/Fields'
import HeatmapView from './pages/farm/HeatmapView'
import SatelliteAnalysis from './pages/farm/SatelliteAnalysis'
import FieldDetails from './pages/farm/FieldDetails'
import FieldReport from './pages/farm/FieldReport'
import NewField from './pages/farm/NewField'
import FarmerProfileSetup from './pages/farm/FarmerProfileSetup'
import Cooperatives from './pages/public/Cooperatives'
import CooperativeDetails from './pages/public/CooperativeDetails'
import CooperativeRegister from './pages/public/CooperativeRegister'
import Settings from './pages/public/Settings'

import Loans from './pages/finance/Loans'
import LoanDashboard from './pages/finance/LoanDashboard'
import CarbonMarketplace from './pages/finance/CarbonMarketplace'
import Tokenization from './pages/finance/Tokenization'
import WalletDashboard from './pages/wallet/WalletDashboard'
import ChatbotPage from './pages/chatbot/ChatbotPage'
import CropDetection from './pages/ai/CropDetection'
import SoilAnalysis from './pages/ai/SoilAnalysis'
import YieldPrediction from './pages/ai/YieldPrediction'
import VegetationHealth from './pages/ai/VegetationHealth'
import FieldAnalysis from './pages/ai/FieldAnalysis'
import Pricing from './pages/subscriptions/Pricing'
import ApiKeys from './pages/subscriptions/ApiKeys'

const Dashboard = () => {
  const { user } = useAuth()
  switch (user?.role) {
    case 'admin': return <AdminDashboard />
    case 'cooperative': return <CooperativeDashboard />
    default: return <FarmerDashboard />
  }
}

const guard = (element, props) => (
  <ProtectedRoute {...props}>{element}</ProtectedRoute>
)

function App() {
  const { isOnboarded } = useUser()

  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          {/* Public */}
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route
            path="/onboarding"
            element={isOnboarded ? <Navigate to="/dashboard" replace /> : <UserOnboarding />}
          />
          <Route path="/home" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsConditions />} />
          <Route path="/cooperatives" element={<Cooperatives />} />
          <Route path="/cooperatives/new" element={guard(<CooperativeRegister />)} />
          <Route path="/cooperatives/:id" element={<CooperativeDetails />} />

          {/* Authenticated */}
          <Route path="/dashboard" element={guard(<Dashboard />)} />
          <Route path="/farmer/register" element={guard(<FarmerProfileSetup />)} />
          <Route path="/fields" element={guard(<Fields />)} />
          <Route path="/fields/new" element={guard(<NewField />)} />
          <Route path="/fields/:id" element={guard(<FieldDetails />)} />
          <Route path="/fields/:id/report" element={guard(<FieldReport />)} />
          <Route path="/fields/:id/satellite" element={guard(<SatelliteAnalysis />)} />
          <Route path="/heatmap" element={guard(<HeatmapView />)} />
          <Route path="/settings" element={guard(<Settings />)} />
          <Route path="/chatbot" element={guard(<ChatbotPage />)} />

          {/* AI tools */}
          <Route path="/ai/crop-detection" element={guard(<CropDetection />)} />
          <Route path="/ai/soil-analysis" element={guard(<SoilAnalysis />)} />
          <Route path="/ai/yield-prediction" element={guard(<YieldPrediction />)} />
          <Route path="/ai/vegetation" element={guard(<VegetationHealth />)} />
          <Route path="/ai/field-analysis" element={guard(<FieldAnalysis />)} />

          {/* Finance */}
          <Route path="/finance/loans" element={guard(<Loans />)} />
          <Route path="/finance/loans/dashboard" element={guard(<LoanDashboard />)} />
          <Route path="/finance/carbon" element={guard(<CarbonMarketplace />)} />
          <Route path="/finance/tokenization" element={guard(<Tokenization />)} />
          <Route path="/finance/tokenize" element={guard(<Tokenization />)} />
          <Route path="/wallet" element={guard(<WalletDashboard />)} />
          <Route path="/subscriptions" element={guard(<Pricing />)} />
          <Route path="/api-keys" element={guard(<ApiKeys />)} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  )
}

export default App
