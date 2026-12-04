import { describe, expect, it } from 'vitest'
import {
  emptyDoc,
  moveNote,
  noteLinks,
  trashNotes,
  unusedImages,
  type Note,
} from '../shared/notes'
import { createNoteIndex } from '../shared/note-search'
function row(
  id: string,
  kind: Note['kind'] = 'note',
  parentId: string | null = null,
  order = 0,
): Note {
  return {
    id,
    kind,
    parentId,
    order,
    title: id,
    tags: [],
    icon: '',
    color: '',
    pinned: false,
    createdAt: 0,
    updatedAt: 0,
    revision: 1,
    deletedAt: null,
    trashRoot: null,
    content: emptyDoc(),
  }
}
describe('notes', () => {
  it('moves and reorders without permitting cycles', () => {
    const rows = [
      row('a', 'folder'),
      row('b', 'folder', 'a'),
      row('n', 'note', 'a', 1),
      row('m', 'note', null, 1),
    ]
    expect(moveNote(rows, 'a', 'b')).toEqual([])
    expect(moveNote(rows, 'a', 'a')).toEqual([])
    expect(
      moveNote(rows, 'n', null, 'a').map((item) => [
        item.id,
        item.parentId,
        item.order,
      ]),
    ).toEqual([
      ['n', null, 0],
      ['a', null, 1],
      ['m', null, 2],
    ])
  })
  it('restores only items moved to Trash together', () => {
    const parent = row('a', 'folder')
    const child = row('b', 'note', 'a')
    const deleted = { ...row('c', 'note', 'a'), deletedAt: 3, trashRoot: 'c' }
    const changes = trashNotes([parent, child, deleted], 'a', 5)
    expect(changes.map((note) => note.id)).toEqual(['a', 'b'])
    expect(
      trashNotes([...changes, deleted], 'a', null).map(
        (note) => note.deletedAt,
      ),
    ).toEqual([null, null])
    expect(
      trashNotes([{ ...child, deletedAt: 5, trashRoot: 'b' }], 'b', null)[0]
        ?.parentId,
    ).toBeNull()
  })
  it('indexes titles, text and tags, and replaces or discards changed notes', () => {
    const index = createNoteIndex()
    const note = {
      ...row('Compiler'),
      tags: ['systems'],
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Parses tokens' }],
          },
        ],
      },
    }
    index.update(note)
    for (const query of ['comp', 'tokens', 'systems'])
      expect(index.search(query)[0]?.id).toBe('Compiler')
    index.update({ ...note, tags: [], content: emptyDoc() })
    expect(index.search('tokens')).toEqual([])
    index.update({ ...note, deletedAt: 2 })
    expect(index.search('compiler')).toEqual([])
  })
  it('keeps images referenced within nested document nodes and parses wiki links', () => {
    expect(
      unusedImages(
        ['one', 'two'],
        [
          {
            type: 'doc',
            content: [
              {
                type: 'callout',
                content: [{ type: 'noteImage', attrs: { imageId: 'one' } }],
              },
            ],
          },
        ],
      ),
    ).toEqual(['two'])
    expect(noteLinks('[[ One ]] [[Two words]] [[]] [[broken')).toEqual([
      'One',
      'Two words',
    ])
  })
})
