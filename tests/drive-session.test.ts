import { describe, expect, it } from 'vitest'
import { sealDriveSession, openDriveSession } from '../shared/drive-session'

describe('persistent Drive session cookies', () => {
  const key = 'a-test-key-at-least-32-characters-long'
  const purpose = 'http://localhost:3000:refresh'
  it('keeps the token encrypted and creates a unique cookie each time', async () => {
    const value = { token: 'private-token', expiresAt: 12345 }
    const cookie = await sealDriveSession(value, key, purpose)
    expect(cookie).not.toContain(value.token)
    await expect(openDriveSession(cookie, key, purpose)).resolves.toEqual(value)
    expect(await sealDriveSession(value, key, purpose)).not.toBe(cookie)
  })
  it('rejects a different key, origin, purpose, or modified ciphertext', async () => {
    const sealed = await sealDriveSession({ token: 'token' }, key, purpose)
    const changed = sealed.replace(/\.[A-Za-z0-9_-]/, (match) =>
      match === '.A' ? '.B' : '.A',
    )
    for (const [cookie, secret, context] of [
      [sealed, key + 'wrong', purpose],
      [sealed, key, 'https://devdeck-workspace.pages.dev:refresh'],
      [sealed, key, 'http://localhost:3000:state'],
      [changed, key, purpose],
    ])
      await expect(
        openDriveSession(cookie, secret!, context!),
      ).resolves.toBeUndefined()
  })
})
