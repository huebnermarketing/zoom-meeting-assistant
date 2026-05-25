import type { Message } from '../../types'

interface ChatPanelProps {
  messages: Message[]
}

export function ChatPanel({ messages }: ChatPanelProps) {
  return (
    <ul>
      {messages.map(msg => (
        <li key={msg.id}>{msg.body}</li>
      ))}
    </ul>
  )
}
