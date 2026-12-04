import MiniSearch from 'minisearch'
import { documentText, type Note } from './notes'

export function createNoteIndex() {
  const index = new MiniSearch({
    fields: ['title', 'text', 'tags'],
    storeFields: ['title', 'text', 'tags'],
  })
  return {
    update(row: Note) {
      if (index.has(row.id)) index.discard(row.id)
      if (row.kind === 'note' && row.deletedAt === null)
        index.add({
          id: row.id,
          title: row.title,
          text: documentText(row.content),
          tags: row.tags.join(' '),
        })
    },
    remove(id: string) {
      if (index.has(id)) index.discard(id)
    },
    search(query: string) {
      return index
        .search(query, { prefix: true, boost: { title: 3, tags: 2 } })
        .slice(0, 30)
        .map((result) => {
          const source: string = result.text || result.tags
          const terms = result.queryTerms.filter(Boolean)
          const match = terms
            .map((term) => source.toLowerCase().indexOf(term.toLowerCase()))
            .filter((index) => index >= 0)
          const start = match.length ? Math.max(0, Math.min(...match) - 35) : 0
          return {
            id: result.id as string,
            title: result.title as string,
            snippet: source.slice(start, start + 160),
            terms,
          }
        })
    },
  }
}
export type NoteMatch = ReturnType<
  ReturnType<typeof createNoteIndex>['search']
>[number]
