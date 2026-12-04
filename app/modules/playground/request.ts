import {
  requestSchema,
  type RequestDraft,
  type Pair,
  type PlaygroundState,
} from '../../../shared/playground'

export function makeRequest(
  overrides: Partial<RequestDraft> = {},
): RequestDraft {
  return {
    id: crypto.randomUUID(),
    name: 'Untitled request',
    folderId: null,
    method: 'GET',
    url: '',
    query: [],
    headers: [],
    bodyType: 'none',
    body: '',
    fields: [],
    assertions: [],
    auth: {
      type: 'none',
      token: '',
      username: '',
      password: '',
      key: '',
      value: '',
      location: 'header',
    },
    ...overrides,
  }
}

export function newWorkspace(): PlaygroundState {
  const request = makeRequest()
  return {
    requests: [request],
    folders: [],
    tabs: [request.id],
    active: request.id,
    environment: 'dev',
    variables: { dev: [], staging: [], prod: [] },
    history: [],
  }
}

export function httpUrl(value: string) {
  const url = new URL(value)
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password
  ) {
    throw new Error('Enter an HTTP or HTTPS URL without credentials.')
  }
  url.hash = ''
  return url
}
export function buildRequest(input: RequestDraft, variables: Pair[]) {
  const draft = requestSchema.parse(input)
  const values = new Map(
    variables
      .filter((row) => row.enabled && row.key)
      .map((row) => [row.key, row.value]),
  )
  const resolve = (value: string) =>
    value.replace(/{{\s*([^{}]+?)\s*}}/g, (_, key: string) => {
      if (!values.has(key))
        throw new Error(`Define the environment variable "${key}".`)
      return values.get(key)!
    })
  const url = httpUrl(resolve(draft.url.trim()))
  const headers = new Headers()
  for (const row of draft.query)
    if (row.enabled && row.key)
      url.searchParams.append(resolve(row.key), resolve(row.value))
  for (const row of draft.headers)
    if (row.enabled && row.key)
      headers.append(resolve(row.key), resolve(row.value))
  const auth = draft.auth
  if (auth.type === 'bearer')
    headers.set('Authorization', 'Bearer ' + resolve(auth.token))
  if (auth.type === 'basic') {
    const bytes = new TextEncoder().encode(
      resolve(auth.username) + ':' + resolve(auth.password),
    )
    if (bytes.length > 8192) throw new Error('Basic credentials are too long.')
    headers.set('Authorization', 'Basic ' + btoa(String.fromCharCode(...bytes)))
  }
  if (auth.type === 'api-key') {
    if (auth.location === 'query')
      url.searchParams.set(resolve(auth.key), resolve(auth.value))
    else headers.set(resolve(auth.key), resolve(auth.value))
  }
  let body: BodyInit | undefined
  if (!['GET', 'HEAD'].includes(draft.method)) {
    if (draft.bodyType === 'json') {
      const json = resolve(draft.body)
      JSON.parse(json)
      body = json
      if (!headers.has('content-type'))
        headers.set('Content-Type', 'application/json')
    }
    if (draft.bodyType === 'raw') body = resolve(draft.body)
    if (draft.bodyType === 'urlencoded' || draft.bodyType === 'form-data') {
      const pairs = draft.fields
        .filter((row) => row.enabled && row.key)
        .map((row) => [resolve(row.key), resolve(row.value)] as const)
      if (draft.bodyType === 'urlencoded') {
        if (!headers.has('content-type'))
          headers.set(
            'Content-Type',
            'application/x-www-form-urlencoded;charset=UTF-8',
          )
        body = new URLSearchParams(pairs.map(([key, value]) => [key, value]))
      } else {
        const form = new FormData()
        for (const [key, value] of pairs) form.append(key, value)
        headers.delete('content-type')
        body = form
      }
    }
  }
  return { url: url.href, method: draft.method, headers, body }
}
export type BuiltRequest = ReturnType<typeof buildRequest>

export interface ResponseData {
  status: number
  statusText: string
  milliseconds: number
  bytes: number
  text: string
  headers: [string, string][]
  raw?: Blob
}

export async function readResponse(
  response: Response,
  started: number,
): Promise<ResponseData> {
  const reader = response.body?.getReader()
  const decoder = new TextDecoder()
  const chunks: string[] = []
  const raw: Uint8Array<ArrayBuffer>[] = []
  let bytes = 0
  if (reader) {
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > 5 * 1024 * 1024) {
          await reader.cancel()
          throw new Error('The response exceeded the 5 MB viewer limit.')
        }
        raw.push(value.slice())
        chunks.push(decoder.decode(value, { stream: true }))
      }
      chunks.push(decoder.decode())
    } finally {
      reader.releaseLock()
    }
  }
  return {
    status: response.status,
    statusText: response.statusText,
    milliseconds: Math.round(performance.now() - started),
    bytes,
    text: chunks.join(''),
    headers: [...response.headers],
    raw: new Blob(raw, {
      type: response.headers.get('content-type') ?? 'application/octet-stream',
    }),
  }
}

export function checkAssertions(
  assertions: RequestDraft['assertions'],
  result: ResponseData,
) {
  let parsed: unknown
  if (assertions.some((assertion) => assertion.type === 'json')) {
    try {
      parsed = JSON.parse(result.text)
    } catch {
      parsed = undefined
    }
  }
  return assertions.map((assertion) => {
    let pass: boolean
    if (assertion.type === 'status')
      pass =
        /^\d{3}$/.test(assertion.expected) &&
        result.status === Number(assertion.expected)
    else if (assertion.type === 'time')
      pass =
        assertion.expected.trim() !== '' &&
        result.milliseconds <= Number(assertion.expected)
    else {
      const path = assertion.path
        .replace(/^\$\.?/, '')
        .replace(/\[(\d+)\]/g, '.$1')
        .split('.')
        .filter(Boolean)
      const value = path.reduce<unknown>(
        (node, key) =>
          node && typeof node === 'object' && Object.hasOwn(node, key)
            ? (node as Record<string, unknown>)[key]
            : undefined,
        parsed,
      )
      try {
        pass =
          value !== undefined &&
          JSON.stringify(value) ===
            JSON.stringify(JSON.parse(assertion.expected))
      } catch {
        pass = typeof value === 'string' && value === assertion.expected
      }
    }
    return { ...assertion, pass }
  })
}
