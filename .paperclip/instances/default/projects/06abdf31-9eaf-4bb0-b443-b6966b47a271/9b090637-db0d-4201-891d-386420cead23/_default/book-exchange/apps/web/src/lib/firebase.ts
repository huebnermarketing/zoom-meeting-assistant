import { initializeApp } from 'firebase/app'
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage'

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
})

const storage = getStorage(app)

export async function uploadBookPhoto(file: File, ownerId: string): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Only images allowed')
  if (file.size > 5 * 1024 * 1024) throw new Error('Max 5 MB')
  const path = `books/${ownerId}/${crypto.randomUUID()}-${file.name}`
  const r = ref(storage, path)
  await uploadBytes(r, file, { contentType: file.type })
  return getDownloadURL(r)
}
