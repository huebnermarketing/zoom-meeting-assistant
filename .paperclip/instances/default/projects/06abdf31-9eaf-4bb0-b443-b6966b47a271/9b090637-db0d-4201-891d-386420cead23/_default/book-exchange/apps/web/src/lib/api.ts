import axios, { AxiosError } from 'axios'
import { supabase } from './supabase'
import type { ApiResponse } from '../types'

export const http = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL })

http.interceptors.request.use(async (cfg) => {
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) {
    cfg.headers.Authorization = `Bearer ${session.access_token}`
  }
  return cfg
})

export async function call<T>(p: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  try {
    const r = await p
    if (!r.data.ok) throw new Error(r.data.error.message)
    return r.data.data
  } catch (e) {
    if (e instanceof AxiosError && e.response?.data?.error) {
      throw new Error(e.response.data.error.message)
    }
    throw e
  }
}
