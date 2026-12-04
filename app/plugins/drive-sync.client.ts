import { Dexie } from 'dexie'
import {
  authorize,
  driveClient,
  DriveError,
  googleIdentity,
} from '~/modules/drive/transport'
import { locked, syncDrive, type Conflict } from '~/modules/drive/sync'
import { getDatabase, readSettings } from '~/utils/database'
import {
  forgetBrowserDrive,
  readBrowserDrive,
  rememberBrowserDrive,
} from '~/modules/drive/browser-session'

export default defineNuxtPlugin(() => {
  const clientId = String(useRuntimeConfig().public.googleDriveClientId)
  const route = useRoute()
  const mode = useColorMode()
  const account = ref('')
  const status = ref('')
  const busy = ref(false)
  const lastSync = ref<number>()
  const conflicts = shallowRef<Conflict[]>([])
  const available = ref(false)
  const persistent = ref(false)
  const needsConfirmation = ref(false)
  let identity: Awaited<ReturnType<typeof googleIdentity>> | undefined
  let auth: Awaited<ReturnType<typeof authorize>> | undefined
  let controller: AbortController | undefined
  let session = 0
  let accountId = ''
  const retryAfter = ref(0)
  const accountEvents =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : new BroadcastChannel('devdeck-google-session')
  const sessionHeaders = { 'X-DevDeck-Drive': '1' }
  type Auth = NonNullable<typeof auth>

  function sessionRequest<T>(method: 'POST' | 'DELETE') {
    const request = () =>
      $fetch<T>('/api/drive-auth/session', { method, headers: sessionHeaders })
    return navigator.locks
      ? navigator.locks.request('devdeck-google-auth', request)
      : request()
  }
  function serverSession() {
    return sessionRequest<{
      persistent: boolean
      auth?: Auth
      expired?: boolean
    }>('POST')
  }

  async function prepare() {
    if (!clientId || busy.value) return
    busy.value = true
    status.value = ''
    try {
      identity = await googleIdentity()
      available.value = true
    } catch (error) {
      status.value =
        error instanceof Error
          ? error.message
          : 'Google sign-in is unavailable.'
    } finally {
      busy.value = false
    }
  }
  function clearConnection() {
    try {
      forgetBrowserDrive(window.sessionStorage)
    } catch {
      /* storage may be blocked */
    }
    session++
    controller?.abort()
    controller = undefined
    auth = undefined
    available.value = persistent.value || Boolean(identity)
    accountId = ''
    account.value = ''
    needsConfirmation.value = false
    conflicts.value = []
    lastSync.value = undefined
    retryAfter.value = 0
    busy.value = false
    status.value = 'Disconnected. Local and Drive copies were kept.'
  }
  async function disconnect() {
    clearConnection()
    if (!persistent.value) return true
    try {
      await sessionRequest('DELETE')
      accountEvents?.postMessage('signed-out')
      return true
    } catch {
      status.value =
        'Could not sign out on the server. Reconnect to the network and try signing out again.'
      return false
    }
  }
  async function acceptConnection(result: Auth, current: number) {
    if (current !== session) return
    const next = new AbortController()
    controller = next
    const profile = await driveClient(result.token, next.signal).account()
    const existing = await getDatabase().driveSync.get('workspace')
    if (current !== session) return
    if (existing && existing.account !== profile.id) {
      await disconnect()
      status.value =
        'Select the Google account already linked to this browser workspace.'
      return
    }
    auth = result
    available.value = true
    accountId = profile.id
    account.value = profile.email
    lastSync.value = existing?.lastSync
    needsConfirmation.value = !existing
    if (!existing)
      status.value =
        'Confirm to merge this browser workspace with the selected Google Drive.'
  }
  async function restoreBrowserConnection(current: number) {
    let saved: Auth | undefined
    try {
      saved = readBrowserDrive(window.sessionStorage, clientId)
    } catch {
      /* storage may be blocked */
    }
    if (!saved) return
    try {
      await acceptConnection(saved, current)
    } catch (error) {
      if (current !== session) return
      if (error instanceof DriveError && error.status === 401) {
        clearConnection()
        status.value =
          'Google authorization expired. Reconnect to continue syncing.'
        return
      }
      throw error
    }
  }
  async function restoreConnection() {
    if (busy.value || auth || !navigator.onLine) return
    const current = session
    busy.value = true
    try {
      const result = await serverSession().catch(
        (error: { statusCode?: number }) => {
          if (error.statusCode === 404 || error.statusCode === 405)
            return { persistent: false, auth: undefined, expired: false }
          throw error
        },
      )
      if (current !== session) return
      persistent.value = result?.persistent === true
      if (!persistent.value) await restoreBrowserConnection(current)
      else {
        try {
          forgetBrowserDrive(window.sessionStorage)
        } catch {
          /* storage may be blocked */
        }
        available.value = true
        if (result.auth) await acceptConnection(result.auth, current)
        else if (result.expired)
          status.value =
            'Google authorization expired. Sign in with Google again.'
        else if (typeof route.query.drive === 'string') {
          const messages = new Map([
            [
              'code',
              'Google rejected the one-time sign-in code. Start a fresh sign-in from this page and finish in the same tab.',
            ],
            [
              'client',
              'Google rejected DevDeck’s configured OAuth client. Check that the production client secret is active and matches the client ID.',
            ],
            [
              'network',
              'DevDeck could not reach Google to finish sign-in. Try again in a moment.',
            ],
            [
              'state',
              'The sign-in attempt expired or opened in another browser. Start again in this tab.',
            ],
            [
              'denied',
              'Google Drive access was declined. Sign in again and allow the requested permission.',
            ],
            [
              'scope',
              'Google did not grant access to DevDeck’s Drive app-data folder. Sign in again and allow the requested permission.',
            ],
            [
              'offline',
              'Google did not issue a refresh token. Sign in again and approve access to keep Drive connected.',
            ],
            [
              'exchange',
              'DevDeck could not exchange the Google sign-in code. Start a new sign-in attempt from this page.',
            ],
            [
              'google',
              'Google returned a sign-in error. Check that this account is allowed to use DevDeck and try again.',
            ],
          ])
          status.value = messages.get(route.query.drive) ?? ''
        }
      }
    } catch (error) {
      if (
        current === session &&
        (persistent.value || route.query.drive || clientId)
      )
        status.value =
          error instanceof Error
            ? error.message
            : 'Could not restore Google sign-in.'
    } finally {
      if (current === session) busy.value = false
    }
    if (current === session && auth && !needsConfirmation.value) await sync()
  }
  async function connect() {
    if (busy.value) return
    if (persistent.value) {
      window.location.assign('/api/drive-auth/start')
      return
    }
    if (!identity || !clientId) return
    const current = ++session
    busy.value = true
    status.value = ''
    try {
      const result = await authorize(identity, clientId)
      await acceptConnection(result, current)
      if (current === session && auth) {
        try {
          rememberBrowserDrive(window.sessionStorage, clientId, auth)
        } catch {
          /* keep the in-memory connection */
        }
      }
    } catch (error) {
      if (current === session)
        status.value =
          error instanceof Error
            ? error.message
            : 'Google Drive could not connect.'
    } finally {
      if (current === session) busy.value = false
    }
    if (current === session && auth && !needsConfirmation.value) await sync()
  }

  async function sync() {
    if (
      busy.value ||
      !auth ||
      !controller ||
      needsConfirmation.value ||
      !navigator.onLine
    )
      return
    const current = session
    const signal = controller.signal
    busy.value = true
    status.value = 'Syncing workspace…'
    try {
      if (Date.now() >= auth.expiresAt - (persistent.value ? 60_000 : 0)) {
        const renewed = persistent.value
          ? (await serverSession()).auth
          : undefined
        if (current !== session) return
        if (!renewed) {
          clearConnection()
          status.value =
            'Google authorization expired. Sign in again to continue syncing.'
          return
        }
        // A different tab can sign into a different Google account.
        const profile = await driveClient(renewed.token, signal).account()
        if (profile.id !== accountId) {
          clearConnection()
          status.value =
            'The Google account changed. Sign in with your linked account.'
          return
        }
        auth = renewed
      }
      const client = driveClient(auth.token, signal)
      const path = route.path
      const id = accountId
      const result = await locked(() =>
        syncDrive(client, id, signal, () => route.path === path),
      )
      if (current !== session) return
      lastSync.value = result.lastSync
      retryAfter.value = 0
      conflicts.value = result.conflicts
      status.value = result.conflicts.length
        ? 'Synced with conflicts. You can download the other versions.'
        : 'Workspace is synced.'
      if (result.changed) {
        mode.preference = (await readSettings()).theme
        window.dispatchEvent(new Event('devdeck:drive-applied'))
      }
    } catch (error) {
      if (current !== session) return
      retryAfter.value = Date.now() + 60_000
      if (error instanceof DriveError && error.status === 401) {
        if (auth && persistent.value) auth.expiresAt = 0
        else clearConnection()
      }
      status.value =
        error instanceof Error
          ? error.message
          : 'Sync could not finish. Local data was kept.'
    } finally {
      if (current === session) busy.value = false
    }
  }
  async function confirm() {
    if (!needsConfirmation.value || !accountId || busy.value) return
    const current = session
    const id = accountId
    busy.value = true
    try {
      await locked(async () => {
        if (current !== session) return
        const db = getDatabase()
        const existing = await db.driveSync.get('workspace')
        if (existing && existing.account !== id)
          throw new Error(
            'This workspace was linked to another Google account in a different tab.',
          )
        if (!existing)
          await db.driveSync.put({
            id: 'workspace',
            account: id,
            base: {},
            journals: {},
          })
      })
      if (current !== session) return
      needsConfirmation.value = false
    } catch (error) {
      if (current === session)
        status.value =
          error instanceof Error
            ? error.message
            : 'Could not link this workspace.'
    } finally {
      if (current === session) busy.value = false
    }
    if (current === session && !needsConfirmation.value) await sync()
  }
  function automatic() {
    if (
      !auth ||
      document.visibilityState !== 'visible' ||
      Date.now() < retryAfter.value
    )
      return
    if (/^\/(tools|playground|mock|settings)(\/|$)/.test(route.path)) return
    void sync()
  }
  {
    let uploadTimer: ReturnType<typeof setTimeout> | undefined
    const workspacePart =
      /^idb:\/\/DevDeck\/(notes|noteImages|mockProjects|mockData|playground|toolStates|settings)\//
    const drivePart = 'idb://DevDeck/driveSync/'
    const onLocalWrite: Parameters<
      typeof Dexie.on.storagemutated.subscribe
    >[0] = (parts) => {
      if (!auth || needsConfirmation.value) return
      const keys = Object.keys(parts)
      if (
        keys.some((key) => key.startsWith(drivePart)) ||
        !keys.some((key) => workspacePart.test(key))
      )
        return
      clearTimeout(uploadTimer)
      uploadTimer = setTimeout(automatic, 1500)
    }
    Dexie.on.storagemutated.subscribe(onLocalWrite)
    window.setInterval(automatic, 15_000)
    window.addEventListener('online', () => {
      if (auth) automatic()
      else void restoreConnection()
    })
    document.addEventListener('visibilitychange', automatic)
    watch(() => route.path, automatic)
  }
  onNuxtReady(restoreConnection)
  if (accountEvents)
    accountEvents.onmessage = (event) => {
      if (event.data === 'signed-out') clearConnection()
    }
  return {
    provide: {
      driveSync: {
        configured: computed(() => !!clientId || persistent.value),
        persistent,
        available,
        account,
        status,
        busy,
        lastSync,
        retryAfter,
        conflicts,
        needsConfirmation,
        prepare,
        connect,
        confirm,
        sync,
        disconnect,
      },
    },
  }
})
