import { describe, expect, it } from 'vitest'
import {
  buildRequest,
  checkAssertions,
  makeRequest,
  newWorkspace,
  readResponse,
} from '../app/modules/playground/request'
import {
  fromCurl,
  fromPostman,
  readShare,
  shareRequest,
  snippet,
  toPostman,
} from '../app/modules/playground/transfer'
import {
  outboundHeaders,
  outboundUrl,
  publicAddress,
} from '../server/utils/proxy-target'

describe('API Playground', () => {
  it('substitutes variables throughout requests and preserves duplicate enabled query parameters', () => {
    const draft = makeRequest({
      method: 'POST',
      url: '{{origin}}/items',
      bodyType: 'json',
      body: '{"id":"{{id}}"}',
      query: [
        { key: 'q', value: '{{id}}', enabled: true },
        { key: 'q', value: 'second', enabled: true },
        { key: 'off', value: 'no', enabled: false },
      ],
      headers: [{ key: 'x-id', value: '{{id}}', enabled: true }],
    })
    draft.auth = { ...draft.auth, type: 'bearer', token: '{{key}}' }
    const request = buildRequest(
      draft,
      Object.entries({
        origin: 'https://api.example.com',
        id: 'A 1',
        key: 'fake-token',
      }).map(([key, value]) => ({ key, value, enabled: true })),
    )
    expect(request.url).toBe('https://api.example.com/items?q=A+1&q=second')
    expect(request.body).toBe('{"id":"A 1"}')
    expect(request.headers.get('authorization')).toBe('Bearer fake-token')
    expect(request.headers.get('content-type')).toBe('application/json')
    expect(() => buildRequest(draft, [])).toThrow(
      'Define the environment variable',
    )
  })

  it('removes values, paths, authentication, and payloads from default sharing', () => {
    const request = makeRequest({
      url: 'https://example.com/path-secret?q=url-secret',
      name: 'label-secret',
      method: 'POST',
      bodyType: 'json',
      body: '{"key":"body-secret"}',
      headers: [
        { key: 'Authorization', value: 'header-secret', enabled: true },
      ],
    })
    request.auth = {
      ...request.auth,
      type: 'basic',
      username: 'user',
      password: 'password-secret',
    }
    const publicDraft = readShare(shareRequest(request, false))
    expect(JSON.stringify(publicDraft)).not.toContain('secret')
    expect(publicDraft).toMatchObject({
      url: 'https://example.com',
      method: 'POST',
      auth: { type: 'none' },
    })
    expect(readShare(shareRequest(request, true))?.auth.password).toBe(
      'password-secret',
    )
    expect(() => readShare('#request=broken')).toThrow()
  })

  it('round-trips a Postman collection and rejects cURL file access and shell syntax', () => {
    const draft = fromCurl(
      "curl -X POST 'https://example.com/items' -H 'Content-Type: application/json' --data-raw '{\"id\":1}'",
    )
    const workspace = newWorkspace()
    workspace.requests = [{ ...draft, folderId: 'collection-folder' }]
    workspace.folders = [
      { id: 'collection-folder', name: 'Items', parentId: null },
    ]
    const imported = fromPostman(toPostman(workspace))
    expect(imported.folders[0]?.name).toBe('Items')
    expect(imported.requests[0]).toMatchObject({
      method: 'POST',
      url: 'https://example.com/items',
      body: '{"id":1}',
    })
    expect(snippet(buildRequest(draft, []), 'fetch')).toContain('await fetch')
    expect(() =>
      fromCurl('curl https://example.com --data @secret.txt'),
    ).toThrow('File references')
    expect(() => fromCurl('curl https://example.com; echo fail')).toThrow(
      'single cURL',
    )
  })

  it('reads streamed bytes and checks status, duration, and JSON paths', async () => {
    const response = await readResponse(
      new Response('{"items":[{"id":4}]}', { status: 201 }),
      performance.now(),
    )
    expect(response.bytes).toBe(20)
    expect(
      checkAssertions(
        [
          { type: 'status', path: '', expected: '201' },
          { type: 'time', path: '', expected: '1000' },
          { type: 'json', path: '$.items[0].id', expected: '4' },
          { type: 'json', path: '$.missing', expected: 'null' },
        ],
        response,
      ).map((item) => item.pass),
    ).toEqual([true, true, true, false])
  })
})

describe('proxy guards', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '192.168.0.1',
    '169.254.169.254',
    '100.64.0.1',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    'fc00::42',
    '2001:db8::1',
    '2002:c0a8:1::1',
  ])('rejects nonpublic address %s', (address) => {
    expect(publicAddress(address)).toBe(false)
  })
  it('allows public addresses and rejects local names, same-origin targets and forbidden headers', () => {
    expect(publicAddress('8.8.8.8')).toBe(true)
    expect(publicAddress('2606:4700::1111')).toBe(true)
    expect(() =>
      outboundUrl('https://my-service.internal/x', 'devdeck.example'),
    ).toThrow()
    expect(() =>
      outboundUrl('https://example.com:9999/x', 'devdeck.example'),
    ).toThrow()
    expect(() =>
      outboundUrl('https://devdeck.example/api/proxy', 'devdeck.example'),
    ).toThrow()
    expect(
      outboundHeaders([
        ['host', 'attacker.invalid'],
        ['cookie', 'local'],
        ['x-forwarded-for', '1.2.3.4'],
        ['authorization', 'Bearer fake'],
      ]),
    ).toEqual({ 'accept-encoding': 'identity', authorization: 'Bearer fake' })
  })
})

it('preserves URL-encoded content type when exporting a fetch snippet', () => {
  const request = buildRequest(
    makeRequest({
      method: 'POST',
      url: 'https://example.com/items',
      bodyType: 'urlencoded',
      fields: [{ key: 'q', value: 'two words', enabled: true }],
    }),
    [],
  )
  expect(request.headers.get('content-type')).toMatch(
    /^application\/x-www-form-urlencoded/,
  )
  expect(snippet(request, 'fetch')).toContain('q=two+words')
})
