import type { SwapRequest } from '../../types'

interface SwapCardProps {
  swap: SwapRequest
  offeredTitle: string
  wantedTitle: string
}

export function SwapCard({ swap, offeredTitle, wantedTitle }: SwapCardProps) {
  return (
    <div>
      <span data-testid="swap-status">{swap.status}</span>
      <span data-testid="offered-title">{offeredTitle}</span>
      <span data-testid="wanted-title">{wantedTitle}</span>
    </div>
  )
}
