import type { WishlistEntry } from '../../types'

interface WishlistItemProps {
  item: WishlistEntry
  onRemove: (id: string) => void
}

export function WishlistItem({ item, onRemove }: WishlistItemProps) {
  return (
    <div>
      <span data-testid="wishlist-title">{item.title}</span>
      <span data-testid="wishlist-author">{item.author}</span>
      <button onClick={() => onRemove(item.id)}>Remove</button>
    </div>
  )
}
