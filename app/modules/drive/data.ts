import { z } from 'zod'
import { getDatabase } from '~/utils/database'
import { metadata, type NoteImage } from '~~/shared/notes'
import { backupSchema } from '~~/shared/settings'
import { toolRecordSchema } from '~~/shared/toolbox'
import { segment } from '~~/shared/mock/schema'
import { sanitizeSyncNoteContent } from '~~/shared/sync-note-content'
import {
  equal,
  overlayPlayground,
  playgroundProjection,
  playgroundSyncSchema,
  settingsProjection,
  syncSettingsSchema as settings,
  syncToolSchema as tools,
  toolProjection,
  type SyncChange,
} from '~~/shared/drive-sync'

type Database = ReturnType<typeof getDatabase>
export type Values = Map<string, SyncChange['value']>
const imageTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
] as const
export const imageMetadata = z.object({
  createdAt: z.number(),
  type: z.enum(imageTypes),
})
const mock = backupSchema.shape.mocks.unwrap().element
const note = metadata.omit({ revision: true }).extend({ content: z.json() })
export const dataTables = (db: Database) => [
  db.notes,
  db.noteImages,
  db.mockProjects,
  db.mockData,
  db.toolStates,
  db.settings,
  db.playground,
]
export async function snapshot(db: Database) {
  const [notes, images, projects, rows, toolRows, preferences, playground] =
    await Promise.all([
      db.notes.toArray(),
      db.noteImages.toArray(),
      db.mockProjects.toArray(),
      db.mockData.toArray(),
      db.toolStates.toArray(),
      db.settings.get('preferences'),
      db.playground.get('workspace'),
    ])
  const values: Values = new Map()
  for (const row of notes) {
    values.set(
      'note:' + row.id,
      note.parse({ ...row, content: sanitizeSyncNoteContent(row.content) }),
    )
  }
  for (const row of images)
    values.set(
      'image:' + row.id,
      imageMetadata.parse({ createdAt: row.createdAt, type: row.blob.type }),
    )
  const mockRows = new Map(rows.map((row) => [row.slug, row.rows]))
  for (const { slug, value } of projects) {
    const records = mockRows.get(slug)
    values.set('mock:' + slug, {
      definition: value,
      ...(records ? { rows: records } : {}),
    })
  }
  for (const row of toolRows)
    values.set('tool:' + row.id, toolProjection.parse(row.value))
  if (preferences)
    values.set('settings', settingsProjection.parse(preferences.value))
  if (playground)
    values.set('playground', playgroundProjection(playground.value))
  return { values, images: new Map(images.map((image) => [image.id, image])) }
}

export function validateValue(key: string, value: SyncChange['value']) {
  const [kind, id] = key.split(':')
  if (kind === 'settings' || kind === 'playground') {
    if (key !== kind) throw new Error('Invalid Drive sync record.')
  } else if (!id || key !== kind + ':' + id)
    throw new Error('Invalid Drive sync key.')
  switch (kind) {
    case 'note': {
      z.uuid().parse(id)
      if (value === null) return
      const item = note.parse(value)
      if (item.id !== id) throw new Error('Invalid synced note ID.')
      sanitizeSyncNoteContent(item.content)
      return
    }
    case 'image':
      z.uuid().parse(id)
      if (value !== null) imageMetadata.parse(value)
      return
    case 'mock': {
      segment.parse(id)
      if (value !== null && mock.parse(value).definition.slug !== id)
        throw new Error('Invalid synced mock project.')
      return
    }
    case 'tool':
      toolRecordSchema.shape.id.parse(id)
      if (value !== null) tools.parse(value)
      return
    case 'settings':
      if (value !== null) settings.parse(value)
      return
    case 'playground':
      if (value !== null) playgroundSyncSchema.parse(value)
      return
    default:
      throw new Error('Unsupported Drive sync record.')
  }
}
export async function writeValue(
  db: Database,
  key: string,
  value: SyncChange['value'],
  images: Map<string, NoteImage>,
) {
  const [kind, id = ''] = key.split(':')
  if (kind === 'note') {
    if (value === null) {
      await db.notes.delete(id)
      return
    }
    const { content, ...item } = note.parse(value)
    const previous = await db.notes.get(id)
    await db.notes.put({
      ...item,
      content: sanitizeSyncNoteContent(content),
      revision: (previous?.revision ?? 0) + 1,
    })
  } else if (kind === 'image') {
    if (value === null) await db.noteImages.delete(id)
    else if (images.has(id)) await db.noteImages.put(images.get(id)!)
  } else if (kind === 'mock') {
    if (value === null) {
      await db.mockData.delete(id)
      await db.mockProjects.delete(id)
      return
    }
    const item = mock.parse(value)
    await db.mockProjects.put({ slug: id, value: item.definition })
    if (item.rows) await db.mockData.put({ slug: id, rows: item.rows })
    else await db.mockData.delete(id)
  } else if (kind === 'tool') {
    const toolId = toolRecordSchema.shape.id.parse(id)
    const previous = (await db.toolStates.get(toolId))?.value
    if (value === null) {
      if (
        !previous ||
        (!previous.input &&
          !previous.secondary &&
          !previous.replacement &&
          !previous.pattern)
      )
        await db.toolStates.delete(toolId)
      else
        await db.toolStates.put({
          id: toolId,
          value: {
            ...previous,
            mode: '',
            flags: 'g',
            urlSafe: false,
            zones: '',
            savedPatterns: [],
          },
        })
    } else
      await db.toolStates.put({
        id: toolId,
        value: {
          input: '',
          secondary: '',
          replacement: '',
          pattern: '',
          ...previous,
          ...tools.parse(value),
        },
      })
  } else if (kind === 'playground') {
    const previous = (await db.playground.get('workspace'))?.value
    if (value === null) {
      if (previous)
        await db.playground.put({
          id: 'workspace',
          value: {
            ...previous,
            requests: [],
            folders: [],
            tabs: [],
            active: '',
          },
        })
    } else
      await db.playground.put({
        id: 'workspace',
        value: overlayPlayground(playgroundSyncSchema.parse(value), previous),
      })
  } else if (kind === 'settings') {
    const proxyUrl =
      (await db.settings.get('preferences'))?.value.proxyUrl || ''
    if (value === null) {
      if (!proxyUrl) await db.settings.delete('preferences')
      else
        await db.settings.put({
          id: 'preferences',
          value: {
            theme: 'system',
            fontSize: 14,
            tabSize: 2,
            wordWrap: true,
            proxyUrl,
          },
        })
    } else
      await db.settings.put({
        id: 'preferences',
        value: { ...settings.parse(value), proxyUrl },
      })
  }
}
export function sameEntry(current: Values, before: Values, key: string) {
  return equal(current.get(key) ?? null, before.get(key) ?? null)
}

export async function exportSyncData() {
  const db = getDatabase()
  const { values, images } = await db.transaction('r', dataTables(db), () =>
    snapshot(db),
  )
  const parts = ['{"format":"devdeck-drive-export","version":1,"records":[']
  let separator = ''
  for (const [key, value] of values) {
    const image = key.startsWith('image:')
      ? images.get(key.slice(6))
      : undefined
    const data = image
      ? await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1]!)
          reader.onerror = () =>
            reject(new Error('A local image could not be exported.'))
          reader.readAsDataURL(image.blob)
        })
      : undefined
    parts.push(
      separator,
      JSON.stringify({
        key,
        value,
        ...(data !== undefined ? { base64: data } : {}),
      }),
    )
    separator = ','
  }
  parts.push(']}')
  return new Blob(parts, { type: 'application/json' })
}
