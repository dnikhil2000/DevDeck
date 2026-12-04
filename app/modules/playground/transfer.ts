import {
  compressToEncodedURIComponent,
  decompressFromEncodedURIComponent,
} from 'lz-string'
import {
  methods,
  requestSchema,
  shareSchema,
  type Pair,
  type PlaygroundState,
  type RequestDraft,
} from '../../../shared/playground'
import { makeRequest, type BuiltRequest } from './request'

const pair = (key: string, value: string, enabled = true): Pair => ({
  key,
  value,
  enabled,
})
const shellQuote = (value: string) => "'" + value.replace(/'/g, "'\"'\"'") + "'"

export function shareRequest(request: RequestDraft, includeSecrets: boolean) {
  const draft = requestSchema.parse(request)
  draft.id = 'shared'
  draft.folderId = null
  if (!includeSecrets) {
    try {
      draft.url = new URL(draft.url).origin
    } catch {
      draft.url = ''
    }
    draft.name = 'Shared request'
    draft.query = draft.query.map((row) => pair(row.key, '', false))
    draft.headers = draft.headers.map((row) => pair(row.key, '', false))
    draft.fields = draft.fields.map((row) => pair(row.key, '', false))
    draft.body = ''
    draft.auth = makeRequest().auth
    draft.assertions = []
  }
  const payload = compressToEncodedURIComponent(
    JSON.stringify({ version: 1, request: draft }),
  )
  if (payload.length > 8000)
    throw new Error('This request is too large to fit in a shareable link.')
  return '#request=' + payload
}
export function readShare(hash: string) {
  if (!hash.startsWith('#request=')) return
  if (hash.length > 8009) throw new Error('This share link is too large.')
  const source = decompressFromEncodedURIComponent(hash.slice(9))
  if (!source) throw new Error('This share link is invalid.')
  return shareSchema.parse(JSON.parse(source)).request
}

function shellWords(source: string) {
  const words: string[] = []
  let token = ''
  let quote = ''
  let started = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!
    if (ch === '\\' && quote !== "'") {
      const next = source[++i]
      if (next === undefined)
        throw new Error('Incomplete escape in cURL command.')
      if (next !== '\n') {
        token += next
        started = true
      }
    } else if (quote) {
      if (ch === quote) quote = ''
      else token += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      started = true
    } else if (/\s/.test(ch)) {
      if (started) words.push(token)
      token = ''
      started = false
    } else {
      if (/[;&|<>]/.test(ch))
        throw new Error('Quote the URL and use a single cURL command.')
      token += ch
      started = true
    }
  }
  if (quote) throw new Error('Unclosed quote in cURL command.')
  if (started) words.push(token)
  return words
}

export function fromCurl(source: string) {
  const [command, ...args] = shellWords(source.replace(/\\\r?\n/g, ''))
  if (command !== 'curl' && command !== 'curl.exe')
    throw new Error('Paste a cURL command.')
  const request = makeRequest({ name: 'Imported cURL' })
  let explicitMethod = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--compressed' || arg === '--silent' || arg === '-s') continue
    const next = () => {
      const value = args[++i]
      if (value === undefined) throw new Error('Missing value after ' + arg)
      return value
    }
    if (arg === '-X' || arg === '--request') {
      const verb = next().toUpperCase()
      if (!methods.some((method) => verb === method))
        throw new Error('Unsupported HTTP method.')
      request.method = verb as RequestDraft['method']
      explicitMethod = true
    } else if (arg === '-H' || arg === '--header') {
      const value = next()
      const colon = value.indexOf(':')
      if (colon < 1) throw new Error('Headers must use “Name: value”.')
      request.headers.push(
        pair(value.slice(0, colon), value.slice(colon + 1).trim()),
      )
    } else if (arg === '-u' || arg === '--user') {
      const [username, ...password] = next().split(':')
      request.auth = {
        ...request.auth,
        type: 'basic',
        username: username ?? '',
        password: password.join(':'),
      }
    } else if (
      ['-d', '--data', '--data-raw', '--data-binary', '--json'].includes(arg)
    ) {
      const value = next()
      if (value.startsWith('@') && arg !== '--data-raw')
        throw new Error('File references cannot be imported.')
      if (request.bodyType !== 'none')
        throw new Error('Combine repeated cURL data options before importing.')
      request.body = value
      request.bodyType = arg === '--json' ? 'json' : 'raw'
      if (!explicitMethod) request.method = 'POST'
      if (
        arg !== '--json' &&
        !request.headers.some((row) => row.key.toLowerCase() === 'content-type')
      ) {
        request.headers.push(
          pair('Content-Type', 'application/x-www-form-urlencoded'),
        )
      }
    } else if (arg === '-F' || arg === '--form' || arg === '--form-string') {
      const value = next()
      const eq = value.indexOf('=')
      if (
        eq < 1 ||
        (arg !== '--form-string' && /^[@<]/.test(value.slice(eq + 1)))
      )
        throw new Error('Only text multipart values can be imported.')
      request.fields.push(pair(value.slice(0, eq), value.slice(eq + 1)))
      request.bodyType = 'form-data'
      if (!explicitMethod) request.method = 'POST'
    } else if (arg === '--url') request.url = next()
    else if (/^https?:\/\//i.test(arg) && !request.url) request.url = arg
    else throw new Error('Unsupported cURL argument: ' + arg)
  }
  if (!request.url) throw new Error('The cURL command does not specify a URL.')
  return requestSchema.parse(request)
}
export function snippet(
  request: BuiltRequest,
  format: 'curl' | 'fetch' | 'axios',
) {
  const headers = [...request.headers]
  const entries =
    request.body instanceof FormData ? [...request.body.entries()] : undefined
  const body =
    request.body instanceof URLSearchParams
      ? request.body.toString()
      : typeof request.body === 'string'
        ? request.body
        : undefined
  if (format === 'curl') {
    return [
      'curl',
      '-X ' + request.method,
      shellQuote(request.url),
      ...headers.map(([key, value]) => '-H ' + shellQuote(key + ': ' + value)),
      ...(entries ?? []).map(
        ([key, value]) =>
          '--form-string ' + shellQuote(key + '=' + String(value)),
      ),
      ...(body === undefined ? [] : ['--data-raw ' + shellQuote(body)]),
    ].join(' \\\n  ')
  }
  const json = (value: unknown) => JSON.stringify(value, null, 2)
  const setup = entries
    ? 'const body = new FormData()\n' +
      entries
        .map(([key, value]) => `body.append(${json(key)}, ${json(value)})\n`)
        .join('')
    : ''
  const bodyValue = entries
    ? 'body'
    : body === undefined
      ? undefined
      : json(body)
  if (format === 'fetch') {
    return (
      setup +
      `await fetch(${json(request.url)}, {\n  method: ${json(request.method)},\n  headers: ${json(headers)},${bodyValue === undefined ? '' : '\n  body: ' + bodyValue + ','}\n})`
    )
  }
  return `import axios from 'axios'\n\n${setup}await axios({\n  url: ${json(request.url)},\n  method: ${json(request.method)},\n  headers: ${json(Object.fromEntries(headers))},${bodyValue === undefined ? '' : '\n  data: ' + bodyValue + ','}\n})`
}

type JsonObject = Record<string, unknown>
const object = (value: unknown): JsonObject =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonObject)
    : {}
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const string = (value: unknown) => (typeof value === 'string' ? value : '')
function postmanPairs(value: unknown) {
  return array(value)
    .map(object)
    .map((row) =>
      pair(string(row.key), string(row.value), row.disabled !== true),
    )
}
function authFrom(
  value: unknown,
  fallback = makeRequest().auth,
): RequestDraft['auth'] {
  const auth = object(value)
  if (!auth.type) return fallback
  const fields = new Map(
    postmanPairs(auth[string(auth.type)]).map((row) => [row.key, row.value]),
  )
  const read = (name: string) => fields.get(name) ?? ''
  if (auth.type === 'bearer')
    return { ...fallback, type: 'bearer', token: read('token') }
  if (auth.type === 'basic')
    return {
      ...fallback,
      type: 'basic',
      username: read('username'),
      password: read('password'),
    }
  if (auth.type === 'apikey')
    return {
      ...fallback,
      type: 'api-key',
      key: read('key'),
      value: read('value'),
      location: read('in') === 'query' ? 'query' : 'header',
    }
  if (auth.type === 'noauth') return makeRequest().auth
  throw new Error(
    'Unsupported Postman authentication type: ' + string(auth.type),
  )
}
export function fromPostman(
  data: unknown,
): Pick<PlaygroundState, 'folders' | 'requests'> {
  const collection = object(data)
  if (!string(object(collection.info).schema).includes('/v2.1.0/'))
    throw new Error('Choose a Postman Collection v2.1 file.')
  const result: Pick<PlaygroundState, 'folders' | 'requests'> = {
    folders: [],
    requests: [],
  }
  function visit(
    items: unknown[],
    parentId: string | null,
    inherited: RequestDraft['auth'],
    depth: number,
  ) {
    if (depth > 30)
      throw new Error('The collection has more than 30 nested folder levels.')
    for (const item of items.map(object)) {
      const name = string(item.name).slice(0, 120)
      if (Array.isArray(item.item)) {
        const id = crypto.randomUUID()
        result.folders.push({ id, name, parentId })
        visit(item.item, id, authFrom(item.auth, inherited), depth + 1)
      } else {
        const entry = object(item.request)
        const body = object(entry.body)
        const url =
          typeof item.request === 'string'
            ? item.request
            : typeof entry.url === 'string'
              ? entry.url
              : string(object(entry.url).raw)
        const mode = string(body.mode)
        if (mode && !['raw', 'urlencoded', 'formdata'].includes(mode))
          throw new Error('Unsupported Postman body type: ' + mode)
        if (array(body.formdata).some((row) => object(row).type === 'file'))
          throw new Error('Postman file uploads cannot be imported.')
        const headers = postmanPairs(entry.header)
        const json =
          object(object(body.options).raw).language === 'json' ||
          headers.some(
            (row) =>
              row.key.toLowerCase() === 'content-type' &&
              row.value.includes('application/json'),
          )
        const rawQuery = postmanPairs(object(entry.url).query)
        const request = makeRequest({
          name: name || 'Imported request',
          folderId: parentId,
          url: rawQuery.length ? url.split('?')[0] : url,
          method: (entry.method ?? 'GET') as RequestDraft['method'],
          query: rawQuery,
          headers,
          auth: authFrom(entry.auth, inherited),
          bodyType:
            mode === 'formdata'
              ? 'form-data'
              : mode === 'urlencoded'
                ? 'urlencoded'
                : mode === 'raw'
                  ? json
                    ? 'json'
                    : 'raw'
                  : 'none',
          body: string(body.raw),
          fields: postmanPairs(body[mode]),
        })
        result.requests.push(requestSchema.parse(request))
      }
      if (result.requests.length > 500 || result.folders.length > 500)
        throw new Error('This collection exceeds the workspace limit.')
    }
  }
  visit(array(collection.item), null, authFrom(collection.auth), 0)
  return result
}
export function toPostman(workspace: PlaygroundState) {
  const pairs = (rows: Pair[]) =>
    rows.map(({ key, value, enabled }) => ({ key, value, disabled: !enabled }))
  const parameter = (key: string, value: string) => ({
    key,
    value,
    type: 'string',
  })
  const requestItem = (draft: RequestDraft) => {
    const auth = draft.auth
    const authByType = {
      none: { type: 'noauth' },
      bearer: { type: 'bearer', bearer: [parameter('token', auth.token)] },
      basic: {
        type: 'basic',
        basic: [
          parameter('username', auth.username),
          parameter('password', auth.password),
        ],
      },
      'api-key': {
        type: 'apikey',
        apikey: [
          parameter('key', auth.key),
          parameter('value', auth.value),
          parameter('in', auth.location),
        ],
      },
    }
    const mode =
      draft.bodyType === 'form-data'
        ? 'formdata'
        : draft.bodyType === 'urlencoded'
          ? 'urlencoded'
          : 'raw'
    const inlineQuery =
      draft.url.split('#')[0]?.split('?').slice(1).join('?') ?? ''
    const query = [...new URLSearchParams(inlineQuery)].map(([key, value]) =>
      pair(key, value),
    )
    return {
      name: draft.name,
      request: {
        method: draft.method,
        url: draft.query.length
          ? { raw: draft.url, query: pairs([...query, ...draft.query]) }
          : draft.url,
        header: pairs(draft.headers),
        auth: authByType[auth.type],
        body:
          draft.bodyType === 'none'
            ? undefined
            : {
                mode,
                [mode]: mode === 'raw' ? draft.body : pairs(draft.fields),
                options:
                  draft.bodyType === 'json'
                    ? { raw: { language: 'json' } }
                    : undefined,
              },
      },
    }
  }
  type Item = ReturnType<typeof requestItem> | { name: string; item: Item[] }
  function items(parentId: string | null, seen = new Set<string>()): Item[] {
    return [
      ...workspace.folders
        .filter(
          (folder) => folder.parentId === parentId && !seen.has(folder.id),
        )
        .map((folder) => ({
          name: folder.name,
          item: items(folder.id, new Set([...seen, folder.id])),
        })),
      ...workspace.requests
        .filter((request) => request.folderId === parentId)
        .map(requestItem),
    ]
  }
  return {
    info: {
      name: 'DevDeck',
      schema:
        'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: items(null),
  }
}
