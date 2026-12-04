import type { ToolResult, ToolState, TreeRow } from './types'

export async function parseJson(input: string) {
  const source = input.replace(/^\uFEFF/, '')
  try {
    return JSON.parse(source) as unknown
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid JSON'
    if (/line \d+ column \d+/i.test(message)) throw error

    const position = /position (\d+)/i.exec(message)?.[1]
    let offset = position === undefined ? undefined : Number(position)
    if (offset === undefined) {
      const { jsonLanguage } = await import('@codemirror/lang-json')
      jsonLanguage.parser.parse(source).iterate({
        enter(node) {
          if (node.type.isError && offset === undefined) offset = node.from
        },
      })
    }
    const prefix = source.slice(0, offset ?? source.length)
    const lines = prefix.split(/\r\n|\r|\n/)
    const column = (lines.at(-1)?.length ?? 0) + 1
    throw new Error(`Line ${lines.length}, column ${column}. ${message}`, {
      cause: error,
    })
  }
}

function stringifySorted(value: unknown, depth = 0): string {
  const indent = '  '.repeat(depth)
  const nested = indent + '  '
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return value.length
      ? `[\n${nested}${value.map((item) => stringifySorted(item, depth + 1)).join(',\n' + nested)}\n${indent}]`
      : '[]'
  }
  const keys = Object.keys(value).sort()
  const record = value as Record<string, unknown>
  return keys.length
    ? `{\n${nested}${keys.map((key) => JSON.stringify(key) + ': ' + stringifySorted(record[key], depth + 1)).join(',\n' + nested)}\n${indent}}`
    : '{}'
}

export function flattenTree(value: unknown): TreeRow[] {
  const rows: TreeRow[] = []
  function visit(node: unknown, key: string, depth: number) {
    const object = node !== null && typeof node === 'object'
    const children = object ? Object.entries(node) : []
    const row: TreeRow = {
      id: rows.length,
      depth,
      key,
      preview: Array.isArray(node)
        ? `[${children.length}]`
        : object
          ? `{${children.length}}`
          : JSON.stringify(node).slice(0, 180),
      end: rows.length + 1,
    }
    rows.push(row)
    for (const [name, child] of children) visit(child, name, depth + 1)
    row.end = rows.length
  }
  visit(value, 'root', 0)
  return rows
}

export async function runJson(state: ToolState): Promise<ToolResult> {
  const value = await parseJson(state.input)
  switch (state.mode) {
    case 'Validate':
      return { text: 'Valid JSON' }
    case 'Minify':
      return { text: JSON.stringify(value) }
    case 'Tree':
      return { text: JSON.stringify(value, null, 2), tree: flattenTree(value) }
    case 'Sort keys':
      return { text: stringifySorted(value) }
    case 'YAML': {
      const { stringify } = await import('yaml')
      return { text: stringify(value) }
    }
    case 'CSV': {
      const { default: Papa } = await import('papaparse')
      if (
        !Array.isArray(value) ||
        !value.every(
          (row) =>
            row !== null && !Array.isArray(row) && typeof row === 'object',
        )
      ) {
        throw new Error('CSV conversion requires a JSON array of objects.')
      }
      const columns = [...new Set(value.flatMap((row) => Object.keys(row)))]
      const data = value.map((row) =>
        columns.map((key) => {
          const item = Object.hasOwn(row, key) ? row[key] : undefined
          return item !== null && typeof item === 'object'
            ? JSON.stringify(item)
            : item
        }),
      )
      return {
        text: Papa.unparse({ fields: columns, data }, { escapeFormulae: true }),
      }
    }
    default:
      return { text: JSON.stringify(value, null, 2) }
  }
}
