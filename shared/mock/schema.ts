import { z } from 'zod'

export const fieldTypes = [
  'id',
  'uuid',
  'firstName',
  'lastName',
  'fullName',
  'email',
  'phone',
  'username',
  'password',
  'address',
  'city',
  'country',
  'company',
  'jobTitle',
  'date',
  'datetime',
  'number',
  'boolean',
  'enum',
  'lorem',
  'url',
  'imageUrl',
  'color',
  'reference',
] as const
export const locales = ['en', 'en_IN', 'de', 'fr', 'es', 'ja'] as const
export const segment = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,39}$/)
  .refine((name) => !['constructor', 'prototype'].includes(name))
export const simulationSchema = z
  .object({
    min: z.number().int().min(0).max(10000),
    max: z.number().int().min(0).max(10000),
    errorRate: z.number().min(0).max(100),
    status: z.number().int().min(400).max(599),
    body: z.string().max(4000),
    offline: z.boolean(),
  })
  .refine((s) => s.min <= s.max, 'Delay maximum must be at least the minimum.')
export const simulationDefaults = {
  min: 0,
  max: 0,
  errorRate: 0,
  status: 503,
  body: '{"error":"Simulated failure"}',
  offline: false,
}
export const fieldSchema = z
  .object({
    name: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/)
      .refine((name) => !['constructor', 'prototype'].includes(name)),
    type: z.enum(fieldTypes),
    nullable: z.number().min(0).max(100),
    unique: z.boolean(),
    format: z.string().max(100),
    min: z.number().min(-1e9).max(1e9),
    max: z.number().min(-1e9).max(1e9),
    decimals: z.number().int().min(0).max(6),
    probability: z.number().min(0).max(100),
    values: z.array(z.string().min(1).max(200)).max(100),
    target: z.string(),
    from: z.iso.date(),
    to: z.iso.date(),
    lorem: z.enum(['words', 'sentences', 'paragraphs']),
  })
  .superRefine((field, ctx) => {
    if (field.type === 'number' && field.min > field.max)
      ctx.addIssue({
        code: 'custom',
        message: 'Number minimum exceeds maximum.',
      })
    if (['date', 'datetime'].includes(field.type) && field.from > field.to)
      ctx.addIssue({ code: 'custom', message: 'Start date exceeds end date.' })
    if (field.type === 'enum' && !field.values.length)
      ctx.addIssue({
        code: 'custom',
        message: 'An enum needs at least one value.',
      })
  })
export type Field = z.infer<typeof fieldSchema>
export const resourceSchema = z
  .object({
    name: segment,
    count: z.number().int().min(1).max(1000),
    fields: z.array(fieldSchema).min(1).max(40),
  })
  .superRefine((resource, ctx) => {
    if (
      new Set(resource.fields.map((f) => f.name)).size !==
      resource.fields.length
    )
      ctx.addIssue({ code: 'custom', message: 'Field names must be unique.' })
    if (
      resource.fields.filter((f) => f.type === 'id').length !== 1 ||
      !resource.fields.some(
        (f) => f.name === 'id' && f.type === 'id' && f.nullable === 0,
      )
    )
      ctx.addIssue({
        code: 'custom',
        message:
          'Each resource needs one non-null auto-increment field named id.',
      })
  })
export type Resource = z.infer<typeof resourceSchema>
export function orderedResources(resources: Resource[]) {
  const map = new Map(resources.map((r) => [r.name, r]))
  const ordered: Resource[] = []
  const visiting = new Set<string>()
  const done = new Set<string>()
  function visit(name: string) {
    if (visiting.has(name))
      throw new Error('Circular reference: ' + [...visiting, name].join(' → '))
    if (done.has(name)) return
    const resource = map.get(name)
    if (!resource) throw new Error('Unknown reference target: ' + name)
    visiting.add(name)
    for (const field of resource.fields)
      if (field.type === 'reference') visit(field.target)
    visiting.delete(name)
    done.add(name)
    ordered.push(resource)
  }
  for (const name of map.keys()) visit(name)
  return ordered
}
export const projectSchema = z
  .object({
    slug: segment,
    name: z.string().trim().min(1).max(100),
    seed: z.number().int().min(0).max(2147483647),
    locale: z.enum(locales),
    resources: z.array(resourceSchema).min(1).max(15),
    simulation: simulationSchema,
    overrides: z.record(z.string(), simulationSchema),
  })
  .superRefine((project, ctx) => {
    if (
      new Set(project.resources.map((r) => r.name)).size !==
      project.resources.length
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Resource names must be unique.',
      })
    try {
      orderedResources(project.resources)
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: (error as Error).message })
    }
  })
export type Project = z.infer<typeof projectSchema>
export type Simulation = z.infer<typeof simulationSchema>
export type Value = string | number | boolean | null
export type Row = Record<string, Value> & { id: number }
export type Dataset = Record<string, Row[]>
export function field(name = 'name', type: Field['type'] = 'fullName'): Field {
  return {
    name,
    type,
    nullable: 0,
    unique: false,
    format: '',
    min: 0,
    max: 100,
    decimals: 0,
    probability: 50,
    values: [],
    target: '',
    from: '2020-01-01',
    to: '2030-01-01',
    lorem: 'sentences',
  }
}
export function resource(name = 'users'): Resource {
  return { name, count: 10, fields: [field('id', 'id'), field()] }
}
export function project(slug: string): Project {
  return {
    slug,
    name: slug,
    seed: 42,
    locale: 'en',
    resources: [resource()],
    simulation: { ...simulationDefaults },
    overrides: {},
  }
}
