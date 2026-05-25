import { z } from 'zod'

export const ProfileInit = z.object({
  display_name: z.string().min(1).max(60),
  city: z.string().min(1).max(80),
  lat: z.number().gte(-90).lte(90),
  lng: z.number().gte(-180).lte(180),
})

export const ProfilePatch = z.object({
  display_name: z.string().min(1).max(60).optional(),
  avatar_url: z.string().url().optional(),
  city: z.string().min(1).max(80).optional(),
}).strict()
