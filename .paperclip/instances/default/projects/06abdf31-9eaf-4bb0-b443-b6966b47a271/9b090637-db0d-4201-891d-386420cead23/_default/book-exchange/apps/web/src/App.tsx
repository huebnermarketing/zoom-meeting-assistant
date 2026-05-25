import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './store/auth.store'
import { useAppSocket } from './hooks/useAppSocket'
import Login from './routes/Login'
import Signup from './routes/Signup'
import Onboarding from './routes/Onboarding'
import Home from './routes/Home'
import AddBook from './routes/AddBook'
import BookDetail from './routes/BookDetail'
import MyBooks from './routes/MyBooks'
import Swaps from './routes/Swaps'
import SwapDetail from './routes/SwapDetail'
import Wishlist from './routes/Wishlist'
import Notifications from './routes/Notifications'
import UserProfile from './routes/UserProfile'
import { Navbar } from './components/Common/Navbar'

function Guard({ children }: { children: JSX.Element }) {
  const { user, profile, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <div className="p-8">Loading…</div>
  if (!user) return <Navigate to="/login" state={{ from: loc }} />
  if (!profile) return <Navigate to="/onboarding" />
  return children
}

function OnboardingGate() {
  const { user, loading } = useAuth()
  if (loading) return <div className="p-8">Loading…</div>
  if (!user) return <Navigate to="/login" />
  return <Onboarding />
}

export default function App() {
  const init = useAuth(s => s.init)
  useEffect(() => { init() }, [init])
  useAppSocket()

  return (
    <>
      <Navbar />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/onboarding" element={<OnboardingGate />} />
        <Route path="/" element={<Guard><Home /></Guard>} />
        <Route path="/add-book" element={<Guard><AddBook /></Guard>} />
        <Route path="/books/:id" element={<Guard><BookDetail /></Guard>} />
        <Route path="/my-books" element={<Guard><MyBooks /></Guard>} />
        <Route path="/swaps" element={<Guard><Swaps /></Guard>} />
        <Route path="/swaps/:id" element={<Guard><SwapDetail /></Guard>} />
        <Route path="/wishlist" element={<Guard><Wishlist /></Guard>} />
        <Route path="/notifications" element={<Guard><Notifications /></Guard>} />
        <Route path="/profile/:id" element={<Guard><UserProfile /></Guard>} />
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </>
  )
}
