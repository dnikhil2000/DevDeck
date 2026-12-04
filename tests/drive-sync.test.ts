import { describe, expect, it } from 'vitest'
import {
  changesSince,
  headsOf,
  overlayPlayground,
  playgroundProjection,
  settingsProjection,
  syncSettingsSchema,
  syncToolSchema,
  toolProjection,
} from '../shared/drive-sync'
import { defaultSettings } from '../shared/settings'
import { sanitizeSyncNoteContent } from '../shared/sync-note-content'
import type { PlaygroundState } from '../shared/playground'

describe('Drive workspace sync', () => {
  it('keeps safe note links and preserves the text and formatting of unsafe links', () => {
    const links = [
      'mailto:team@example.com',
      '/notes?note=abc',
      '#heading',
      'https://example.com',
      'java\tscript:alert(1)',
      'data:text/html,test',
      null,
    ]
    const content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: links.map((href) => ({
            type: 'text',
            text: 'Label',
            marks: [{ type: 'bold' }, { type: 'link', attrs: { href } }],
          })),
        },
      ],
    }
    const nodes = sanitizeSyncNoteContent(content).content?.[0]?.content
    expect(
      nodes?.slice(0, 4).map((node) => node.marks?.[1]?.attrs?.href),
    ).toEqual(links.slice(0, 4))
    expect(nodes?.slice(4)).toEqual(
      links.slice(4).map(() => ({
        type: 'text',
        text: 'Label',
        marks: [{ type: 'bold' }],
      })),
    )
    expect(content.content[0]?.content[4]?.marks).toHaveLength(2)
  })
  it('projects stored preferences and Toolbox records without transmitting local fields', () => {
    const preferences = {
      ...defaultSettings,
      proxyUrl: 'https://proxy.example',
    }
    expect(settingsProjection.parse(preferences)).toEqual({
      theme: 'system',
      fontSize: 14,
      tabSize: 2,
      wordWrap: true,
    })
    expect(syncSettingsSchema.safeParse(preferences).success).toBe(false)
    const tool = {
      mode: 'Match',
      flags: 'g',
      urlSafe: false,
      zones: '',
      savedPatterns: [],
      input: 'private',
      secondary: 'private',
      pattern: 'private',
      replacement: 'private',
    }
    expect(toolProjection.parse(tool)).toEqual({
      mode: 'Match',
      flags: 'g',
      urlSafe: false,
      zones: '',
      savedPatterns: [],
    })
    expect(syncToolSchema.safeParse(tool).success).toBe(false)
  })
  it('keeps concurrent versions and resolves only observed parents', () => {
    const first = { id: 'first', key: 'note', parents: [], value: 'one' }
    const left = { id: 'left', key: 'note', parents: ['first'], value: 'left' }
    const right = {
      id: 'right',
      key: 'note',
      parents: ['first'],
      value: 'right',
    }
    expect(headsOf([right, left, first, left]).get('note')).toEqual([
      left,
      right,
    ])
    expect(
      headsOf([
        right,
        left,
        first,
        {
          id: 'merge',
          key: 'note',
          parents: ['left', 'right'],
          value: 'merged',
        },
      ])
        .get('note')
        ?.map((head) => head.id),
    ).toEqual(['merge'])
  })
  it('only emits changed local records, including deletion tombstones', () => {
    expect(
      changesSince(
        new Map([
          ['same', 'same'],
          ['new', 'data'],
        ]),
        {
          same: { value: 'same', heads: ['head'] },
          gone: { value: 'old', heads: ['old'] },
        },
        () => 'change',
      ),
    ).toEqual([
      { id: 'change', key: 'new', parents: [], value: 'data' },
      { id: 'change', key: 'gone', parents: ['old'], value: null },
    ])
  })
  it('syncs saved request metadata while preserving private fields on the same device', () => {
    const state: PlaygroundState = {
      folders: [],
      tabs: ['one'],
      active: 'one',
      environment: 'dev',
      variables: {
        dev: [{ key: 'API_SECRET', value: 'fake-secret', enabled: true }],
        staging: [],
        prod: [],
      },
      history: [],
      requests: [
        {
          id: 'one',
          name: 'Example',
          folderId: null,
          method: 'GET',
          url: 'https://user:password@example.com/private-path?key=fake-secret',
          query: [],
          headers: [
            {
              key: 'Authorization',
              value: 'Bearer fake-secret',
              enabled: true,
            },
          ],
          bodyType: 'raw',
          body: 'fake-secret',
          fields: [],
          assertions: [],
          auth: {
            type: 'bearer',
            token: 'fake-secret',
            username: '',
            password: '',
            key: '',
            value: '',
            location: 'header',
          },
        },
      ],
    }
    const projection = playgroundProjection(state)
    expect(projection.requests[0]?.url).toBe('https://example.com')
    expect(JSON.stringify(projection)).not.toMatch(
      /fake-secret|private-path|password/,
    )
    expect(overlayPlayground(projection, state)).toEqual(state)
    expect(overlayPlayground(projection).requests[0]?.auth.token).toBe('')
  })
})
