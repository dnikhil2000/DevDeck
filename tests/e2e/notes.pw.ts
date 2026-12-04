import { expect, test } from '@playwright/test'
test('persists a folder, rich note and pasted image after reload', async ({
  page,
}) => {
  await page.goto('/notes')
  await page.getByRole('button', { name: 'New folder', exact: true }).click()
  const rename = page.getByRole('textbox', { name: 'Rename item' })
  await rename.fill('Research')
  await rename.press('Enter')
  await expect(page.getByRole('treeitem', { name: /Research/ })).toBeVisible()
  await page.getByRole('button', { name: 'New note', exact: true }).click()
  await rename.fill('Field notes')
  await rename.press('Enter')
  const editor = page.getByRole('textbox', { name: 'Note content' })
  await expect(editor).toBeVisible()
  await editor.click()
  await page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name: 'Bold', exact: true })
    .click()
  await page.keyboard.type('A rich observation')
  await expect(editor.locator('strong')).toHaveText('A rich observation')
  await editor.evaluate((element) => {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    return new Promise<void>((resolve) =>
      canvas.toBlob((blob) => {
        const data = new DataTransfer()
        data.items.add(new File([blob!], 'sample.png', { type: 'image/png' }))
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
  await expect(editor.getByAltText('sample')).toBeVisible()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('treeitem', { name: /Research/ })).toBeVisible()
  await expect(
    page.getByRole('treeitem', { name: /Field notes/ }),
  ).toBeVisible()
  await expect(editor.locator('strong')).toHaveText('A rich observation')
  await expect(editor.getByAltText('sample')).toBeVisible()
})
