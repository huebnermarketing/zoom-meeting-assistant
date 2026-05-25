import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { ChatPanel } from './ChatPanel'
import type { Message } from '../../types'

const messages: Message[] = [
  { id: 'm1', swap_id: 's1', sender_id: 'u1', body: 'Hello there', created_at: '2024-01-01T00:00:00Z' },
  { id: 'm2', swap_id: 's1', sender_id: 'u2', body: 'World reply', created_at: '2024-01-01T00:01:00Z' },
]

describe('ChatPanel', () => {
  it('renders all messages in the list', () => {
    render(<ChatPanel messages={messages} />)
    expect(screen.getByText('Hello there')).toBeInTheDocument()
    expect(screen.getByText('World reply')).toBeInTheDocument()
  })

  it('renders empty list with no messages', () => {
    const { container } = render(<ChatPanel messages={[]} />)
    expect(container.querySelectorAll('li')).toHaveLength(0)
  })
})
