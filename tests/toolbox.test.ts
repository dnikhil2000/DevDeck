import { describe, expect, it } from 'vitest'
import { SignJWT, jwtVerify } from 'jose'
import { runTool } from '../app/modules/toolbox/utils/run'
import {
  initialState,
  type ToolState,
} from '../app/modules/toolbox/utils/types'
import { explainCron } from '../app/modules/toolbox/utils/time'
import type { WorkspaceToolSlug } from '../app/modules/toolbox/catalog'

function run(
  slug: WorkspaceToolSlug,
  input: string,
  updates: Partial<ToolState> = {},
) {
  return runTool({ slug, state: { ...initialState(slug, input), ...updates } })
}

it('encodes HS256 JWTs and rejects invalid claims or missing secrets', async () => {
  const secret = 'test-only HS256 signing secret'
  const encode = (input: string, signingSecret?: string) =>
    runTool({
      slug: 'jwt-decoder',
      state: {
        ...initialState('jwt-decoder', input),
        mode: 'Encode with HS256',
      },
      secret: signingSecret,
    })
  const { text } = await encode(
    '{"sub":"example-user","role":"editor"}',
    secret,
  )
  const verified = await jwtVerify(text, new TextEncoder().encode(secret), {
    algorithms: ['HS256'],
  })
  expect(verified.protectedHeader).toEqual({ alg: 'HS256', typ: 'JWT' })
  expect(verified.payload).toEqual({ sub: 'example-user', role: 'editor' })
  await expect(encode('{}')).rejects.toThrow('signing secret')
  await expect(encode('{', secret)).rejects.toThrow('valid JSON')
  await expect(encode('[]', secret)).rejects.toThrow('JSON object')
})

describe('JSON formatter', () => {
  it('sorts even numeric keys lexically, including nested keys', async () => {
    const result = await run(
      'json-formatter',
      '{"z":{"b":1,"a":2},"2":2,"10":10}',
      { mode: 'Sort keys' },
    )
    expect(result.text).toBe(
      '{\n  "10": 10,\n  "2": 2,\n  "z": {\n    "a": 2,\n    "b": 1\n  }\n}',
    )
  })
  it('reports invalid JSON with position information', async () => {
    await expect(run('json-formatter', '{\n"field": }')).rejects.toThrow(
      /line 2.*column/i,
    )
  })
  it('formats large JSON and constructs tree bounds for collapse', async () => {
    const big = JSON.stringify({
      data: 'x'.repeat(1_100_000),
      array: [1, { item: 2 }],
    })
    const { text, tree } = await run('json-formatter', big, { mode: 'Tree' })
    expect(JSON.parse(text)).toEqual(JSON.parse(big))
    expect(tree?.[0]?.end).toBe(tree?.length)
    expect(tree?.find((row) => row.key === 'array')?.end).toBe(tree?.length)
  })
  it('converts YAML and escapes spreadsheet formulas in CSV', async () => {
    expect(
      (await run('json-formatter', '{"answer":42}', { mode: 'YAML' })).text,
    ).toBe('answer: 42\n')
    expect(
      (await run('json-formatter', '[{"answer":"=1+1"}]', { mode: 'CSV' }))
        .text,
    ).toContain("'=1+1")
  })
})

it('round-trips Unicode in URL-safe Base64 and can decode binary bytes', async () => {
  const input = 'DevDeck 🦊'
  const encoded = (await run('base64', input, { urlSafe: true })).text
  expect(encoded).toMatch(/^[\w-]+$/)
  expect(
    (await run('base64', encoded, { mode: 'Decode text', urlSafe: true })).text,
  ).toBe(input)
  expect([
    ...(await run('base64', '/wA=', { mode: 'Decode to file' })).decoded!,
  ]).toEqual([255, 0])
})

it('checks HS256 signatures independently of token expiry', async () => {
  const secret = 'browser-local test secret'
  const token = await new SignJWT({ exp: 500, iat: 100 })
    .setProtectedHeader({ alg: 'HS256' })
    .sign(new TextEncoder().encode(secret))
  const state = {
    ...initialState('jwt-decoder', token),
    mode: 'Verify with HS256',
  }
  expect(await runTool({ slug: 'jwt-decoder', state, secret })).toMatchObject({
    expired: true,
    text: expect.stringContaining('Valid HS256 signature'),
  })
  expect(
    (await runTool({ slug: 'jwt-decoder', state, secret: 'wrong' })).text,
  ).toContain('Invalid HS256 signature')
})

it('highlights match ranges and replaces capturing groups', async () => {
  const result = await run('regex-tester', 'x12 y34', {
    pattern: '([a-z])(\\d+)',
    mode: 'Replace',
    replacement: '$2:$1',
  })
  expect(result.text).toBe('12:x 34:y')
  expect(result.matches?.[1]).toEqual({
    start: 4,
    end: 7,
    value: 'y34',
    groups: ['y', '34'],
  })
  expect(result.explanation).toContain('digit')
  await expect(run('regex-tester', 'x', { pattern: '[' })).rejects.toThrow()
})

it('explains five- and six-field schedules and previews 10 runs', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  expect(
    explainCron('*/15 * * * *', 'UTC', now).split('\n').slice(3),
  ).toHaveLength(10)
  expect(explainCron('*/30 * * * * *', 'UTC', now)).toContain('30 seconds')
  expect(() => explainCron('* *', 'UTC', now)).toThrow('five or six')
})

it('converts timestamps and emits RFC 2822', async () => {
  const { text } = await run('timestamp-converter', '1700000000000', {
    zones: 'UTC',
  })
  expect(text).toContain('2023-11-14T22:13:20.000Z')
  expect(text).toContain('Tue, 14 Nov 2023 22:13:20 +0000')
})

it('encodes URLs, creates random UUIDs, hashes, and compares text', async () => {
  expect((await run('url-encoder', 'a b&')).text).toBe('a%20b%26')
  expect((await run('url-encoder', 'a%20b%26', { mode: 'Decode' })).text).toBe(
    'a b&',
  )
  const ids = (await run('uuid-generator', '2')).text.split('\n')
  expect(new Set(ids).size).toBe(2)
  expect(ids[0]).toMatch(/^[a-f0-9-]{14}4[a-f0-9-]{21}$/)
  expect((await run('hash-generator', 'abc')).text).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
  expect(
    (await run('text-diff', 'old\n', { secondary: 'new\n' })).text,
  ).toContain('-old\n+new')
})
