import { ApiError } from './response.js'

export type SwapStatus = 'pending' | 'accepted' | 'declined' | 'cancelled' | 'completed'

/**
 * Pure state-machine transition for swap_requests.
 *
 * Returns the next SwapStatus if the transition is valid.
 * For the 'confirm' action, returns 'accepted' (caller must check both
 * confirmed flags and promote to 'completed' when both are true).
 * Throws ApiError.forbidden for any illegal combination.
 */
export function transitionSwap(
  current: SwapStatus,
  action: 'accept' | 'decline' | 'cancel' | 'confirm',
  actorId: string,
  requesterId: string,
  ownerId: string,
): SwapStatus {
  switch (action) {
    case 'accept':
      if (current !== 'pending') throw ApiError.forbidden('Swap is not pending')
      if (actorId !== ownerId) throw ApiError.forbidden('Only the owner can accept a swap')
      return 'accepted'

    case 'decline':
      if (current !== 'pending') throw ApiError.forbidden('Swap is not pending')
      if (actorId !== ownerId) throw ApiError.forbidden('Only the owner can decline a swap')
      return 'declined'

    case 'cancel':
      if (current === 'pending') {
        if (actorId !== requesterId) throw ApiError.forbidden('Only the requester can cancel a pending swap')
        return 'cancelled'
      }
      if (current === 'accepted') {
        if (actorId !== requesterId && actorId !== ownerId) {
          throw ApiError.forbidden('Only a participant can cancel an accepted swap')
        }
        return 'cancelled'
      }
      throw ApiError.forbidden(`Cannot cancel a swap with status '${current}'`)

    case 'confirm':
      if (current !== 'accepted') throw ApiError.forbidden('Swap must be accepted before confirming')
      if (actorId !== requesterId && actorId !== ownerId) {
        throw ApiError.forbidden('Only a participant can confirm a swap')
      }
      // Caller is responsible for setting the appropriate confirmed flag and
      // checking whether both flags are now true → promote to 'completed'.
      return 'accepted'

    default: {
      const _exhaustive: never = action
      throw ApiError.forbidden(`Unknown action: ${String(_exhaustive)}`)
    }
  }
}
