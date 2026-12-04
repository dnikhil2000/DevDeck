import { z } from 'zod'

export const methods = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const
export const bodyTypes = [
  'none',
  'json',
  'form-data',
  'urlencoded',
  'raw',
] as const
const text = z.string().max(2_000_000)
export const pairSchema = z.object({
  key: z.string().max(1024),
  value: text,
  enabled: z.boolean(),
})
export const requestSchema = z.strictObject({
  id: z.string().min(1).max(80),
  name: z.string().max(120),
  folderId: z.string().nullable(),
  method: z.enum(methods),
  url: z.string().max(8192),
  query: z.array(pairSchema).max(200),
  headers: z.array(pairSchema).max(200),
  bodyType: z.enum(bodyTypes),
  body: text,
  fields: z.array(pairSchema).max(200),
  auth: z.strictObject({
    type: z.enum(['none', 'bearer', 'basic', 'api-key']),
    token: text,
    username: text,
    password: text,
    key: z.string().max(1024),
    value: text,
    location: z.enum(['header', 'query']),
  }),
  assertions: z
    .array(
      z.strictObject({
        type: z.enum(['status', 'time', 'json']),
        path: z.string().max(1024),
        expected: z.string().max(8192),
      }),
    )
    .max(50),
})
export type RequestDraft = z.infer<typeof requestSchema>
export type Pair = z.infer<typeof pairSchema>
export const environments = ['dev', 'staging', 'prod'] as const
const folderSchema = z.object({
  id: z.string(),
  name: z.string().max(120),
  parentId: z.string().nullable(),
})
export const playgroundSchema = z.strictObject({
  requests: z.array(requestSchema).max(500),
  folders: z.array(folderSchema).max(500),
  tabs: z.array(z.string()).max(500),
  active: z.string(),
  environment: z.enum(environments),
  variables: z.object({
    dev: z.array(pairSchema).max(200),
    staging: z.array(pairSchema).max(200),
    prod: z.array(pairSchema).max(200),
  }),
  history: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        method: z.enum(methods),
        url: z.string(),
        status: z.number(),
        at: z.number(),
      }),
    )
    .max(50),
})
export type PlaygroundState = z.infer<typeof playgroundSchema>
export const shareSchema = z.strictObject({
  version: z.literal(1),
  request: requestSchema,
})
export const proxySchema = z.strictObject({
  url: z.string().max(8192),
  method: z.enum(methods),
  headers: z
    .array(z.tuple([z.string().max(100), z.string().max(8192)]))
    .max(50),
  body: z.string().max(1_000_000).optional(),
})
