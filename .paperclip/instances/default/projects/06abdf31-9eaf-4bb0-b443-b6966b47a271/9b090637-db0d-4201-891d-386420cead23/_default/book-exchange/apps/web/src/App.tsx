import { useEffect } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './store/auth.store'
import Login from './routes/Login'
import Signup from './routes/Signup'
import Onboarding from './routes/Onboarding'
import Home from './routes/Home'
import AddBook from './routes/AddBook'
import BookDetail from './routes/BookDetail'
import MyBooks from './routes/MyBooks'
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
        <Route path="*" element={<Navigate to="/" />} />
      </Routes>
    </>
  )
}
