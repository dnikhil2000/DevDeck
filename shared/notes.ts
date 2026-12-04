import { z } from 'zod'
import type { JSONContent } from '@tiptap/core'

export const metadata = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(150),
  kind: z.enum(['note', 'folder']),
  parentId: z.uuid().nullable(),
  tags: z.array(z.string()),
  pinned: z.boolean(),
  icon: z.string(),
  color: z.string(),
  order: z.number().int(),
  createdAt: z.number(),
  updatedAt: z.number(),
  deletedAt: z.number().nullable(),
  trashRoot: z.string().nullable(),
  revision: z.number().int(),
})
export type Note = z.infer<typeof metadata> & { content: JSONContent }
export interface NoteImage {
  id: string
  blob: Blob
  createdAt: number
}
export const emptyDoc = (): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph' }],
})

export function descendants(rows: Note[], id: string) {
  const found = new Set([id])
  const children = Map.groupBy(rows, (row) => row.parentId)
  for (const parent of found)
    for (const child of children.get(parent) || []) found.add(child.id)
  return found
}

export function moveNote(
  rows: Note[],
  id: string,
  parentId: string | null,
  before?: string,
) {
  const item = rows.find((row) => row.id === id && row.deletedAt === null)
  if (
    !item ||
    (parentId &&
      (!rows.some(
        (row) =>
          row.id === parentId &&
          row.kind === 'folder' &&
          row.deletedAt === null,
      ) ||
        descendants(rows, id).has(parentId)))
  )
    return []
  if (before === id) return []
  const siblings = rows
    .filter(
      (row) =>
        row.id !== id && row.parentId === parentId && row.deletedAt === null,
    )
    .sort((a, b) => a.order - b.order)
  const index = siblings.findIndex((row) => row.id === before)
  siblings.splice(index < 0 ? siblings.length : index, 0, { ...item, parentId })
  return siblings
    .map((row, order) => ({ ...row, order }))
    .filter(
      (row) =>
        row.id === id ||
        rows.find((original) => original.id === row.id)?.order !== row.order,
    )
}

export function trashNotes(rows: Note[], id: string, date: number | null) {
  if (date !== null) {
    const subtree = descendants(rows, id)
    return rows
      .filter((row) => subtree.has(row.id) && row.deletedAt === null)
      .map((row) => ({ ...row, deletedAt: date, trashRoot: id }))
  }
  const parent = rows.find((row) => row.id === id)?.parentId
  const parentAvailable = rows.some(
    (row) => row.id === parent && row.deletedAt === null,
  )
  return rows
    .filter((row) => row.trashRoot === id)
    .map((row) => ({
      ...row,
      deletedAt: null,
      trashRoot: null,
      parentId: row.id === id && !parentAvailable ? null : row.parentId,
    }))
}
export function documentText(node: JSONContent): string {
  if (node.text !== undefined) return node.text
  if (node.type === 'hardBreak') return '\n'
  const inline =
    node.type === 'paragraph' ||
    node.type === 'heading' ||
    node.type === 'codeBlock' ||
    node.type === 'detailsSummary'
  return (node.content || []).map(documentText).join(inline ? '' : '\n')
}
export function noteLinks(text: string) {
  return [...text.matchAll(/\[\[([^\][\n]+)\]\]/g)]
    .map((match) => match[1]!.trim())
    .filter(Boolean)
}
export function unusedImages(ids: string[], docs: JSONContent[]) {
  const used = new Set<string>()
  const pending = [...docs]
  for (const node of pending) {
    if (node.type === 'noteImage' && typeof node.attrs?.imageId === 'string')
      used.add(node.attrs.imageId)
    if (node.content) for (const child of node.content) pending.push(child)
  }
  return ids.filter((id) => !used.has(id))
}
