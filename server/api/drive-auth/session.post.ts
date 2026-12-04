import {
  clearDriveCookie,
  driveAuthConfig,
  exchangeDriveToken,
  readDriveCookie,
  renewDriveSession,
  sameOriginDriveRequest,
} from '../../utils/google-drive-auth'
export default defineEventHandler(async (event) => {
  const config = driveAuthConfig(event)
  if (!config) return { persistent: false }
  sameOriginDriveRequest(event, config)
  const saved = await readDriveCookie(event, config, 'refresh')
  if (!saved || !('token' in saved)) return { persistent: true }
  try {
    const result = await exchangeDriveToken(config, {
      grant_type: 'refresh_token',
      refresh_token: saved.token,
    })
    await renewDriveSession(event, config, result.refresh_token ?? saved.token)
    return {
      persistent: true,
      auth: {
        token: result.access_token,
        expiresAt: Date.now() + result.expires_in * 1000,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode !== 401) throw error
    clearDriveCookie(event, config, 'refresh')
    return { persistent: true, expired: true }
  }
})
