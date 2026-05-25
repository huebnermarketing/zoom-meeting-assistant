import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { SwapCard } from './SwapCard'
import type { SwapRequest } from '../../types'

const swap: SwapRequest = {
  id: 's1',
  requester_id: 'u1',
  owner_id: 'u2',
  offered_book_id: 'b1',
  wanted_book_id: 'b2',
  status: 'pending',
  requester_confirmed: false,
  owner_confirmed: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
}

describe('SwapCard', () => {
  it('renders the swap status badge', () => {
    render(<SwapCard swap={swap} offeredTitle="Book A" wantedTitle="Book B" />)
    expect(screen.getByTestId('swap-status')).toHaveTextContent('pending')
  })

  it('renders offered book title', () => {
    render(<SwapCard swap={swap} offeredTitle="Book A" wantedTitle="Book B" />)
    expect(screen.getByTestId('offered-title')).toHaveTextContent('Book A')
  })

  it('renders wanted book title', () => {
    render(<SwapCard swap={swap} offeredTitle="Book A" wantedTitle="Book B" />)
    expect(screen.getByTestId('wanted-title')).toHaveTextContent('Book B')
  })
})
