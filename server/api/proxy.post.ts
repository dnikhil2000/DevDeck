import { lookup } from 'node:dns/promises'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { isIP } from 'node:net'
import { proxySchema } from '../../shared/playground'
import {
  outboundHeaders,
  outboundUrl,
  publicAddress,
} from '../utils/proxy-target'

const requestLimit = 2 * 1024 * 1024
const responseLimit = 1024 * 1024
let windowStart = 0
let count = 0
let active = 0

export default defineEventHandler(async (event) => {
  const enabled: unknown = useRuntimeConfig(event).proxyEnabled
  if (enabled !== true && enabled !== 'true')
    throw createError({ statusCode: 404, statusMessage: 'Proxy is disabled' })
  if (!globalThis.navigator?.userAgent?.startsWith('Node.js/')) {
    throw createError({
      statusCode: 501,
      statusMessage: 'Pinned proxy transport requires Node',
    })
  }
  const ownUrl = getRequestURL(event)
  if (
    getHeader(event, 'origin') !== ownUrl.origin ||
    getHeader(event, 'sec-fetch-site') === 'cross-site'
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Use the DevDeck workspace origin',
    })
  }
  if (
    !getHeader(event, 'content-type')
      ?.toLowerCase()
      .startsWith('application/json')
  ) {
    throw createError({
      statusCode: 415,
      statusMessage: 'Expected a JSON request envelope',
    })
  }
  const length = Number(getHeader(event, 'content-length'))
  if (!Number.isSafeInteger(length) || length <= 0 || length > requestLimit) {
    throw createError({
      statusCode: 413,
      statusMessage: 'A bounded request body is required',
    })
  }

  const now = Date.now()
  if (now - windowStart >= 60_000) {
    windowStart = now
    count = 0
  }
  if (count >= 20 || active >= 4) {
    setResponseHeader(event, 'Retry-After', 60)
    throw createError({
      statusCode: 429,
      statusMessage: 'Proxy rate limit exceeded',
    })
  }
  count++
  active++
  const deadline = AbortSignal.timeout(8000)

  try {
    let parsed
    const endUpload = () => event.node.req.destroy()
    deadline.addEventListener('abort', endUpload, { once: true })
    try {
      let received = 0
      const chunks: Buffer[] = []
      for await (const data of event.node.req) {
        deadline.throwIfAborted()
        const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data)
        received += chunk.length
        if (received > requestLimit) throw new Error('Request too large')
        chunks.push(chunk)
      }
      parsed = proxySchema.parse(
        JSON.parse(Buffer.concat(chunks).toString('utf8')),
      )
    } catch {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid proxy request envelope',
      })
    } finally {
      deadline.removeEventListener('abort', endUpload)
    }

    let target
    try {
      target = outboundUrl(parsed.url, ownUrl.hostname)
    } catch {
      throw createError({
        statusCode: 403,
        statusMessage: 'Target is not allowed',
      })
    }

    const literalFamily = isIP(target.hostname)
    const answers = literalFamily
      ? [{ address: target.hostname, family: literalFamily }]
      : await Promise.race([
          lookup(target.hostname, { all: true, verbatim: true }),
          new Promise<never>((_, reject) =>
            deadline.addEventListener('abort', () => reject(deadline.reason), {
              once: true,
            }),
          ),
        ])
    if (
      !answers.length ||
      answers.some((answer) => !publicAddress(answer.address))
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Target is not allowed',
      })
    }
    const pinned = answers[0]!
    const forward = target.url.protocol === 'https:' ? https : http
    const headers = outboundHeaders(parsed.headers)
    const body = ['GET', 'HEAD'].includes(parsed.method)
      ? undefined
      : parsed.body
    if (body !== undefined)
      headers['content-length'] = String(Buffer.byteLength(body))
    const result = await new Promise<{
      status: number
      statusText: string
      headers: [string, string][]
      text: string
      bytes: number
    }>((resolve, reject) => {
      const req = forward(
        target.url,
        {
          method: parsed.method,
          headers,
          agent: false,
          signal: deadline,
          family: pinned.family,
          // Pin the validated address while preserving the original Host and TLS hostname.
          lookup(_hostname, _options, callback) {
            callback(null, pinned.address, pinned.family)
          },
        },
        (response) => {
          const chunks: Buffer[] = []
          let bytes = 0
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length
            if (bytes > responseLimit) {
              response.destroy(new Error('Response too large'))
              return
            }
            chunks.push(chunk)
          })
          response.on('error', reject)
          response.on('aborted', () =>
            reject(new Error('Upstream response was interrupted')),
          )
          response.on('end', () => {
            const output: [string, string][] = []
            for (const [key, value] of Object.entries(response.headers)) {
              if (
                ['set-cookie', 'set-cookie2'].includes(key) ||
                value === undefined
              )
                continue
              output.push([
                key,
                Array.isArray(value) ? value.join(', ') : value,
              ])
            }
            resolve({
              status: response.statusCode ?? 502,
              statusText: response.statusMessage ?? '',
              headers: output,
              text: Buffer.concat(chunks).toString('utf8'),
              bytes,
            })
          })
        },
      )
      req.on('error', reject)
      req.end(body)
    })
    setResponseHeader(event, 'Cache-Control', 'no-store')
    return result
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error) throw error
    throw createError({
      statusCode: deadline.aborted ? 504 : 502,
      statusMessage: deadline.aborted
        ? 'Upstream timeout'
        : 'Could not read upstream response',
    })
  } finally {
    active--
  }
})
