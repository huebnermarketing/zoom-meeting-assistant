import { describe, it, expect, beforeEach } from 'vitest'
import { useWishlistStore } from '../wishlistStore'
import type { WishlistEntry } from '../../types'

const makeEntry = (id: string): WishlistEntry => ({
  id,
  user_id: 'user1',
  title: `Book ${id}`,
  author: 'Author',
  created_at: '2024-01-01T00:00:00Z',
})

beforeEach(() => {
  useWishlistStore.setState({ items: [] })
})

describe('wishlistStore', () => {
  it('setItems replaces the list', () => {
    useWishlistStore.getState().setItems([makeEntry('a'), makeEntry('b')])
    expect(useWishlistStore.getState().items).toHaveLength(2)
  })

  it('addItem appends to the list', () => {
    useWishlistStore.getState().addItem(makeEntry('x'))
    expect(useWishlistStore.getState().items).toHaveLength(1)
    expect(useWishlistStore.getState().items[0].id).toBe('x')
  })

  it('removeItem removes only the matching id', () => {
    useWishlistStore.getState().setItems([makeEntry('a'), makeEntry('b'), makeEntry('c')])
    useWishlistStore.getState().removeItem('b')
    const ids = useWishlistStore.getState().items.map(i => i.id)
    expect(ids).toEqual(['a', 'c'])
  })

  it('removeItem leaves list unchanged for unknown id', () => {
    useWishlistStore.getState().setItems([makeEntry('a')])
    useWishlistStore.getState().removeItem('z')
    expect(useWishlistStore.getState().items).toHaveLength(1)
  })
})
