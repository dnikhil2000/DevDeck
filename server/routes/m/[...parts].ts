import { generate } from '../../../shared/mock/generate'
import { publicReply } from '../../../shared/mock/public-response'
import {
  privateResponse,
  publication,
  requireHosting,
  throttle,
} from '../../utils/mock-hosting'

export default defineEventHandler(async (event) => {
  privateResponse(event)
  setResponseHeaders(event, {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods':
      'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-Total-Count, Link, Retry-After',
    'Access-Control-Max-Age': '600',
  })
  const bindings = requireHosting(event)
  const method = getMethod(event)
  const parts = (getRouterParam(event, 'parts') || '')
    .replace(/\/$/, '')
    .split('/')
  const [id, resource, record] = parts
  if (
    !id ||
    !resource ||
    parts.length > 3 ||
    !/^[0-9a-f]{32}$/.test(id) ||
    !/^[a-z][a-z0-9-]{0,39}$/.test(resource) ||
    (record !== undefined && !/^[1-9][0-9]{0,14}$/.test(record))
  ) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Mock endpoint not found',
    })
  }
  if (method === 'OPTIONS') {
    setResponseStatus(event, 204)
    return null
  }
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    setResponseHeader(
      event,
      'Allow',
      'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    )
    throw createError({ statusCode: 405, statusMessage: 'Method not allowed' })
  }
  const url = getRequestURL(event)
  if (url.search.length > 4096 || [...url.searchParams].length > 40)
    throw createError({
      statusCode: 414,
      statusMessage: 'Mock query exceeds limits',
    })
  await throttle(event, bindings, 'read')
  const stored = await publication(bindings.kv, id)
  if (!stored.definition.resources.some((item) => item.name === resource))
    throw createError({ statusCode: 404, statusMessage: 'Resource not found' })
  let dataset
  try {
    dataset = await generate(stored.definition)
  } catch {
    throw createError({
      statusCode: 422,
      statusMessage: 'Mock schema cannot generate data',
    })
  }
  const response = publicReply(
    stored.definition,
    dataset,
    resource,
    record === undefined ? undefined : Number(record),
    method,
    url,
  )
  setResponseStatus(event, response.status)
  if (response.headers) setResponseHeaders(event, response.headers)
  if (response.status === 405)
    setResponseHeader(
      event,
      'Allow',
      'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS',
    )
  return method === 'HEAD' || response.status === 204 ? null : response.body
})
