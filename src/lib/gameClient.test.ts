import { describe, expect, it, vi } from 'vitest'
import { CONNECTION_ERROR, settle, type ClientResult } from './gameClient'

describe('settle', () => {
  it('passes a result through unchanged', async () => {
    expect(await settle(async () => ({ ok: true }))).toEqual({ ok: true })
    expect(await settle(async () => ({ ok: false, error: 'Nope' }))).toEqual({ ok: false, error: 'Nope' })
  })

  it('turns a rejection into an error result and accepts a second attempt', async () => {
    const call = vi
      .fn<() => Promise<ClientResult>>()
      .mockRejectedValueOnce(new Error('socket closed'))
      .mockResolvedValueOnce({ ok: true })
    expect(await settle(call)).toEqual({ ok: false, error: CONNECTION_ERROR })
    expect(await settle(call)).toEqual({ ok: true })
    expect(call).toHaveBeenCalledTimes(2)
  })
})
