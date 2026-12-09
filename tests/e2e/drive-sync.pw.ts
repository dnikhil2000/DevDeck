import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'

test.setTimeout(60_000)

const files: Array<{ id: string; name: string; body: Buffer }> = []
async function mockDrive(context: BrowserContext) {
  await context.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
    window.google={accounts:{oauth2:{
      initTokenClient: ({callback}) => ({
        requestAccessToken: () => callback({access_token:'test-only',expires_in:3600})
      }),
      hasGrantedAllScopes: () => true
    }}}
  `,
    }),
  )
  await context.route('https://www.googleapis.com/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type',
      'access-control-allow-methods': 'GET,POST,OPTIONS',
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    if (url.pathname.endsWith('/about'))
      await route.fulfill({
        headers,
        json: {
          user: {
            permissionId: 'test-user',
            emailAddress: 'devdeck@example.test',
          },
        },
      })
    else if (request.method() === 'POST') {
      const upload = request.postDataBuffer()!
      const boundary = upload.subarray(0, upload.indexOf('\r\n')).toString()
      const metadataStart = upload.indexOf('\r\n\r\n') + 4
      const mediaPart = upload.indexOf('\r\n' + boundary, metadataStart)
      const { name } = JSON.parse(
        upload.subarray(metadataStart, mediaPart).toString(),
      )
      const mediaStart = upload.indexOf('\r\n\r\n', mediaPart) + 4
      const body = upload.subarray(
        mediaStart,
        upload.lastIndexOf('\r\n' + boundary),
      )
      const file = { id: String(files.length + 1), name, body }
      files.push(file)
      await route.fulfill({
        headers,
        json: { id: file.id, name, size: String(body.length) },
      })
    } else if (url.searchParams.get('alt') === 'media') {
      const file = files.find((file) => url.pathname.endsWith('/' + file.id))!
      await route.fulfill({
        headers,
        contentType: 'application/json',
        body: file.body,
      })
    } else
      await route.fulfill({
        headers,
        json: {
          files: files.map((file) => ({
            id: file.id,
            name: file.name,
            size: String(file.body.length),
          })),
        },
      })
  })
}
async function connect(page: Page) {
  await page.goto('/settings')
  await page
    .getByRole('link', { name: 'Connect Google Drive', exact: true })
    .last()
    .click()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page.getByRole('button', { name: 'Drive connected' }),
  ).toBeVisible()
}
test('merges a note and image across two independent browser workspaces', async ({
  browser,
  baseURL,
}) => {
  test.skip(
    !process.env.DEVDECK_DRIVE_TEST,
    'Build with a test OAuth client ID and set DEVDECK_DRIVE_TEST=1.',
  )
  const first = await browser.newContext({ baseURL, reducedMotion: 'reduce' })
  const second = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
  })
  try {
    await mockDrive(first)
    await mockDrive(second)
    const page = await first.newPage()
    await page.goto('/notes')
    await page.getByRole('button', { name: 'New note', exact: true }).click()
    const rename = page.getByRole('textbox', { name: 'Rename item' })
    await rename.fill('Cross-device note')
    await rename.press('Enter')
    await expect(
      page.getByRole('treeitem', { name: /Cross-device note/ }),
    ).toBeVisible()
    const editor = page.getByRole('textbox', { name: 'Note content' })
    await editor.fill('Sync this note')
    await editor.evaluate((element) => {
      const canvas = document.createElement('canvas')
      canvas.width = 2
      canvas.height = 2
      return new Promise<void>((resolve) =>
        canvas.toBlob((blob) => {
          const data = new DataTransfer()
          data.items.add(
            new File([blob!], 'synced-image.png', { type: 'image/png' }),
          )
          element.dispatchEvent(
            new ClipboardEvent('paste', {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          )
          resolve()
        }),
      )
    })
    await expect(editor.getByAltText('synced-image')).toBeVisible()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    await connect(page)
    await page.getByRole('button', { name: 'Drive connected' }).click()
    const driveMenu = page.getByRole('dialog').getByRole('region', {
      name: 'Google Drive sync',
    })
    await expect(
      driveMenu.getByRole('button', { name: 'Sync now' }),
    ).toBeVisible()
    await expect(driveMenu.locator('time')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.reload()
    await expect(
      page.getByRole('button', { name: 'Drive connected' }),
    ).toBeVisible()
    const other = await second.newPage()
    await connect(other)
    await other.goto('/notes')
    await other.getByRole('treeitem', { name: /Cross-device note/ }).click()
    await expect(
      other.getByRole('textbox', { name: 'Note content' }),
    ).toContainText('Sync this note')
    await expect(other.getByAltText('synced-image')).toBeVisible()
    await other.goto('/settings')
    await other
      .getByRole('button', { name: 'Sign out of Google Drive' })
      .click()
    await other.goto('/notes')
    await expect(
      other.getByRole('button', { name: 'New note', exact: true }),
    ).toBeEnabled()
    await expect(
      other.getByRole('treeitem', { name: /Cross-device note/ }),
    ).toHaveCount(0)
    await connect(other)
    await other.goto('/notes')
    await expect(
      other.getByRole('treeitem', { name: /Cross-device note/ }),
    ).toBeVisible()
  } finally {
    await first.close()
    await second.close()
  }
})

test('returns from persistent Google sign-in after choosing browser mode', async ({
  browser,
  baseURL,
}) => {
  test.skip(
    !process.env.DEVDECK_DRIVE_TEST,
    'Requires the mocked Drive build.',
  )
  const context = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
  })
  let signedIn = false
  try {
    await mockDrive(context)
    await context.route('**/api/drive-auth/session', (route) => {
      if (route.request().method() === 'DELETE') signedIn = false
      return route.fulfill({
        json: {
          persistent: true,
          ...(signedIn && {
            auth: { token: 'test-only', expiresAt: Date.now() + 3_600_000 },
          }),
        },
      })
    })
    await context.route('**/api/drive-auth/start', (route) => {
      signedIn = true
      return route.fulfill({
        status: 303,
        headers: { location: '/login?drive=connected' },
      })
    })
    const page = await context.newPage()
    await page.goto('/login')
    await expect(
      page.getByRole('button', { name: 'Continue with Google' }),
    ).toBeEnabled()
    await page
      .getByRole('button', { name: 'Continue without signing in' })
      .click()
    await expect(page).toHaveURL(/\/$/)
    await page
      .getByRole('link', { name: 'Connect Google Drive' })
      .first()
      .click()
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(
      page.getByRole('button', { name: 'Drive connected' }),
    ).toBeVisible()
  } finally {
    await context.close()
  }
})
