import { getDatabase } from '~/utils/database'
import { metadata, unusedImages, type Note } from '~~/shared/notes'
export async function saveNotes(
  rows: Note[],
  expected = rows,
  db = getDatabase(),
) {
  return db.transaction('rw', db.notes, async () => {
    const saved = []
    const previousById = new Map(expected.map((row) => [row.id, row]))
    let treeChanged = false
    for (const row of rows) {
      const current = await db.notes.get(row.id)
      const previous = previousById.get(row.id)
      if (current?.revision !== previous?.revision)
        throw new Error(
          'This note changed in another tab. Your draft is preserved. Copy it before reloading.',
        )
      const item = {
        ...row,
        updatedAt: Date.now(),
        revision: (current?.revision ?? 0) + 1,
      }
      metadata.parse(item)
      treeChanged ||=
        !current ||
        current.parentId !== item.parentId ||
        current.deletedAt !== item.deletedAt
      saved.push(item)
    }
    if (treeChanged) {
      const live = new Map(
        (await db.notes.toArray()).map((row) => [row.id, row]),
      )
      for (const row of saved) live.set(row.id, row)
      const checked = new Set<string>()
      for (const row of live.values()) {
        if (row.deletedAt !== null) continue
        const path = new Set<string>()
        let parent: Note | undefined = row
        while (parent && !checked.has(parent.id)) {
          if (path.has(parent.id))
            throw new Error('A folder cannot contain itself.')
          path.add(parent.id)
          const parentId: string | null = parent.parentId
          if (!parentId) break
          parent = live.get(parentId)
          if (
            !parent ||
            parent.kind !== 'folder' ||
            parent.deletedAt !== null
          )
            throw new Error(
              'The parent folder changed in another tab. Try the action again.',
            )
        }
        for (const id of path) checked.add(id)
      }
    }
    await db.notes.bulkPut(saved)
    return saved
  })
}
export function noteDraftPrefix(db: ReturnType<typeof getDatabase>) {
  return db.name === 'DevDeck'
    ? 'devdeck.notes.draft.'
    : 'devdeck.notes.draft-' + db.name + '.'
}

export async function cleanNoteImages() {
  const db = getDatabase()
  return db.transaction('rw', db.notes, db.noteImages, async () => {
    const drafts = Object.keys(localStorage)
      .filter((key) => key.startsWith(noteDraftPrefix(db)))
      .flatMap((key) => {
        try {
          return [
            JSON.parse(localStorage.getItem(key) || '{}').content,
          ].filter(Boolean)
        } catch {
          return []
        }
      })
    const candidates = await db.noteImages
      .where('createdAt')
      .below(Date.now() - 60_000)
      .primaryKeys()
    const unused = unusedImages(candidates, [
      ...(await db.notes.toArray()).map((note) => note.content),
      ...drafts,
    ])
    await db.noteImages.bulkDelete(unused)
    return unused.length
  })
}
