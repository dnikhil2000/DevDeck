import { describe, expect, it } from 'vitest'
import {
  expiry,
  expired,
  matchesToken,
  maxPublishBytes,
  publicationRequest,
  rateKey,
  secret,
  tokenHash,
  withinPublishLimit,
} from '../shared/mock/publishing'
import { publicReply } from '../shared/mock/public-response'
import { field, project, resource } from '../shared/mock/schema'
import { generate } from '../shared/mock/generate'

describe('public mock hosting', () => {
  it('defaults to seven days, expires at the boundary and allows at most 30 days', () => {
    const now = Date.UTC(2026, 10, 23)
    expect(
      publicationRequest.parse({ definition: project('demo'), confirmed: true })
        .days,
    ).toBe(7)
    expect(expiry(7, now)).toBe(Date.UTC(2026, 10, 30))
    expect(expired(expiry(7, now), Date.UTC(2026, 10, 30))).toBe(true)
    expect(expired(expiry(7, now), Date.UTC(2026, 10, 30) - 1)).toBe(false)
    expect(() => expiry(31, now)).toThrow()
  })
  it('limits bytes and record counts, and rejects unconfirmed uploads or extra user data', () => {
    expect(withinPublishLimit(maxPublishBytes)).toBe(true)
    expect(withinPublishLimit(maxPublishBytes + 1)).toBe(false)
    expect(withinPublishLimit(-1)).toBe(false)
    const definition = project('demo')
    expect(
      publicationRequest.safeParse({ definition, confirmed: false }).success,
    ).toBe(false)
    expect(
      publicationRequest.safeParse({ definition, confirmed: true, rows: {} })
        .success,
    ).toBe(false)
    definition.resources[0]!.count = 501
    expect(
      publicationRequest.safeParse({ definition, confirmed: true }).success,
    ).toBe(false)
  })
  it('hashes management tokens and rotates rate identifiers', async () => {
    const token = secret(32)
    const hash = await tokenHash(token)
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    expect(hash).not.toBe(token)
    expect(await matchesToken(token, hash)).toBe(true)
    expect(await matchesToken(secret(32), hash)).toBe(false)
    const key = secret(32)
    expect(await rateKey(key, '192.0.2.1', 1)).not.toBe(
      await rateKey(key, '192.0.2.1', 2),
    )
  })
  it('filters, sorts, paginates and searches generated data in the public handler', async () => {
    const definition = project('demo')
    definition.resources.push(resource('posts'))
    definition.resources[1]!.fields.push({
      ...field('userId', 'reference'),
      target: 'users',
    })
    const data = await generate(definition)
    const name = data.users![0]!.name as string
    const url = new URL(
      'https://example.com/m/demo/users?_page=1&_limit=1&_sort=id&_order=desc&id_gte=1',
    )
    url.searchParams.set('q', name)
    const reply = publicReply(definition, data, 'users', undefined, 'GET', url)
    expect(reply).toMatchObject({
      status: 200,
      body: [{ name }],
      headers: {
        'X-Total-Count': expect.any(String),
        Link: expect.stringContaining('rel="first"'),
      },
    })
    const before = structuredClone(data)
    expect(
      publicReply(definition, data, 'users', undefined, 'POST', url),
    ).toMatchObject({ status: 201, body: { id: 11, simulated: true } })
    expect(
      publicReply(definition, data, 'users', 1, 'PATCH', url),
    ).toMatchObject({ status: 200, body: { id: 1, simulated: true } })
    expect(
      publicReply(definition, data, 'users', 1, 'DELETE', url).status,
    ).toBe(204)
    expect(data).toEqual(before)
  })
})
