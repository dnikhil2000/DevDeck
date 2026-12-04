import { base64url } from '../../../shared/drive-session'
import {
  driveScope,
  requireDriveAuth,
  setDriveCookie,
} from '../../utils/google-drive-auth'

export default defineEventHandler(async (event) => {
  const config = requireDriveAuth(event)
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
    ),
  )
  await setDriveCookie(
    event,
    config,
    'state',
    { state, verifier, expiresAt: Date.now() + 600000 },
    600,
  )
  const query = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: driveScope,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'false',
  })
  return sendRedirect(
    event,
    'https://accounts.google.com/o/oauth2/v2/auth?' + query,
    302,
  )
})
