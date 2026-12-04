import { z } from 'zod'
import {
  playgroundSchema,
  type PlaygroundState,
  type RequestDraft,
} from './playground'
import { settingsSchema } from './settings'
import { toolStateSchema } from './toolbox'

export const syncSettingsSchema = settingsSchema.omit({ proxyUrl: true })
export const syncToolSchema = toolStateSchema.omit({
  input: true,
  secondary: true,
  replacement: true,
  pattern: true,
})
// Project full local records onto the fields allowed in Drive.
export const settingsProjection = z.object(syncSettingsSchema.shape)
export const toolProjection = z.object(syncToolSchema.shape)

export const changeSchema = z.object({
  id: z.uuid(),
  key: z.string().min(1).max(256),
  parents: z.array(z.uuid()),
  value: z.json(),
})
export type SyncChange = z.infer<typeof changeSchema>
export const journalSchema = z.object({
  version: z.literal(1),
  changes: z.array(changeSchema).max(250),
})
export interface SyncBase {
  value: SyncChange['value']
  heads: string[]
}
export const equal = (left: unknown, right: unknown) =>
  JSON.stringify(left) === JSON.stringify(right)

export function headsOf(changes: Iterable<SyncChange>) {
  const groups = new Map<string, Map<string, SyncChange>>()
  const covered = new Map<string, Set<string>>()
  for (const change of changes) {
    const group = groups.get(change.key) || new Map()
    group.set(change.id, change)
    groups.set(change.key, group)
    const parents = covered.get(change.key) || new Set()
    for (const parent of change.parents) parents.add(parent)
    covered.set(change.key, parents)
  }
  return new Map(
    [...groups].map(([key, group]) => [
      key,
      [...group.values()]
        .filter((change) => !covered.get(key)?.has(change.id))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ]),
  )
}

export function changesSince(
  local: Map<string, SyncChange['value']>,
  base: Record<string, SyncBase>,
  makeId: () => string,
) {
  const keys = new Set([...local.keys(), ...Object.keys(base)])
  return [...keys].flatMap((key) => {
    const value = local.get(key) ?? null
    const previous = base[key]
    return equal(value, previous?.value ?? null)
      ? []
      : [{ id: makeId(), key, parents: previous?.heads ?? [], value }]
  })
}

function requestMetadata(request: RequestDraft) {
  let url = ''
  try {
    const target = new URL(request.url)
    if (target.protocol === 'http:' || target.protocol === 'https:')
      url = target.origin
  } catch {
    /* templated URLs stay local */
  }
  return {
    id: request.id,
    name: request.name,
    folderId: request.folderId,
    method: request.method,
    url,
  }
}
const requestMetadataSchema = playgroundSchema.shape.requests.element.pick({
  id: true,
  name: true,
  folderId: true,
  method: true,
  url: true,
})
export const playgroundSyncSchema = playgroundSchema
  .pick({ folders: true, tabs: true, active: true, environment: true })
  .extend({ requests: z.array(requestMetadataSchema).max(500) })
export function playgroundProjection(state: PlaygroundState) {
  const { folders, tabs, active, environment } = state
  return {
    requests: state.requests.map(requestMetadata),
    folders,
    tabs,
    active,
    environment,
  }
}
export function overlayPlayground(
  value: z.infer<typeof playgroundSyncSchema>,
  local?: PlaygroundState,
): PlaygroundState {
  const requests = new Map(
    local?.requests.map((request) => [request.id, request]),
  )
  return {
    ...value,
    variables: local?.variables ?? { dev: [], staging: [], prod: [] },
    history: local?.history ?? [],
    requests: value.requests.map((metadata) => {
      const previous = requests.get(metadata.id)
      return {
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
        ...previous,
        ...metadata,
        url:
          previous && requestMetadata(previous).url === metadata.url
            ? previous.url
            : metadata.url,
      }
    }),
  }
}
