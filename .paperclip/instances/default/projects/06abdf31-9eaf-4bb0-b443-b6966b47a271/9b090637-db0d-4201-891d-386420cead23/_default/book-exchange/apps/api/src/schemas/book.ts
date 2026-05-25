import { z } from 'zod'

export const BookCreate = z.object({
  title: z.string().min(1).max(200),
  author: z.string().min(1).max(120),
  genre: z.string().max(60).optional(),
  condition: z.enum(['new', 'good', 'fair', 'worn']),
  description: z.string().max(2000).optional(),
  photo_url: z.string().url().optional(),
})

export const BookPatch = BookCreate.partial().extend({
  status: z.enum(['available', 'reserved', 'swapped', 'removed']).optional(),
}).strict()

export const NearbyQuery = z.object({
  lat: z.coerce.number().gte(-90).lte(90),
  lng: z.coerce.number().gte(-180).lte(180),
  radius_km: z.coerce.number().positive().max(50).default(5),
  genre: z.string().optional(),
  q: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
})
