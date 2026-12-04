import type { JSONContent } from '@tiptap/core'
import { z } from 'zod'

const markSchema = z.looseObject({
  type: z.string(),
  attrs: z.record(z.string(), z.unknown()).nullish(),
})
const nodeSchema = z.looseObject({
  type: z.string(),
  content: z.array(z.unknown()).optional(),
  marks: z.array(markSchema).optional(),
})
const allowedProtocols = new Set([
  'http:',
  'https:',
  'mailto:',
  'tel:',
  'sms:',
  'ftp:',
  'ftps:',
])

function safeLink(href: unknown): boolean {
  if (typeof href !== 'string' || !href.trim() || href.includes('\\'))
    return false
  try {
    return allowedProtocols.has(
      new URL(href, 'https://devdeck.invalid').protocol,
    )
  } catch {
    return false
  }
}

export function sanitizeSyncNoteContent(value: unknown): JSONContent {
  const root = nodeSchema.parse(value)
  if (root.type !== 'doc') throw new Error('Invalid synced note document.')
  const pending = [root]
  for (const node of pending) {
    if (node.marks) {
      node.marks = node.marks.filter(
        (mark) => mark.type !== 'link' || safeLink(mark.attrs?.href),
      )
      if (!node.marks.length) delete node.marks
    }
    if (node.content) {
      const children = node.content.map((child) => nodeSchema.parse(child))
      node.content = children
      for (const child of children) pending.push(child)
    }
  }
  return root as JSONContent
}
