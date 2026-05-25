import { describe, it, expect } from 'vitest'
import { transitionSwap } from '../src/lib/swapMachine.js'
import { ApiError } from '../src/lib/response.js'

const R = 'requester-id'
const O = 'owner-id'
const X = 'third-party-id'

function expectForbidden(fn: () => unknown) {
  try {
    fn()
    expect.fail('Expected ApiError.forbidden to be thrown')
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).code).toBe('FORBIDDEN')
  }
}

describe('transitionSwap — valid transitions', () => {
  it('pending + accept by owner → accepted', () => {
    expect(transitionSwap('pending', 'accept', O, R, O)).toBe('accepted')
  })

  it('pending + decline by owner → declined', () => {
    expect(transitionSwap('pending', 'decline', O, R, O)).toBe('declined')
  })

  it('pending + cancel by requester → cancelled', () => {
    expect(transitionSwap('pending', 'cancel', R, R, O)).toBe('cancelled')
  })

  it('accepted + cancel by requester → cancelled', () => {
    expect(transitionSwap('accepted', 'cancel', R, R, O)).toBe('cancelled')
  })

  it('accepted + cancel by owner → cancelled', () => {
    expect(transitionSwap('accepted', 'cancel', O, R, O)).toBe('cancelled')
  })

  it('accepted + confirm by requester → accepted (partial confirm)', () => {
    expect(transitionSwap('accepted', 'confirm', R, R, O)).toBe('accepted')
  })

  it('accepted + confirm by owner → accepted (partial confirm)', () => {
    expect(transitionSwap('accepted', 'confirm', O, R, O)).toBe('accepted')
  })
})

describe('transitionSwap — illegal transitions throw FORBIDDEN', () => {
  it('pending + accept by requester (not owner)', () => {
    expectForbidden(() => transitionSwap('pending', 'accept', R, R, O))
  })

  it('pending + accept by third party', () => {
    expectForbidden(() => transitionSwap('pending', 'accept', X, R, O))
  })

  it('accepted + accept (already accepted)', () => {
    expectForbidden(() => transitionSwap('accepted', 'accept', O, R, O))
  })

  it('declined + accept', () => {
    expectForbidden(() => transitionSwap('declined', 'accept', O, R, O))
  })

  it('completed + accept', () => {
    expectForbidden(() => transitionSwap('completed', 'accept', O, R, O))
  })

  it('pending + decline by requester (not owner)', () => {
    expectForbidden(() => transitionSwap('pending', 'decline', R, R, O))
  })

  it('accepted + decline', () => {
    expectForbidden(() => transitionSwap('accepted', 'decline', O, R, O))
  })

  it('pending + cancel by owner (only requester may cancel pending)', () => {
    expectForbidden(() => transitionSwap('pending', 'cancel', O, R, O))
  })

  it('pending + cancel by third party', () => {
    expectForbidden(() => transitionSwap('pending', 'cancel', X, R, O))
  })

  it('declined + cancel', () => {
    expectForbidden(() => transitionSwap('declined', 'cancel', R, R, O))
  })

  it('cancelled + cancel', () => {
    expectForbidden(() => transitionSwap('cancelled', 'cancel', R, R, O))
  })

  it('completed + cancel', () => {
    expectForbidden(() => transitionSwap('completed', 'cancel', R, R, O))
  })

  it('pending + confirm (not accepted yet)', () => {
    expectForbidden(() => transitionSwap('pending', 'confirm', R, R, O))
  })

  it('declined + confirm', () => {
    expectForbidden(() => transitionSwap('declined', 'confirm', R, R, O))
  })

  it('accepted + confirm by third party', () => {
    expectForbidden(() => transitionSwap('accepted', 'confirm', X, R, O))
  })
})
