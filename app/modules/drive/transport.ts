const api = 'https://www.googleapis.com'
const scope = 'https://www.googleapis.com/auth/drive.appdata'
export const journalPrefix = 'devdeck-v1-journal-'
export const imagePrefix = 'devdeck-v1-image-'
interface TokenResponse {
  access_token?: string
  expires_in?: number
  error?: string
}
interface Identity {
  initTokenClient(options: {
    client_id: string
    scope: string
    include_granted_scopes: boolean
    callback: (response: TokenResponse) => void
    error_callback: () => void
  }): { requestAccessToken(options: { prompt: string }): void }
  hasGrantedAllScopes(response: TokenResponse, scope: string): boolean
}
let gis: Promise<Identity> | undefined
export function googleIdentity() {
  if (gis) return gis
  gis = new Promise<Identity>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => {
      const oauth = (
        window as Window & { google?: { accounts: { oauth2: Identity } } }
      ).google?.accounts.oauth2
      if (oauth) resolve(oauth)
      else reject(new Error('Google authorization is unavailable.'))
    }
    script.onerror = () =>
      reject(new Error('Could not load Google authorization.'))
    document.head.append(script)
  }).catch((error) => {
    gis = undefined
    throw error
  })
  return gis
}
export function authorize(identity: Identity, clientId: string) {
  return new Promise<{ token: string; expiresAt: number }>(
    (resolve, reject) => {
      identity
        .initTokenClient({
          client_id: clientId,
          scope,
          include_granted_scopes: false,
          callback(response) {
            if (
              !response.access_token ||
              !identity.hasGrantedAllScopes(response, scope)
            ) {
              reject(new Error('Google Drive access was not granted.'))
              return
            }
            resolve({
              token: response.access_token,
              expiresAt:
                Date.now() + Number(response.expires_in || 3600) * 1000,
            })
          },
          error_callback: () =>
            reject(new Error('Google sign-in was closed or blocked.')),
        })
        .requestAccessToken({ prompt: 'select_account' })
    },
  )
}
export interface DriveFile {
  id: string
  name: string
  size?: string
}
export class DriveError extends Error {
  constructor(
    public status: number,
    operation: string,
    reasons: string[],
  ) {
    const has = (...codes: string[]) =>
      codes.some((code) => reasons.includes(code))
    let message =
      'Google Drive could not ' +
      operation +
      '. Your local data is still available.'
    if (status === 401) message = 'Reconnect Google Drive to continue syncing.'
    else if (has('SERVICE_DISABLED', 'accessNotConfigured'))
      message =
        'Enable the Google Drive API in the Google Cloud project that owns the DevDeck OAuth Client ID, then reconnect.'
    else if (status === 507 || has('storageQuotaExceeded'))
      message =
        'Your Google account storage is full. Free up space before syncing again.'
    else if (
      status === 429 ||
      has('rateLimitExceeded', 'userRateLimitExceeded', 'RATE_LIMIT_EXCEEDED')
    )
      message =
        'Google Drive is rate limiting requests. Wait a minute before retrying.'
    else if (has('dailyLimitExceeded', 'quotaExceeded', 'QUOTA_EXCEEDED'))
      message =
        'The Google Drive API project quota was exceeded. Check the project quota in Google Cloud Console.'
    else if (has('domainPolicy'))
      message =
        'Your Google Workspace administrator has blocked DevDeck from accessing Drive.'
    else if (
      has(
        'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
        'insufficientPermissions',
        'insufficientFilePermissions',
      )
    )
      message =
        'Google Drive denied permission to ' +
        operation +
        '. Reconnect and grant DevDeck access to its Drive app data.'
    const reason = reasons.find((code) =>
      /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(code),
    )
    super(message + ' (HTTP ' + status + (reason ? ', ' + reason : '') + ')')
  }
}
export function driveClient(token: string, signal: AbortSignal) {
  async function call(path: string, options: RequestInit = {}) {
    const response = await fetch(api + path, {
      ...options,
      signal,
      credentials: 'omit',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + token, ...options.headers },
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: {
          errors?: { reason?: unknown }[]
          details?: { reason?: unknown }[]
        }
      } | null
      const reasons = [body?.error?.details, body?.error?.errors]
        .flatMap((entries) =>
          Array.isArray(entries) ? entries.map((entry) => entry?.reason) : [],
        )
        .filter((reason): reason is string => typeof reason === 'string')
      const operation = path.startsWith('/drive/v3/about')
        ? 'identify your account'
        : path.startsWith('/upload/')
          ? 'upload sync files'
          : path.startsWith('/drive/v3/files/')
            ? 'download a sync file'
            : 'list sync files'
      throw new DriveError(response.status, operation, reasons)
    }
    return response
  }
  return {
    async account() {
      const data = (await (
        await call('/drive/v3/about?fields=user(permissionId,emailAddress)')
      ).json()) as { user?: { permissionId?: string; emailAddress?: string } }
      if (!data.user?.permissionId)
        throw new Error('Could not identify this Google Drive.')
      return {
        id: data.user.permissionId,
        email: data.user.emailAddress || 'Google Drive',
      }
    },
    async list() {
      const files: DriveFile[] = []
      let pageToken = ''
      do {
        const params = new URLSearchParams({
          spaces: 'appDataFolder',
          q: "trashed = false and (name contains 'devdeck-v1-journal-' or name contains 'devdeck-v1-image-')",
          fields: 'nextPageToken,files(id,name,size)',
          pageSize: '1000',
        })
        if (pageToken) params.set('pageToken', pageToken)
        const data = (await (
          await call('/drive/v3/files?' + params)
        ).json()) as { files?: DriveFile[]; nextPageToken?: string }
        files.push(...(data.files || []))
        pageToken = data.nextPageToken || ''
      } while (pageToken)
      return files
    },
    async download(file: DriveFile, max: number) {
      if (Number(file.size) > max)
        throw new Error('A Drive sync file exceeds the supported size.')
      const blob = await (
        await call(
          '/drive/v3/files/' + encodeURIComponent(file.id) + '?alt=media',
        )
      ).blob()
      if (blob.size > max)
        throw new Error('A Drive sync file exceeds the supported size.')
      return blob
    },
    async upload(name: string, blob: Blob) {
      const metadata = JSON.stringify({ name, parents: ['appDataFolder'] })
      if (blob.size > 5_000_000) {
        const response = await call(
          '/upload/drive/v3/files?uploadType=resumable&fields=id,name,size',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Upload-Content-Type': blob.type,
              'X-Upload-Content-Length': String(blob.size),
            },
            body: metadata,
          },
        )
        const location = response.headers.get('Location')
        if (!location)
          throw new Error('Google Drive did not return an upload session.')
        const url = new URL(location)
        if (
          url.origin !== api ||
          !url.pathname.startsWith('/upload/drive/v3/files')
        )
          throw new Error('Google Drive returned an invalid upload session.')
        return (await (
          await call(url.pathname + url.search, {
            method: 'PUT',
            headers: { 'Content-Type': blob.type },
            body: blob,
          })
        ).json()) as DriveFile
      }
      const boundary = 'devdeck-' + crypto.randomUUID()
      const body = new Blob([
        '--' +
          boundary +
          '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        metadata,
        '\r\n--' +
          boundary +
          '\r\nContent-Type: ' +
          (blob.type || 'application/octet-stream') +
          '\r\n\r\n',
        blob,
        '\r\n--' + boundary + '--\r\n',
      ])
      return (await (
        await call(
          '/upload/drive/v3/files?uploadType=multipart&fields=id,name,size',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'multipart/related; boundary=' + boundary,
            },
            body,
          },
        )
      ).json()) as DriveFile
    },
  }
}
export type DriveClient = ReturnType<typeof driveClient>
