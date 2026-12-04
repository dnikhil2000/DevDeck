const storageKey = 'devdeck.drive.browser-session'

export function rememberBrowserDrive(
  storage: Storage,
  clientId: string,
  auth: { token: string; expiresAt: number },
) {
  storage.setItem(storageKey, JSON.stringify({ clientId, ...auth }))
}

export function forgetBrowserDrive(storage: Storage) {
  storage.removeItem(storageKey)
}

export function readBrowserDrive(
  storage: Storage,
  clientId: string,
  now = Date.now(),
) {
  const raw = storage.getItem(storageKey)
  if (!raw) return
  try {
    const value = JSON.parse(raw)
    if (
      clientId &&
      value?.clientId === clientId &&
      typeof value.token === 'string' &&
      value.token &&
      typeof value.expiresAt === 'number' &&
      Number.isFinite(value.expiresAt) &&
      value.expiresAt > now
    )
      return {
        token: value.token as string,
        expiresAt: value.expiresAt as number,
      }
  } catch {
    // Discard an unreadable entry and require Google authorization again.
  }
  forgetBrowserDrive(storage)
}
