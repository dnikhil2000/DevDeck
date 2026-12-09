import { Dexie } from 'dexie'
import {
  authorize,
  driveClient,
  DriveError,
  googleIdentity,
} from '~/modules/drive/transport'
import { locked, syncDrive, type Conflict } from '~/modules/drive/sync'
import {
  readSettings,
  selectWorkspaceDatabase,
  workspaceDatabase,
} from '~/utils/database'
import {
  forgetBrowserDrive,
  readBrowserDrive,
  rememberBrowserDrive,
} from '~/modules/drive/browser-session'

export default defineNuxtPlugin(async () => {
  const clientId = String(useRuntimeConfig().public.googleDriveClientId)
  const route = useRoute()
  const mode = useColorMode()
  const workspace = useState('devdeck-workspace', () => 'browser')
  const toolHandoff = useState('toolbox-handoff')
  const legacy = workspaceDatabase('DevDeck')
  const legacyLink = await legacy.driveSync.get('workspace').catch(() => null)
  const browserDb =
    legacyLink === undefined ? legacy : workspaceDatabase('DevDeck-Browser')
  selectWorkspaceDatabase(browserDb)
  let driveDb: ReturnType<typeof workspaceDatabase> | undefined
  let importBrowser = false
  const signedOutKey = 'devdeck.drive.signed-out'
  function setSignedOut(signedOut: boolean) {
    try {
      if (signedOut) localStorage.setItem(signedOutKey, '1')
      else localStorage.removeItem(signedOutKey)
    } catch {
      /* storage may be blocked */
    }
  }
  function isSignedOut() {
    try {
      return localStorage.getItem(signedOutKey) === '1'
    } catch {
      return false
    }
  }
  const mergeKey = 'devdeck.drive.browser-merge'
  function browserMerge() {
    try {
      return sessionStorage.getItem(mergeKey)
    } catch {
      return null
    }
  }

  function markBrowserMerge(phase?: 'started' | 'pending') {
    try {
      if (phase) sessionStorage.setItem(mergeKey, phase)
      else sessionStorage.removeItem(mergeKey)
    } catch {
      /* the current tab can still finish the merge */
    }
  }

  function showWorkspace(db: typeof browserDb) {
    selectWorkspaceDatabase(db)
    const nextWorkspace = db === browserDb ? 'browser' : db.name
    if (workspace.value !== nextWorkspace) toolHandoff.value = undefined
    workspace.value = nextWorkspace
    void readSettings(db)
      .then((settings) => {
        if (workspace.value === (db === browserDb ? 'browser' : db.name))
          mode.preference = settings.theme
      })
      .catch(() => {})
  }
  const account = ref('')
  const status = ref('')
  const busy = ref(false)
  const lastSync = ref<number>()
  const conflicts = shallowRef<Conflict[]>([])
  const available = ref(false)
  const persistent = ref(false)
  const initialized = ref(false)
  let identity: Awaited<ReturnType<typeof googleIdentity>> | undefined
  let auth: Awaited<ReturnType<typeof authorize>> | undefined
  let controller: AbortController | undefined
  let session = 0
  let accountId = ''
  let accountEmail = ''
  let expiryTimer: ReturnType<typeof setTimeout> | undefined
  const retryAfter = ref(0)
  const accountEvents =
    typeof BroadcastChannel === 'undefined'
      ? undefined
      : new BroadcastChannel('devdeck-google-session')
  const sessionHeaders = { 'X-DevDeck-Drive': '1' }
  type Auth = NonNullable<typeof auth>

  function sessionRequest<T>(method: 'POST' | 'DELETE') {
    const request = () =>
      $fetch<T>('/api/drive-auth/session', {
        method,
        headers: sessionHeaders,
      })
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
    clearTimeout(expiryTimer)
    driveDb = undefined
    importBrowser = false
    markBrowserMerge()
    showWorkspace(browserDb)
    available.value = persistent.value || Boolean(identity)
    accountId = ''
    account.value = ''
    accountEmail = ''
    conflicts.value = []
    lastSync.value = undefined
    retryAfter.value = 0
    busy.value = false
    status.value =
      'Using this browser. Your Drive data is saved in Google Drive.'
  }
  async function disconnect() {
    setSignedOut(true)
    clearConnection()
    accountEvents?.postMessage('signed-out')
    if (!persistent.value) return true
    try {
      await sessionRequest('DELETE')
      return true
    } catch {
      status.value =
        'Could not sign out on the server. Reconnect to the network and try signing out again.'
      return false
    }
  }
  function scheduleExpiry() {
    clearTimeout(expiryTimer)
    if (!auth) return
    expiryTimer = setTimeout(
      () => {
        if (persistent.value && navigator.onLine && !busy.value) void sync()
        else if (auth && Date.now() >= auth.expiresAt) {
          clearConnection()
          status.value =
            'Google authorization expired. Sign in again to continue syncing.'
        }
      },
      Math.max(0, auth.expiresAt - Date.now()),
    )
  }

  async function acceptConnection(
    result: Auth,
    current: number,
    mergeBrowser: boolean,
  ) {
    if (current !== session) return
    const next = new AbortController()
    controller = next
    const profile = await driveClient(result.token, next.signal).account()
    if (current !== session) return
    const db =
      legacyLink?.account === profile.id
        ? legacy
        : workspaceDatabase('DevDeck-Drive-' + encodeURIComponent(profile.id))
    await locked(async () => {
      if (current !== session) return
      if (!(await db.driveSync.get('workspace')))
        await db.driveSync.put({
          id: 'workspace',
          account: profile.id,
          base: {},
          journals: {},
        })
    })
    if (current !== session) return
    auth = result
    driveDb = db
    importBrowser = mergeBrowser
    available.value = true
    accountId = profile.id
    accountEmail = profile.email
    scheduleExpiry()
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
      await acceptConnection(saved, current, browserMerge() === 'pending')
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
    if (busy.value || auth) return
    if (!navigator.onLine) {
      initialized.value = true
      return
    }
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
      if (!persistent.value) {
        if (!isSignedOut()) await restoreBrowserConnection(current)
      } else {
        try {
          forgetBrowserDrive(window.sessionStorage)
        } catch {
          /* storage may be blocked */
        }
        available.value = true
        const redirectFinished =
          route.path === '/login' && route.query.drive === 'connected'
        const signedIn = redirectFinished && browserMerge() === 'started'
        if (result.auth && (!isSignedOut() || signedIn)) {
          await acceptConnection(
            result.auth,
            current,
            signedIn || browserMerge() === 'pending',
          )
          if (current === session && auth && signedIn) {
            setSignedOut(false)
            markBrowserMerge('pending')
          }
        } else if (result.expired)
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
      initialized.value = true
      if (current === session) busy.value = false
    }
    if (current === session && auth) await sync()
    if (
      route.path === '/login' &&
      !persistent.value &&
      !available.value &&
      !auth
    )
      await prepare()
  }
  async function connect() {
    if (busy.value) return
    if (auth) {
      await sync()
      return
    }
    if (persistent.value) {
      markBrowserMerge('started')
      busy.value = true
      window.location.assign('/api/drive-auth/start')
      return
    }
    if (!identity) await prepare()
    if (!identity || !clientId) return
    const current = ++session
    busy.value = true
    status.value = ''
    try {
      const result = await authorize(identity, clientId)
      await acceptConnection(result, current, true)
      if (current === session && auth) {
        setSignedOut(false)
        markBrowserMerge('pending')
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
    if (current === session && auth) await sync()
  }

  async function sync() {
    if (busy.value || !auth || !controller || !driveDb || !navigator.onLine)
      return
    const current = session
    const signal = controller.signal
    const db = driveDb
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
        scheduleExpiry()
      }
      const client = driveClient(auth.token, signal)
      const path = route.path
      const id = accountId
      const result = await locked(() =>
        syncDrive(
          client,
          id,
          signal,
          () => !account.value || route.path === path,
          db,
          importBrowser ? browserDb : undefined,
        ),
      )
      if (current !== session) return
      importBrowser = false
      markBrowserMerge()
      const firstSync = !account.value
      if (firstSync) {
        account.value = accountEmail
        showWorkspace(db)
      }
      lastSync.value = result.lastSync
      retryAfter.value = 0
      conflicts.value = result.conflicts
      status.value = result.conflicts.length
        ? 'Synced with conflicts. You can download the other versions.'
        : 'Workspace is synced.'
      if (result.changed && !firstSync) {
        const settings = await readSettings(db)
        if (current !== session) return
        mode.preference = settings.theme
        window.dispatchEvent(new Event('devdeck:drive-applied'))
      }
    } catch (error) {
      if (current !== session) return
      retryAfter.value = Date.now() + 60_000
      if (
        (error instanceof DriveError && error.status === 401) ||
        (auth && Date.now() >= auth.expiresAt)
      ) {
        clearConnection()
      }
      status.value =
        error instanceof Error
          ? error.message
          : 'Sync could not finish. Local data was kept.'
    } finally {
      if (current === session) busy.value = false
    }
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
    const onLocalWrite: Parameters<
      typeof Dexie.on.storagemutated.subscribe
    >[0] = (parts) => {
      if (!auth || !driveDb) return
      const prefix = 'idb://' + driveDb.name + '/'
      const workspacePart =
        /^(notes|noteImages|mockProjects|mockData|playground|toolStates|settings)\//
      const keys = Object.keys(parts)
      if (
        keys.some((key) => key.startsWith(prefix + 'driveSync/')) ||
        !keys.some(
          (key) =>
            key.startsWith(prefix) &&
            workspacePart.test(key.slice(prefix.length)),
        )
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
    watch(
      () => route.path,
      (path) => {
        if (
          path === '/login' &&
          initialized.value &&
          !persistent.value &&
          !auth
        )
          void prepare()
        else automatic()
      },
    )
  }
  window.addEventListener('storage', (event) => {
    if (event.key === signedOutKey && event.newValue === '1')
      clearConnection()
  })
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
        account,
        status,
        busy,
        lastSync,
        retryAfter,
        conflicts,
        initialized,
        connect,

        sync,
        disconnect,
      },
    },
  }
})
