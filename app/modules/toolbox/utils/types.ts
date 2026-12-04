import type { WorkspaceToolSlug } from '../catalog'

export interface ToolState {
  input: string
  secondary: string
  mode: string
  pattern: string
  flags: string
  replacement: string
  urlSafe: boolean
  zones: string
  savedPatterns: { pattern: string; flags: string }[]
}

export interface TreeRow {
  id: number
  depth: number
  key: string
  preview: string
  end: number
}

export interface ToolResult {
  text: string
  tree?: TreeRow[]
  expired?: boolean
  matches?: { start: number; end: number; value: string; groups: string[] }[]
  matchLimitReached?: boolean
  explanation?: string
  decoded?: Uint8Array<ArrayBuffer>
}
export interface ToolJob {
  slug: WorkspaceToolSlug
  state: ToolState
  file?: ArrayBuffer
  secret?: string
}

export const toolModes: Partial<Record<WorkspaceToolSlug, string[]>> = {
  'json-formatter': [
    'Format',
    'Minify',
    'Validate',
    'Sort keys',
    'Tree',
    'YAML',
    'CSV',
  ],
  'jwt-decoder': ['Decode', 'Verify with HS256', 'Encode with HS256'],
  base64: ['Encode text', 'Decode text', 'Encode file', 'Decode to file'],
  'regex-tester': ['Match', 'Replace'],
  'timestamp-converter': ['Auto', 'Seconds', 'Milliseconds', 'ISO date'],
  'url-encoder': ['Encode', 'Decode'],
  'hash-generator': ['SHA-256', 'SHA-512', 'SHA-1'],
  'text-diff': ['Unified diff'],
}

export function initialState(slug: WorkspaceToolSlug, input = ''): ToolState {
  return {
    input,
    secondary: '',
    mode: toolModes[slug]?.[0] ?? '',
    pattern: '',
    flags: 'g',
    replacement: '',
    urlSafe: false,
    zones: 'UTC, America/New_York, Europe/London, Asia/Kolkata',
    savedPatterns: [],
  }
}
