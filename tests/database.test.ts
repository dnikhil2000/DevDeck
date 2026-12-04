import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clearData,
  createDatabase,
  exportData,
  importData,
  readSettings,
  writeSettings,
} from '../app/utils/database'
import { defaultSettings } from '../shared/settings'

let db: ReturnType<typeof createDatabase>
beforeEach(() => {
  db = createDatabase(crypto.randomUUID())
})
afterEach(async () => {
  await db.delete()
})

describe('workspace preferences', () => {
  it('persists preferences after reopening the database', async () => {
    const saved = { ...defaultSettings, theme: 'dark' } as const
    await writeSettings(saved, db)
    db.close()
    await db.open()
    expect(await readSettings(db)).toEqual(saved)
  })

  it('round-trips backups and clears saved data', async () => {
    const saved = { ...defaultSettings, fontSize: 19 }
    await writeSettings(saved, db)
    const backup = await exportData(db)
    await clearData(db)
    expect(await readSettings(db)).toEqual(defaultSettings)
    await importData(backup, db)
    expect(await readSettings(db)).toEqual(saved)
  })

  it('rejects malformed backups without modifying existing data', async () => {
    await writeSettings({ ...defaultSettings, tabSize: 4 }, db)
    await expect(
      importData({ format: 'devdeck', version: 2 }, db),
    ).rejects.toThrow()
    await expect(
      writeSettings(
        { ...defaultSettings, proxyUrl: 'https://user:password@example.com' },
        db,
      ),
    ).rejects.toThrow()
    expect((await readSettings(db)).tabSize).toBe(4)
  })
})

it('backs up Toolbox data, supports Phase 1 backups, and clears all local data', async () => {
  const { initialState } = await import('../app/modules/toolbox/utils/types')
  const id = 'json-formatter'
  const value = initialState(id, '{"local":true}')
  await db.toolStates.put({ id, value })
  const backup = await exportData(db)
  await importData(
    { format: 'devdeck', version: 1, settings: defaultSettings },
    db,
  )
  expect(await db.toolStates.get(id)).toEqual({ id, value })
  await clearData(db)
  expect(await db.toolStates.count()).toBe(0)
  await importData(backup, db)
  expect(await db.toolStates.get(id)).toEqual({ id, value })
})

it('recovers valid settings from an older or partially invalid preferences row', async () => {
  await db.settings.put({
    id: 'preferences',
    value: {
      ...defaultSettings,
      theme: 'dark',
      fontSize: 99,
      proxyUrl: 'file:///local',
    },
  })
  expect(await readSettings(db)).toEqual({ ...defaultSettings, theme: 'dark' })
})

it('round-trips the API workspace through Settings backup and clears it', async () => {
  const { newWorkspace } = await import('../app/modules/playground/request')
  const value = newWorkspace()
  await db.playground.put({ id: 'workspace', value })
  const backup = await exportData(db)
  await clearData(db)
  expect(await db.playground.count()).toBe(0)
  await importData(backup, db)
  expect((await db.playground.get('workspace'))?.value).toEqual(value)
})

it('backs up and clears mock schemas and generated records together', async () => {
  const { project } = await import('../shared/mock/schema')
  const definition = project('mock-backup')
  const rows = { users: [{ id: 1, name: 'Synthetic example' }] }
  await db.mockProjects.put({ slug: definition.slug, value: definition })
  await db.mockData.put({ slug: definition.slug, rows })
  const backup = await exportData(db)
  await clearData(db)
  expect(await db.mockProjects.count()).toBe(0)
  expect(await db.mockData.count()).toBe(0)
  await importData(backup, db)
  expect((await db.mockProjects.get(definition.slug))?.value).toEqual(
    definition,
  )
  expect((await db.mockData.get(definition.slug))?.rows).toEqual(rows)
})
