import type { PublishedMock } from '../../shared/mock/publishing'
import type { Note, NoteImage } from '../../shared/notes'
import type { SyncState } from '../modules/drive/sync'
import type { Dataset, Project } from '../../shared/mock/schema'
import {
  playgroundSchema,
  type PlaygroundState,
} from '../../shared/playground'
import type { ToolSlug } from '../modules/toolbox/catalog'
import type { ToolState } from '../modules/toolbox/utils/types'
import { Dexie, type EntityTable } from 'dexie'
import {
  defaultSettings,
  settingsSchema,
  backupSchema,
  type Settings,
} from '../../shared/settings'

export function createDatabase(name = 'DevDeck') {
  const db = new Dexie(name, {
    indexedDB: globalThis.indexedDB,
    IDBKeyRange: globalThis.IDBKeyRange,
  }) as Dexie & {
    driveSync: EntityTable<SyncState, 'id'>
    notes: EntityTable<Note, 'id'>
    noteImages: EntityTable<NoteImage, 'id'>
    mockPublications: EntityTable<PublishedMock, 'id'>
    mockProjects: EntityTable<
      { slug: string; value: Project; updatedAt?: number },
      'slug'
    >
    mockData: EntityTable<{ slug: string; rows: Dataset }, 'slug'>
    playground: EntityTable<{ id: 'workspace'; value: PlaygroundState }, 'id'>
    toolStates: EntityTable<{ id: ToolSlug; value: ToolState }, 'id'>
    settings: EntityTable<{ id: 'preferences'; value: Settings }, 'id'>
  }
  db.version(1).stores({ settings: 'id' })
  db.version(2).stores({ settings: 'id', toolStates: 'id' })
  db.version(3).stores({ settings: 'id', toolStates: 'id', playground: 'id' })
  db.version(4).stores({ mockProjects: 'slug', mockData: 'slug' })
  db.version(5).stores({ mockPublications: 'id, slug' })
  db.version(6).stores({
    notes: 'id, parentId, updatedAt, deletedAt',
    noteImages: 'id, createdAt',
  })
  db.version(7).stores({ driveSync: 'id' })

  // Fired when this tab tries to open/upgrade the DB but another tab, window,
  // or service worker still holds an older connection open.
  db.on('blocked', () => {
    console.warn(
      `[${name}] Database upgrade is blocked. Close other tabs, windows, or installed app windows using this app, then reload.`,
    )
  })

  // Fired when ANOTHER tab wants to upgrade/delete the DB while this tab has it
  // open. Closing the connection here lets that tab proceed instead of hanging.
  db.on('versionchange', () => {
    console.warn(
      `[${name}] Database closed because a newer version is opening elsewhere. Reload this tab.`,
    )
    db.close()
  })

  return db
}

let temporarySettings = { ...defaultSettings }
export function getTemporarySettings() {
  return { ...temporarySettings }
}
export function setTemporarySettings(value: Settings) {
  temporarySettings = settingsSchema.parse(value)
}

const databases = new Map<string, ReturnType<typeof createDatabase>>()
let activeDatabase = 'DevDeck-Browser'

export function workspaceDatabase(name: string) {
  let db = databases.get(name)
  if (!db) {
    db = createDatabase(name)
    databases.set(name, db)
  }
  return db
}

export function selectWorkspaceDatabase(
  db: ReturnType<typeof createDatabase>,
) {
  activeDatabase = db.name
}
export function getDatabase() {
  if (typeof window === 'undefined')
    throw new Error('DevDeck storage is available in the browser.')
  return workspaceDatabase(activeDatabase)
}

/**
 * Opens the database eagerly so failures surface at startup instead of on the
 * first query. Call from a client-only plugin (e.g. plugins/db.client.ts).
 * Returns the database, or throws a readable error.
 */
export async function openDatabase(db = getDatabase()) {
  if (db.isOpen()) return db
  try {
    await db.open()
    return db
  } catch (error) {
    const err = error as { name?: string; message?: string }
    switch (err?.name) {
      case 'DatabaseClosedError':
        // Closed by a versionchange event; open again.
        await db.open()
        return db
      case 'VersionError':
        throw new Error(
          'DevDeck database on this browser profile is a newer version than this app expects. Clear site data for this origin and reload.',
          { cause: error },
        )
      case 'QuotaExceededError':
        throw new Error(
          'Browser storage is full. Free up disk space or clear site data and reload.',
          { cause: error },
        )
      case 'SecurityError':
      case 'InvalidStateError':
        throw new Error(
          'The browser is blocking IndexedDB (private mode, blocked site data, or an extension). Check site settings and extensions.',
          { cause: error },
        )
      default:
        throw new Error(
          `Could not open the DevDeck database: ${err?.message ?? 'unknown error'}`,
          { cause: error },
        )
    }
  }
}

// Dev only: with Vite/Nuxt HMR, editing this module creates a new Dexie
// instance while the old connection stays open, which causes "blocked".
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    for (const db of databases.values()) db.close()
    databases.clear()
  })
}

export async function readSettings(db = getDatabase()): Promise<Settings> {
  const row = await db.settings.get('preferences')
  const stored = settingsSchema.safeParse(row?.value)
  if (stored.success) return stored.data
  const value = row?.value
  return {
    theme: settingsSchema.shape.theme
      .catch(defaultSettings.theme)
      .parse(value?.theme),
    fontSize: settingsSchema.shape.fontSize
      .catch(defaultSettings.fontSize)
      .parse(value?.fontSize),
    tabSize: settingsSchema.shape.tabSize
      .catch(defaultSettings.tabSize)
      .parse(value?.tabSize),
    wordWrap: settingsSchema.shape.wordWrap
      .catch(defaultSettings.wordWrap)
      .parse(value?.wordWrap),
    proxyUrl: settingsSchema.shape.proxyUrl
      .catch(defaultSettings.proxyUrl)
      .parse(value?.proxyUrl),
  }
}

export async function writeSettings(value: Settings, db = getDatabase()) {
  await db.settings.put({
    id: 'preferences',
    value: settingsSchema.parse(value),
  })
}

export async function exportData(db = getDatabase()) {
  return db.transaction(
    'r',
    db.settings,
    db.toolStates,
    db.playground,
    db.mockProjects,
    db.mockData,
    async () =>
      backupSchema.parse({
        format: 'devdeck',
        version: 1,
        settings: await readSettings(db),
        tools: await db.toolStates.toArray(),
        playground: (await db.playground.get('workspace'))?.value,
        mocks: await Promise.all(
          (await db.mockProjects.toArray()).map(async ({ slug, value }) => ({
            definition: value,
            rows: (await db.mockData.get(slug))?.rows,
          })),
        ),
      }),
  )
}

export async function importData(input: unknown, db = getDatabase()) {
  const data = backupSchema.parse(input)
  await db.transaction(
    'rw',
    db.settings,
    db.toolStates,
    db.playground,
    db.mockProjects,
    db.mockData,
    async () => {
      if (data.mocks) {
        await db.mockData.clear()
        await db.mockProjects.clear()
        await db.mockProjects.bulkPut(
          data.mocks.map((mock) => ({
            slug: mock.definition.slug,
            value: mock.definition,
          })),
        )
        await db.mockData.bulkPut(
          data.mocks.flatMap((mock) =>
            mock.rows
              ? [{ slug: mock.definition.slug, rows: mock.rows }]
              : [],
          ),
        )
      }
      await writeSettings(data.settings, db)
      if (data.playground)
        await db.playground.put({
          id: 'workspace',
          value: playgroundSchema.parse(data.playground),
        })
      if (data.tools) {
        await db.toolStates.clear()
        await db.toolStates.bulkPut(data.tools)
      }
    },
  )
  return data.settings
}

export async function clearData(db = getDatabase()) {
  await db.transaction(
    'rw',
    [
      db.settings,
      db.toolStates,
      db.playground,
      db.mockProjects,
      db.mockData,
      db.mockPublications,
      db.notes,
      db.noteImages,
      db.driveSync,
    ],
    async () => {
      await db.mockPublications.clear()
      await db.notes.clear()
      await db.noteImages.clear()
      const legacyLink =
        db.name === 'DevDeck'
          ? await db.driveSync.get('workspace')
          : undefined
      await db.driveSync.clear()
      if (legacyLink)
        await db.driveSync.put({
          id: 'workspace',
          account: legacyLink.account,
          base: {},
          journals: {},
        })
      await db.mockProjects.clear()
      await db.mockData.clear()
      await db.settings.clear()
      await db.playground.clear()
      await db.toolStates.clear()
    },
  )
  if (typeof localStorage !== 'undefined') {
    for (const key of Object.keys(localStorage)) {
      if (
        key.startsWith(
          db.name === 'DevDeck'
            ? 'devdeck.notes.draft.'
            : 'devdeck.notes.draft-' + db.name + '.',
        ) ||
        key === 'devdeck.notes.layout' ||
        key === 'devdeck.note-editor' ||
        key === 'devdeck.note-images' ||
        key === 'devdeck.browser.workspace'
      )
        localStorage.removeItem(key)
    }
  }
  return { ...defaultSettings }
}
