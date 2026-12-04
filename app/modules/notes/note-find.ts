import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

type Match = { from: number; to: number }
type FindState = {
  query: string
  matchCase: boolean
  index: number
  matches: Match[]
  decorations: DecorationSet
}
export type FindUpdate = {
  query?: string
  matchCase?: boolean
  step?: number
  after?: number
}

export const noteFindKey = new PluginKey<FindState>('noteFind')

function findMatches(doc: Node, query: string, matchCase: boolean) {
  const matches: Match[] = []
  if (!query) return matches
  const pattern = new RegExp(
    query.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'),
    matchCase ? 'gu' : 'giu',
  )
  doc.descendants((node, position) => {
    if (!node.isTextblock) return
    let text = ''
    let start = 0
    function collect() {
      for (const match of text.matchAll(pattern)) {
        const from = position + 1 + start + match.index
        matches.push({ from, to: from + match[0].length })
      }
      text = ''
    }
    node.forEach((child, offset) => {
      if (child.isText) {
        if (!text) start = offset
        text += child.text ?? ''
      } else collect()
    })
    collect()
    return false
  })
  return matches
}

export const NoteFind = Extension.create({
  name: 'noteFind',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: noteFindKey,
        state: {
          init: () => ({
            query: '',
            matchCase: false,
            index: 0,
            matches: [],
            decorations: DecorationSet.empty,
          }),
          apply(transaction, previous) {
            const update = transaction.getMeta(noteFindKey) as
              FindUpdate | undefined
            if (!update && (!transaction.docChanged || !previous.query))
              return previous
            const query = update?.query ?? previous.query
            const matchCase = update?.matchCase ?? previous.matchCase
            const criteriaChanged =
              query !== previous.query || matchCase !== previous.matchCase
            const matches =
              criteriaChanged || transaction.docChanged
                ? findMatches(transaction.doc, query, matchCase)
                : previous.matches
            const after = update?.after
            const current =
              after === undefined
                ? criteriaChanged
                  ? 0
                  : previous.index
                : Math.max(
                    0,
                    matches.findIndex(({ from }) => from >= after),
                  )
            const index = matches.length
              ? (Math.min(current, matches.length - 1) +
                  (update?.step ?? 0) +
                  matches.length) %
                matches.length
              : 0
            const decorations = DecorationSet.create(
              transaction.doc,
              matches.map(({ from, to }, matchIndex) =>
                Decoration.inline(from, to, {
                  class:
                    matchIndex === index
                      ? 'note-find-match note-find-current'
                      : 'note-find-match',
                }),
              ),
            )
            return { query, matchCase, index, matches, decorations }
          },
        },
        props: {
          decorations(state) {
            return noteFindKey.getState(state)?.decorations
          },
        },
      }),
    ]
  },
})
