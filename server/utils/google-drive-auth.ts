import { z } from 'zod'
import { openDriveSession, sealDriveSession } from '../../shared/drive-session'

type Event = Parameters<typeof getRequestURL>[0]
export const driveScope = 'https://www.googleapis.com/auth/drive.appdata'
const driveAppFolderScope = 'https://www.googleapis.com/auth/drive.appfolder'
const allowedOrigins = new Set([
  'http://localhost:3000',
  'https://devdeck-workspace.pages.dev',
])
const stateSchema = z.object({
  state: z.string().length(43),
  verifier: z.string().length(43),
  expiresAt: z.number(),
})
const refreshSchema = z.object({
  token: z.string().min(1).max(1024),
  expiresAt: z.number(),
})
const cookieNames = {
  state: 'devdeck-google-state',
  refresh: 'devdeck-google-session',
} as const
type Purpose = keyof typeof cookieNames
type Env = {
  GOOGLE_DRIVE_CLIENT_SECRET?: string
  GOOGLE_DRIVE_SESSION_KEY?: string
  NUXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID?: string
}
export function driveAuthConfig(event: Event) {
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  setResponseHeader(event, 'Referrer-Policy', 'no-referrer')
  const origin = getRequestURL(event).origin
  const config = useRuntimeConfig(event)
  const env = (event.context.cloudflare as { env?: Env } | undefined)?.env
  const clientId =
    env?.NUXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID || config.public.googleDriveClientId
  const secret = (
    env?.GOOGLE_DRIVE_CLIENT_SECRET || config.googleDriveClientSecret
  ).trim()
  const key = env?.GOOGLE_DRIVE_SESSION_KEY || config.googleDriveSessionKey
  if (!allowedOrigins.has(origin) || !clientId || !secret || key.length < 32)
    return
  return {
    origin,
    clientId,
    secret,
    key,
    redirectUri: origin + '/api/drive-auth/callback',
  }
}
type Config = NonNullable<ReturnType<typeof driveAuthConfig>>
export async function renewDriveSession(
  event: Event,
  config: Config,
  token: string,
) {
  const maxAge = 60 * 60 * 24 * 30
  await setDriveCookie(
    event,
    config,
    'refresh',
    { token, expiresAt: Date.now() + maxAge * 1000 },
    maxAge,
  )
}
export function requireDriveAuth(event: Event) {
  const config = driveAuthConfig(event)
  if (!config)
    throw createError({
      statusCode: 503,
      statusMessage: 'Persistent Google sign-in is unavailable',
    })
  return config
}
export function sameOriginDriveRequest(event: Event, config: Config) {
  if (
    getHeader(event, 'origin') !== config.origin ||
    getHeader(event, 'x-devdeck-drive') !== '1'
  )
    throw createError({
      statusCode: 403,
      statusMessage: 'Invalid Google Drive session request',
    })
}
function cookieOptions(config: Config) {
  return {
    httpOnly: true,
    secure: config.origin.startsWith('https:'),
    sameSite: 'lax' as const,
    path: '/api/drive-auth',
  }
}
export function clearDriveCookie(
  event: Event,
  config: Config,
  purpose: Purpose,
) {
  deleteCookie(event, cookieNames[purpose], cookieOptions(config))
}
export async function setDriveCookie(
  event: Event,
  config: Config,
  purpose: Purpose,
  value: unknown,
  maxAge: number,
) {
  setCookie(
    event,
    cookieNames[purpose],
    await sealDriveSession(value, config.key, config.origin + ':' + purpose),
    { ...cookieOptions(config), maxAge },
  )
}
export async function readDriveCookie(
  event: Event,
  config: Config,
  purpose: Purpose,
) {
  const value = await openDriveSession(
    getCookie(event, cookieNames[purpose]),
    config.key,
    config.origin + ':' + purpose,
  )
  const result = (purpose === 'state' ? stateSchema : refreshSchema).safeParse(
    value,
  )
  return result.success && result.data.expiresAt > Date.now()
    ? result.data
    : undefined
}
const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).max(1024).optional(),
  scope: z.string().optional(),
})
export async function exchangeDriveToken(
  config: Config,
  params: Record<string, string>,
) {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.secret,
    ...params,
  }).toString()
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  }).catch(() => {
    throw createError({
      statusCode: 503,
      statusMessage: 'Google token endpoint could not be reached',
    })
  })
  if (response.status >= 300 && response.status < 400)
    throw createError({
      statusCode: 502,
      statusMessage: 'Google token endpoint returned an unexpected redirect',
    })
  const result: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const failure = z.object({ error: z.string() }).safeParse(result)
    const reason = failure.data?.error
    if (reason === 'invalid_grant')
      throw createError({
        statusCode: 401,
        statusMessage: 'Reconnect Google Drive',
      })
    if (reason === 'invalid_client' || reason === 'unauthorized_client')
      throw createError({
        statusCode: 502,
        statusMessage: 'Google rejected the DevDeck OAuth client',
        data: { reason: 'client' },
      })
    throw createError({
      statusCode: 502,
      statusMessage: 'Google could not renew the Drive connection',
    })
  }
  const token = tokenSchema.safeParse(result)
  if (!token.success)
    throw createError({
      statusCode: 502,
      statusMessage: 'Google returned an invalid Drive token response',
    })
  if (
    token.data.scope &&
    !token.data.scope
      .split(/\s+/)
      .some((scope) => scope === driveScope || scope === driveAppFolderScope)
  )
    throw createError({
      statusCode: 403,
      statusMessage: 'Google Drive app-data permission is required',
    })
  return token.data
}
