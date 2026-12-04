import {
  expired,
  maxPublishBytes,
  publicId,
  rateKey,
  storedPublication,
  withinPublishLimit,
} from '../../shared/mock/publishing'
import type { StoredPublication } from '../../shared/mock/publishing'

type H3Event = Parameters<typeof getRequestURL>[0]

interface MockKv {
  get(key: string, type: 'json'): Promise<unknown>
  put(
    key: string,
    value: string,
    options: { expiration: number },
  ): Promise<void>
  delete(key: string): Promise<void>
}
interface RateNamespace {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(url: string): Promise<Response> }
}
interface HostingEnv {
  MOCK_KV?: MockKv
  MOCK_LIMITER?: RateNamespace
  MOCK_IP_KEY?: string
}

export function hosting(event: H3Event) {
  const env = (event.context.cloudflare as { env?: HostingEnv } | undefined)
    ?.env
  if (
    !env?.MOCK_KV ||
    !env.MOCK_LIMITER ||
    typeof env.MOCK_IP_KEY !== 'string' ||
    env.MOCK_IP_KEY.length < 32
  )
    return
  return { kv: env.MOCK_KV, limiter: env.MOCK_LIMITER, key: env.MOCK_IP_KEY }
}
export function requireHosting(event: H3Event) {
  const bindings = hosting(event)
  if (!bindings)
    throw createError({
      statusCode: 404,
      statusMessage: 'Public mock hosting is unavailable',
    })
  return bindings
}
export function privateResponse(event: H3Event) {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
}
export function sameOrigin(event: H3Event) {
  if (
    getHeader(event, 'origin') !== getRequestURL(event).origin ||
    getHeader(event, 'sec-fetch-site') === 'cross-site'
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Use the DevDeck workspace origin',
    })
  }
}
export async function throttle(
  event: H3Event,
  bindings: ReturnType<typeof requireHosting>,
  kind: 'publish' | 'read',
) {
  const ip = getHeader(event, 'cf-connecting-ip') || 'unidentified'
  const hash = await rateKey(
    bindings.key,
    ip,
    Math.floor(Date.now() / 86400000),
  )
  try {
    const stub = bindings.limiter.get(bindings.limiter.idFromName(hash))
    const result = await stub.fetch('https://mock-limiter.invalid/' + kind)
    if (result.status === 429) {
      setResponseHeader(
        event,
        'Retry-After',
        Number(result.headers.get('Retry-After')) || 60,
      )
      throw createError({
        statusCode: 429,
        statusMessage: 'Public mock rate limit exceeded',
      })
    }
    if (!result.ok) throw new Error('Limiter unavailable')
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'statusCode' in error &&
      error.statusCode === 429
    )
      throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Public mock rate limiter unavailable',
    })
  }
}
export async function publication(
  kv: MockKv,
  id: string,
): Promise<StoredPublication> {
  if (!publicId.test(id))
    throw createError({ statusCode: 404, statusMessage: 'Mock not found' })
  let raw: unknown
  try {
    raw = await kv.get('mock:' + id, 'json')
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'Public mock storage unavailable',
    })
  }
  const value = storedPublication.safeParse(raw)
  if (!value.success || expired(value.data.expiresAt))
    throw createError({
      statusCode: 404,
      statusMessage: 'Mock not found or expired',
    })
  return value.data
}
export async function boundedJson(event: H3Event): Promise<unknown> {
  const length = getHeader(event, 'content-length')
  const tooLarge = () =>
    createError({ statusCode: 413, statusMessage: 'Schema exceeds 32 KiB' })
  if (length !== undefined && !withinPublishLimit(Number(length)))
    throw tooLarge()
  if (
    getHeader(event, 'content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    throw createError({
      statusCode: 415,
      statusMessage: 'Expected application/json',
    })
  const reader = getRequestWebStream(event)?.getReader()
  if (!reader)
    throw createError({
      statusCode: 400,
      statusMessage: 'Expected a JSON body',
    })
  const data = new Uint8Array(maxPublishBytes)
  let offset = 0
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      if (!withinPublishLimit(offset + next.value.byteLength)) {
        void reader.cancel()
        throw tooLarge()
      }
      data.set(next.value, offset)
      offset += next.value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(
        data.subarray(0, offset),
      ),
    )
  } catch {
    throw createError({
      statusCode: 400,
      statusMessage: 'Expected a valid JSON body',
    })
  }
}
