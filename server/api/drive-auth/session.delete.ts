import {
  clearDriveCookie,
  driveAuthConfig,
  sameOriginDriveRequest,
} from '../../utils/google-drive-auth'
export default defineEventHandler((event) => {
  const config = driveAuthConfig(event)
  if (config) {
    sameOriginDriveRequest(event, config)
    clearDriveCookie(event, config, 'refresh')
    clearDriveCookie(event, config, 'state')
  }
  return { disconnected: true }
})
