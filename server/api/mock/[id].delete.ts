import { matchesToken } from '../../../shared/mock/publishing'
import {
  privateResponse,
  publication,
  requireHosting,
  sameOrigin,
} from '../../utils/mock-hosting'

export default defineEventHandler(async (event) => {
  privateResponse(event)
  const { kv } = requireHosting(event)
  sameOrigin(event)
  const id = getRouterParam(event, 'id') || ''
  const stored = await publication(kv, id)
  const token =
    getHeader(event, 'authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ||
    ''
  if (!(await matchesToken(token, stored.tokenHash)))
    throw createError({
      statusCode: 403,
      statusMessage: 'Invalid management token',
    })
  try {
    await kv.delete('mock:' + id)
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'Could not unpublish mock',
    })
  }
  setResponseStatus(event, 204)
  return null
})
