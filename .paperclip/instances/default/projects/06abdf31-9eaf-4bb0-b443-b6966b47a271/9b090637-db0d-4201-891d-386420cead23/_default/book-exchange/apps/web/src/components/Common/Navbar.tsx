import { Link } from 'react-router-dom'
import { useAuth } from '../../store/auth.store'

export function Navbar() {
  const { user, profile, signOut } = useAuth()
  if (!user) return null
  return (
    <nav className="flex items-center gap-4 px-4 py-2 border-b">
      <Link to="/" className="font-semibold">BookExchange</Link>
      <Link to="/my-books">My books</Link>
      <Link to="/add-book">Add</Link>
      <span className="ml-auto text-sm">{profile?.display_name}</span>
      <button onClick={signOut} className="text-sm underline">Sign out</button>
    </nav>
  )
}
