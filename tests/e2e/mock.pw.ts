import { expect, test } from '@playwright/test'

test('generates local mock data and serves it to the explorer and Playground', async ({
  page,
  request,
}) => {
  const capability = await request.get('/api/mock/capability')
  expect(await capability.json()).toEqual({ enabled: false })
  await page.goto('/mock')
  await expect(page.getByText('Ready', { exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await page.getByLabel('Project slug').fill('demo')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('button', { name: 'Generate data', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Data preview (10 records)' }),
  ).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Public mock hosting' }),
  ).toHaveCount(0)
  await page
    .getByRole('button', { name: 'GET /mock/demo/users', exact: true })
    .click()
  await page.getByRole('button', { name: 'Try it', exact: true }).click()
  await expect(page.getByLabel('Endpoint response')).toContainText('200')
  await expect(page.getByLabel('Endpoint response')).toContainText('"id":1')

  const writes = await page.evaluate(async () => {
    const base = '/mock/demo/users'
    const send = (path: string, method: string, body?: object) =>
      fetch(path, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
    const invalid = await send(base, 'POST', { unknown: true })
    const created = await send(base, 'POST', { name: 'Synthetic record' })
    const patched = await send(base + '/11', 'PATCH', {
      name: 'Updated synthetic record',
    })
    const removed = await send(base + '/11', 'DELETE')
    const missing = await fetch(base + '/11')
    const filtered = await fetch(base + '?_page=1&_limit=2')
    return [
      invalid.status,
      created.status,
      patched.status,
      removed.status,
      missing.status,
      filtered.headers.get('X-Total-Count'),
      (await filtered.json()).length,
    ]
  })
  expect(writes).toEqual([422, 201, 200, 204, 404, '10', 2])
  await page.getByRole('link', { name: 'Open in Playground' }).click()
  await expect(page.getByLabel('Request URL')).toHaveValue(
    /\/mock\/demo\/users$/,
  )
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Response' })).toContainText(
    '200',
  )
  await page.context().setOffline(true)
  await page.goto('/tools/json-formatter')
  await expect(
    page.getByRole('heading', { name: 'JSON formatter', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.getByLabel('Result text')).toContainText('DevDeck')
})
