import { expect, test } from '@playwright/test'

test.skip(
  !process.env.DEVDECK_MOCK_TEST_URL,
  'Run against a local Wrangler KV and Durable Object simulation.',
)

test('publishes, reads and unpublishes a public mock', async ({
  page,
  request,
}) => {
  await page.goto('/mock')
  await page.getByLabel('Project slug').fill('public-demo')
  await page.getByRole('button', { name: 'New project' }).click()
  const hosting = page.getByRole('region', { name: 'Public mock hosting' })
  await hosting
    .getByRole('button', { name: 'Publish mock', exact: true })
    .click()
  await expect(
    page.getByText(
      'This schema and its generated data will be publicly accessible to anyone with the link.',
      { exact: true },
    ),
  ).toBeVisible()
  const confirm = page.getByRole('button', { name: 'Confirm publication' })
  await expect(confirm).toBeDisabled()
  await page
    .getByRole('checkbox', {
      name: 'I confirm this schema and its generated data may be public',
    })
    .check()
  await confirm.click()
  const publicLink = hosting.getByRole('link', {
    name: /\/m\/[0-9a-f]{32}\/users$/,
  })
  await expect(publicLink).toBeVisible()
  const url = (await publicLink.getAttribute('href'))!
  const before = await request.get(
    url + '?_page=1&_limit=2&_sort=id&_order=desc',
    { headers: { Origin: 'https://example.com' } },
  )
  expect(before.status()).toBe(200)
  expect(before.headers()['access-control-allow-origin']).toBe('*')
  expect(before.headers()['x-total-count']).toBe('10')
  expect((await before.json()).map((row: { id: number }) => row.id)).toEqual([
    10, 9,
  ])
  const wrote = await request.delete(url + '/1')
  expect(wrote.status()).toBe(204)
  expect((await request.get(url + '/1')).status()).toBe(200)
  await hosting.getByRole('button', { name: 'Unpublish' }).click()
  await expect(publicLink).toHaveCount(0)
  expect((await request.get(url)).status()).toBe(404)
})
