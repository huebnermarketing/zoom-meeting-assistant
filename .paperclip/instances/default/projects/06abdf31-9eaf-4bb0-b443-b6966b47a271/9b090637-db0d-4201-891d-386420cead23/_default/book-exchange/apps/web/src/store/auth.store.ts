import { create } from 'zustand'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { http, call } from '../lib/api'
import type { Profile } from '../types'

interface AuthState {
  loading: boolean
  user: User | null
  session: Session | null
  profile: Profile | null
  init: () => Promise<void>
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  fetchProfile: () => Promise<void>
}

export const useAuth = create<AuthState>((set, get) => ({
  loading: true,
  user: null,
  session: null,
  profile: null,
  init: async () => {
    const { data: { session } } = await supabase.auth.getSession()
    set({ session, user: session?.user ?? null })
    if (session) await get().fetchProfile()
    supabase.auth.onAuthStateChange((_e, s) => {
      set({ session: s, user: s?.user ?? null })
    })
    set({ loading: false })
  },
  signIn: async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
    await get().fetchProfile()
  },
  signUp: async (email, password) => {
    const { error } = await supabase.auth.signUp({ email, password })
    if (error) throw error
  },
  signOut: async () => {
    await supabase.auth.signOut()
    set({ profile: null })
  },
  fetchProfile: async () => {
    try {
      const p = await call<Profile>(http.get('/profile/me'))
      set({ profile: p })
    } catch {
      set({ profile: null })
    }
  },
}))
