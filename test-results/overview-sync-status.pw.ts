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
  await page.getByRole('button', { name: 'Set up Google Drive' }).click()
  await page.getByRole('button', { name: 'Connect Google Drive' }).click()
  await page
    .getByRole('checkbox', {
      name: 'Merge this device with the selected Google Drive.',
    })
    .check()
  await page.getByRole('button', { name: 'Enable sync' }).click()
  await expect(page.getByText('Workspace is synced.')).toBeVisible()
}
test('shows the last successful Drive sync on Overview', async ({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,serviceWorkers:'block'})
  try {
    await mockDrive(context)
    const page=await context.newPage()
    await connect(page)
    await page.getByRole('link',{name:'DevDeck overview'}).click()
    const drive=page.getByRole('region',{name:'Google Drive sync'})
    await expect(drive.locator('time')).toBeVisible({timeout:20000})
    const previous = await drive.locator('time').getAttribute('datetime')
    await drive.getByRole('button',{name:'Sync now'}).click()
    await expect.poll(() => drive.locator('time').getAttribute('datetime')).not.toBe(previous)
    await page.reload()
    await expect(drive.locator('time')).toBeVisible({timeout:25000})
    const filesUrl = 'https://www.googleapis.com/drive/v3/files**'
    await page.route(filesUrl, route => route.request().method() === 'GET'
      ? route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},json:{error:{message:'Test Drive failure'}}})
      : route.fallback())
    await drive.getByRole('button',{name:'Sync now'}).click()
    await expect(drive.getByText(/Automatic retry in/)).toBeVisible()
    await expect(drive.getByText('Sync needs attention')).toBeVisible()
    await page.unroute(filesUrl)
    await drive.getByRole('button',{name:'Retry now'}).click()
    await expect(drive.getByRole('button',{name:'Sync now'})).toBeVisible()
    await page.route('**/api/drive-auth/session', route => route.fulfill({json:{persistent:true,expired:true}}))
    await page.reload()
    await expect(drive.getByRole('button',{name:'Reconnect'})).toBeVisible({timeout:25000})
  } finally { await context.close() }
})


