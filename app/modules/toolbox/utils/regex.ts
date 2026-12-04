import type { ToolResult, ToolState } from './types'

const tokens: Record<string, string> = {
  '\\d': 'digit',
  '\\D': 'non-digit',
  '\\w': 'word character',
  '\\W': 'non-word character',
  '\\s': 'whitespace',
  '\\S': 'non-whitespace',
  '\\b': 'word boundary',
  '.': 'any character (except line breaks unless s is set)',
  '^': 'start anchor',
  $: 'end anchor',
  '+': 'one or more',
  '*': 'zero or more',
  '?': 'optional or modifier',
  '|': 'alternation',
  '(': 'group opens',
  ')': 'group ends',
}
const flagMeanings: Record<string, string> = {
  g: 'global',
  i: 'case-insensitive',
  m: 'multiline',
  s: 'dot matches line breaks',
  u: 'Unicode',
  v: 'Unicode sets',
  y: 'sticky',
  d: 'match indices',
}

export function explainRegex(pattern: string, flags: string) {
  const parts =
    pattern.match(/\\.|\[(?:\\.|[^\]\\])*\]|\{\d+(?:,\d*)?\}|./gu) ?? []
  const explained = parts.slice(0, 100).map((part) => {
    const meaning =
      tokens[part] ??
      (part.startsWith('[')
        ? 'character class'
        : part.startsWith('{')
          ? 'repetition count'
          : part.startsWith('\\')
            ? 'escape'
            : 'literal')
    return `${part} — ${meaning}`
  })
  if (flags)
    explained.push(
      `Flags — ${[...flags].map((value) => flagMeanings[value]).join(', ')}`,
    )
  return explained.join('\n')
}

export function runRegex(state: ToolState): ToolResult {
  if (state.pattern.length > 4000)
    throw new Error('Use a pattern of 4,000 characters or fewer.')
  if (!state.pattern) return { text: '', matches: [] }
  const regex = new RegExp(state.pattern, state.flags)
  const iterator = state.input.matchAll(
    new RegExp(regex.source, regex.global ? regex.flags : regex.flags + 'g'),
  )
  const matches: NonNullable<ToolResult['matches']> = []
  let matchLimitReached = false
  for (const match of iterator) {
    if (matches.length >= 2000) {
      matchLimitReached = true
      break
    }
    const start = match.index
    matches.push({
      start,
      end: start + match[0].length,
      value: match[0],
      groups: match.slice(1).map((group) => group ?? ''),
    })
    if (!regex.global) break
  }
  return {
    text:
      state.mode === 'Replace'
        ? state.input.replace(regex, state.replacement)
        : matches.map((match) => match.value).join('\n'),
    matches,
    matchLimitReached,
    explanation: explainRegex(state.pattern, state.flags),
  }
}
