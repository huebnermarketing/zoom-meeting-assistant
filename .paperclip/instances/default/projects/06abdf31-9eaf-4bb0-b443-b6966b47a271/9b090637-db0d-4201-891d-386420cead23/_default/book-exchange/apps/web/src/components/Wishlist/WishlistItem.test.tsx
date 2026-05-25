import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { WishlistItem } from './WishlistItem'
import type { WishlistEntry } from '../../types'

const item: WishlistEntry = {
  id: 'w1',
  user_id: 'u1',
  title: 'The Great Gatsby',
  author: 'F. Scott Fitzgerald',
  created_at: '2024-01-01T00:00:00Z',
}

describe('WishlistItem', () => {
  it('renders title and author', () => {
    render(<WishlistItem item={item} onRemove={() => {}} />)
    expect(screen.getByTestId('wishlist-title')).toHaveTextContent('The Great Gatsby')
    expect(screen.getByTestId('wishlist-author')).toHaveTextContent('F. Scott Fitzgerald')
  })

  it('renders a Remove button', () => {
    render(<WishlistItem item={item} onRemove={() => {}} />)
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })

  it('calls onRemove with item id when Remove is clicked', () => {
    const onRemove = vi.fn()
    render(<WishlistItem item={item} onRemove={onRemove} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(onRemove).toHaveBeenCalledWith('w1')
  })
})
