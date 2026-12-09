import {
  changeSchema,
  changesSince,
  equal,
  headsOf,
  journalSchema,
  type SyncBase,
  type SyncChange,
} from '~~/shared/drive-sync'
import { getDatabase } from '~/utils/database'
import {
  dataTables,
  imageMetadata,
  sameEntry,
  snapshot,
  validateValue,
  writeValue,
} from './data'
import { imagePrefix, journalPrefix, type DriveClient } from './transport'
import { unusedImages, type Note, type NoteImage } from '~~/shared/notes'

export interface SyncState {
  id: 'workspace'
  account: string
  lastSync?: number
  base: Record<string, SyncBase>
  journals: Record<string, SyncChange[]>
  browserBase?: Record<string, SyncBase>
}
export interface Conflict {
  key: string
  versions: SyncChange[]
}
const maxJournal = 20 * 1024 * 1024
const maxImage = 20 * 1024 * 1024
const mutex = 'devdeck-google-drive'
export async function locked<T>(task: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request(mutex, task) : task()
}

export async function syncDrive(
  client: DriveClient,
  account: string,
  signal: AbortSignal,
  canApply: () => boolean,
  db = getDatabase(),
  browserDb?: ReturnType<typeof getDatabase>,
) {
  const browser = browserDb
    ? await browserDb.transaction('r', dataTables(browserDb), () =>
        snapshot(browserDb),
      )
    : undefined
  // Capture the connection and workspace together so a local clear in a
  // different tab cannot be misinterpreted as a collection of cloud deletes.
  const { state, original } = await db.transaction(
    'r',
    [...dataTables(db), db.driveSync],
    async () => {
      const state = await db.driveSync.get('workspace')
      if (state?.account !== account)
        throw new Error(
          'This browser workspace disconnected from Google Drive.',
        )
      return { state, original: await snapshot(db) }
    },
  )
  const files = await client.list()
  const journalFiles = files.filter((file) =>
    file.name.startsWith(journalPrefix),
  )
  if (!journalFiles.length && Object.keys(state.journals).length)
    throw new Error(
      'DevDeck sync data was removed from Google Drive. Your local data has been kept.',
    )
  const knownImages = new Map(
    files
      .filter((file) => file.name.startsWith(imagePrefix))
      .map((file) => [file.name.slice(imagePrefix.length), file]),
  )
  for (const file of journalFiles) {
    if (Object.hasOwn(state.journals, file.id)) continue
    const journal = journalSchema.parse(
      JSON.parse(await (await client.download(file, maxJournal)).text()),
    )
    journal.changes.forEach((change) =>
      validateValue(change.key, change.value),
    )
    state.journals[file.id] = journal.changes
  }
  const outgoing = changesSince(original.values, state.base, () =>
    crypto.randomUUID(),
  ).filter(
    (change) => !change.key.startsWith('image:') || change.value !== null,
  )
  const browserChanges = browser
    ? changesSince(browser.values, state.browserBase ?? {}, () =>
        crypto.randomUUID(),
      ).filter((change) => change.value !== null)
    : []
  const changes = [...outgoing, ...browserChanges]
  for (const change of changes) {
    validateValue(change.key, change.value)
    if (!change.key.startsWith('image:') || change.value === null) continue
    const id = change.key.slice(6)
    const image = original.images.get(id) ?? browser?.images.get(id)
    if (!knownImages.has(id) && image)
      knownImages.set(id, await client.upload(imagePrefix + id, image.blob))
  }
  // One append-only journal per batch. Retrying an interrupted publish can leave
  // equivalent versions, which are collapsed when detecting conflicts.
  let batch: SyncChange[] = []
  async function uploadBatch() {
    if (!batch.length) return
    const blob = new Blob([JSON.stringify({ version: 1, changes: batch })], {
      type: 'application/json',
    })
    if (blob.size > maxJournal)
      throw new Error('A workspace record is too large to sync.')
    const file = await client.upload(
      journalPrefix + crypto.randomUUID(),
      blob,
    )
    state.journals[file.id] = batch
    batch = []
  }
  let bytes = 0
  for (const change of changes) {
    const size = new TextEncoder().encode(JSON.stringify(change)).length + 1
    if (batch.length >= 250 || bytes + size > maxJournal - 1024) {
      await uploadBatch()
      bytes = 0
    }
    batch.push(changeSchema.parse(change))
    bytes += size
  }
  await uploadBatch()
  const byKey = headsOf(Object.values(state.journals).flat())
  const imageDownloads = new Map<string, NoteImage>()
  const updates = new Map<string, SyncChange['value']>()
  const conflicts: Conflict[] = []
  const docs: Note['content'][] = []
  for (const [key, heads] of byKey) {
    if (!key.startsWith('note:')) continue
    for (const { value } of heads) {
      if (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        value.content
      )
        docs.push(value.content as Note['content'])
    }
  }
  const orphanImages = new Set(unusedImages([...knownImages.keys()], docs))
  const noteCopies = new Map<
    string,
    { id: string; value: SyncChange['value'] }
  >()
  for (const [key, heads] of byKey) {
    const distinct = heads.filter(
      (item, index) =>
        heads.findIndex((other) => equal(other.value, item.value)) === index,
    )
    // Prefer a recoverable edit over a concurrent deletion.
    const winner = distinct.find((item) => item.value !== null) || distinct[0]
    if (!winner) continue
    if (distinct.length > 1) {
      conflicts.push({ key, versions: distinct })
      for (const variant of distinct) {
        if (
          variant === winner ||
          !key.startsWith('note:') ||
          !variant.value ||
          typeof variant.value !== 'object' ||
          Array.isArray(variant.value) ||
          variant.value.kind !== 'note'
        )
          continue
        const hex = Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              'SHA-256',
              new TextEncoder().encode('conflict:' + variant.id),
            ),
          ),
          (byte) => byte.toString(16).padStart(2, '0'),
        ).join('')
        const id =
          hex.slice(0, 8) +
          '-' +
          hex.slice(8, 12) +
          '-4' +
          hex.slice(13, 16) +
          '-8' +
          hex.slice(17, 20) +
          '-' +
          hex.slice(20, 32)
        noteCopies.set(id, {
          id,
          value: {
            ...variant.value,
            id,
            parentId: null,
            deletedAt: null,
            trashRoot: null,
            title:
              String(variant.value.title).slice(0, 133) + ' (sync conflict)',
          },
        })
      }
    }
    const previous = state.base[key]
    const localValue = original.values.get(key) ?? null
    const missingImage =
      key.startsWith('image:') && localValue === null && winner.value !== null
    if (missingImage && orphanImages.has(key.slice(6))) continue
    const alreadyApplied =
      previous &&
      equal(
        previous.heads,
        heads.map((head) => head.id),
      ) &&
      equal(previous.value, localValue) &&
      !missingImage
    if (!alreadyApplied && !equal(localValue, winner.value)) {
      updates.set(key, winner.value)
      if (key.startsWith('image:') && winner.value !== null) {
        const id = key.slice(6)
        const meta = imageMetadata.parse(winner.value)
        const file = knownImages.get(id)
        if (!file)
          throw new Error('A synced image file is missing from Google Drive.')
        const blob = await client.download(file, maxImage)
        imageDownloads.set(id, {
          id,
          createdAt: meta.createdAt,
          blob: blob.slice(0, blob.size, meta.type),
        })
      }
    }
  }
  const sent = new Map(outgoing.map((change) => [change.key, change]))
  const changed = await db.transaction(
    'rw',
    [...dataTables(db), db.driveSync],
    async () => {
      signal.throwIfAborted()
      if ((await db.driveSync.get('workspace'))?.account !== account)
        throw new Error('This workspace disconnected during sync.')
      const current = await snapshot(db)
      let applied = false
      for (const [key, heads] of byKey) {
        if (!heads.length) continue
        if (!canApply() || !sameEntry(current.values, original.values, key)) {
          const sentChange = sent.get(key)
          if (sentChange)
            state.base[key] = {
              value: sentChange.value,
              heads: [sentChange.id],
            }
          continue
        }
        if (updates.has(key)) {
          await writeValue(db, key, updates.get(key)!, imageDownloads)
          applied = true
        }
        state.base[key] = {
          value: updates.get(key) ?? null,
          heads: heads.map((head) => head.id),
        }
        if (!updates.has(key))
          state.base[key]!.value = original.values.get(key) ?? null
      }
      if (canApply()) {
        for (const { id, value } of noteCopies.values()) {
          if (byKey.has('note:' + id) || current.values.has('note:' + id))
            continue
          await writeValue(db, 'note:' + id, value, imageDownloads)
          applied = true
        }
        if (applied) {
          const rows = await db.notes.toArray()
          const known = new Map(rows.map((row) => [row.id, row]))
          for (const row of rows) {
            if (row.deletedAt !== null || !row.parentId) continue
            const visited = new Set([row.id])
            let parentId: string | null = row.parentId
            while (parentId) {
              const parent = known.get(parentId)
              if (
                visited.has(parentId) ||
                parent?.kind !== 'folder' ||
                parent.deletedAt !== null
              ) {
                const detached = {
                  ...row,
                  parentId: null,
                  revision: row.revision + 1,
                }
                await db.notes.put(detached)
                known.set(row.id, detached)
                break
              }
              visited.add(parentId)
              parentId = parent.parentId
            }
          }
        }
      }
      // Preserve every variant in Drive even when it is absent from the local UI.
      // A changed record on the next sync explicitly supersedes observed variants.
      const materialized = await snapshot(db)
      for (const [key, base] of Object.entries(state.base)) {
        if (sameEntry(current.values, original.values, key))
          base.value = materialized.values.get(key) ?? null
      }
      signal.throwIfAborted()
      if (browserChanges.length) {
        state.browserBase ??= {}
        for (const change of browserChanges)
          state.browserBase[change.key] = {
            value: change.value,
            heads: [change.id],
          }
      }
      state.lastSync = Date.now()
      await db.driveSync.put(state)
      return applied
    },
  )
  return { conflicts, changed, lastSync: state.lastSync }
}
