import {
  expiry,
  publicationRequest,
  secret,
  tokenHash,
  withinPublishLimit,
} from '../../../shared/mock/publishing'
import {
  boundedJson,
  privateResponse,
  requireHosting,
  sameOrigin,
  throttle,
} from '../../utils/mock-hosting'

export default defineEventHandler(async (event) => {
  privateResponse(event)
  const bindings = requireHosting(event)
  sameOrigin(event)
  const parsed = publicationRequest.safeParse(await boundedJson(event))
  if (!parsed.success)
    throw createError({
      statusCode: 422,
      statusMessage: 'Invalid public mock definition or confirmation',
    })
  await throttle(event, bindings, 'publish')
  const id = secret(16)
  const token = secret(32)
  const expiresAt = expiry(parsed.data.days)
  const value = JSON.stringify({
    definition: parsed.data.definition,
    expiresAt,
    tokenHash: await tokenHash(token),
  })
  if (!withinPublishLimit(new TextEncoder().encode(value).length))
    throw createError({
      statusCode: 413,
      statusMessage: 'Schema exceeds 32 KiB',
    })
  try {
    await bindings.kv.put('mock:' + id, value, {
      expiration: Math.ceil(expiresAt / 1000),
    })
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'Could not publish mock',
    })
  }
  setResponseStatus(event, 201)
  return { id, token, expiresAt }
})
