import { afterEach, describe, expect, it, vi } from 'vitest'

type Event = {
  url: string
  context: Record<string, unknown>
  headers: Record<string, string>
  cookies: Map<
    string,
    {
      value: string
      options: { httpOnly: boolean; secure: boolean; sameSite: string }
    }
  >
  query: Record<string, string>
}

function eventAt(origin: string): Event {
  return {
    url: origin + '/',
    context: {},
    headers: { origin, 'x-devdeck-drive': '1' },
    cookies: new Map(),
    query: {},
  }
}

async function installHandlers() {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getRequestURL', (event: Event) => new URL(event.url))
  vi.stubGlobal('setResponseHeader', vi.fn())
  vi.stubGlobal('useRuntimeConfig', () => ({
    googleDriveClientSecret: 'test-only',
    googleDriveSessionKey: 'a-test-key-at-least-32-characters-long',
    public: { googleDriveClientId: 'oauth-test.apps.googleusercontent.com' },
  }))
  vi.stubGlobal(
    'setCookie',
    (event: Event, name: string, value: string, options: unknown) =>
      event.cookies.set(name, { value, options: options as never }),
  )
  vi.stubGlobal(
    'getCookie',
    (event: Event, name: string) => event.cookies.get(name)?.value,
  )
  vi.stubGlobal('deleteCookie', (event: Event, name: string) =>
    event.cookies.delete(name),
  )
  vi.stubGlobal('getQuery', (event: Event) => event.query)
  vi.stubGlobal(
    'getHeader',
    (event: Event, name: string) => event.headers[name],
  )
  vi.stubGlobal(
    'sendRedirect',
    (_event: Event, url: string, status: number) => ({ url, status }),
  )
  vi.stubGlobal('createError', (value: unknown) => value)
  const [start, callback, session, logout] = await Promise.all([
    import('../server/api/drive-auth/start.get'),
    import('../server/api/drive-auth/callback.get'),
    import('../server/api/drive-auth/session.post'),
    import('../server/api/drive-auth/session.delete'),
  ])
  const call = (handler: unknown, event: Event) =>
    (handler as (event: Event) => unknown)(event)
  return {
    start: (event: Event) =>
      call(start.default, event) as Promise<{ url: string; status: number }>,
    callback: (event: Event) => call(callback.default, event),
    session: (event: Event) => call(session.default, event),
    logout: (event: Event) => call(logout.default, event),
  }
}
afterEach(() => vi.unstubAllGlobals())

describe('Google Drive authorization routes', () => {
  it('starts consent, exchanges the code, restores the session and signs out', async () => {
    const handlers = await installHandlers()
    const origin = 'https://devdeck-workspace.pages.dev'
    const event = eventAt(origin)
    event.context.cloudflare = {
      env: { GOOGLE_DRIVE_CLIENT_SECRET: 'test-secret-from-pipe\r\n' },
    }
    const oauth = vi.fn(async (_url: string, options: RequestInit) => {
      expect(options.redirect).toBe('manual')
      expect(new Headers(options.headers).get('Content-Type')).toBe(
        'application/x-www-form-urlencoded',
      )
      const params = new URLSearchParams(options.body as string)
      expect(params.get('client_secret')).toBe('test-secret-from-pipe')
      if (params.get('grant_type') === 'authorization_code') {
        expect(params.get('redirect_uri')).toBe(
          origin + '/api/drive-auth/callback',
        )
        expect(params.get('code_verifier')).toHaveLength(43)
        return Response.json({
          access_token: 'one',
          expires_in: 3600,
          refresh_token: 'private-refresh',
          scope: 'https://www.googleapis.com/auth/drive.appfolder',
        })
      }
      expect(params.get('refresh_token')).toBe('private-refresh')
      return Response.json({ access_token: 'renewed', expires_in: 3600 })
    })
    vi.stubGlobal('fetch', oauth)
    const start = await handlers.start(event)
    const consent = new URL(start.url)
    expect(consent.origin).toBe('https://accounts.google.com')
    expect(consent.searchParams.get('access_type')).toBe('offline')
    expect(consent.searchParams.get('code_challenge_method')).toBe('S256')
    event.query = {
      state: consent.searchParams.get('state')!,
      code: 'test-code',
    }
    expect(await handlers.callback(event)).toEqual({
      url: '/login?drive=connected',
      status: 303,
    })
    const cookie = event.cookies.get('devdeck-google-session')
    expect(cookie?.options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    })
    expect(cookie?.value).not.toContain('private-refresh')
    expect(await handlers.session(event)).toMatchObject({
      persistent: true,
      auth: { token: 'renewed' },
    })
    expect(await handlers.logout(event)).toEqual({ disconnected: true })
    expect(await handlers.session(event)).toEqual({ persistent: true })
    expect(oauth).toHaveBeenCalledTimes(2)
  })
  it.each([
    ['invalid_grant', 'code'],
    ['invalid_client', 'client'],
  ])('reports an OAuth %s response as %s', async (error, reason) => {
    const handlers = await installHandlers()
    const event = eventAt('https://devdeck-workspace.pages.dev')
    vi.stubGlobal('fetch', async () =>
      Response.json({ error }, { status: 400 }),
    )
    const start = await handlers.start(event)
    event.query = {
      state: new URL(start.url).searchParams.get('state')!,
      code: 'test-code',
    }
    expect(await handlers.callback(event)).toEqual({
      url: '/login?drive=' + reason,
      status: 303,
    })
    expect(event.cookies.has('devdeck-google-session')).toBe(false)
  })
  it('rejects forged state and cross-origin refresh requests', async () => {
    const handlers = await installHandlers()
    const event = eventAt('http://localhost:3000')
    const oauth = vi.fn()
    vi.stubGlobal('fetch', oauth)
    await handlers.start(event)
    event.query = { state: 'wrong', code: 'forged' }
    expect(await handlers.callback(event)).toEqual({
      url: '/login?drive=state',
      status: 303,
    })
    event.headers.origin = 'https://other.example'
    await expect(handlers.session(event)).rejects.toMatchObject({
      statusCode: 403,
    })
    expect(oauth).not.toHaveBeenCalled()
  })
})
