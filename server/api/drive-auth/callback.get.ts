import {
  clearDriveCookie,
  exchangeDriveToken,
  readDriveCookie,
  renewDriveSession,
  requireDriveAuth,
} from '../../utils/google-drive-auth'
export default defineEventHandler(async (event) => {
  const config = requireDriveAuth(event)
  const state = await readDriveCookie(event, config, 'state')
  clearDriveCookie(event, config, 'state')
  const query = getQuery(event)
  if (!state || !('state' in state) || state.state !== query.state)
    return sendRedirect(event, '/login?drive=state', 303)
  if (query.error === 'access_denied')
    return sendRedirect(event, '/login?drive=denied', 303)
  if (typeof query.code !== 'string' || query.code.length > 2048)
    return sendRedirect(event, '/login?drive=google', 303)
  try {
    const result = await exchangeDriveToken(config, {
      grant_type: 'authorization_code',
      code: query.code,
      redirect_uri: config.redirectUri,
      code_verifier: state.verifier,
    })
    if (!result.refresh_token)
      return sendRedirect(event, '/login?drive=offline', 303)
    await renewDriveSession(event, config, result.refresh_token)
    return sendRedirect(event, '/login?drive=connected', 303)
  } catch (error) {
    const failure = error as {
      statusCode?: number
      data?: { reason?: string }
    }
    const reasons = new Map([
      [401, 'code'],
      [403, 'scope'],
      [503, 'network'],
    ])
    const reason =
      failure.data?.reason === 'client'
        ? 'client'
        : (reasons.get(failure.statusCode ?? 0) ?? 'exchange')
    return sendRedirect(event, '/login?drive=' + reason, 303)
  }
})
