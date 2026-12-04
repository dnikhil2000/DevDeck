import {
  field,
  project,
  projectSchema,
  type Field,
  type Project,
} from './schema'

export function infer(input: unknown, slug: string): Project {
  const source = Array.isArray(input) ? { items: input } : input
  if (!source || typeof source !== 'object')
    throw new Error('Provide a record array or an object of record arrays.')
  const groups = Object.entries(source)
  if (
    !groups.length ||
    groups.some(
      ([, rows]) =>
        !Array.isArray(rows) ||
        !rows.length ||
        rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r)),
    )
  )
    throw new Error('Each resource needs a nonempty array of JSON objects.')
  const schema = project(slug)
  schema.resources = groups.map(([name, rows]) => {
    const names = [
      ...new Set(
        rows.flatMap((row: Record<string, unknown>) => Object.keys(row)),
      ),
    ] as string[]
    const fields = names
      .filter((key) => key !== 'id')
      .map((key) => {
        const values = rows
          .map((row: Record<string, unknown>) => row[key])
          .filter((v: unknown) => v !== undefined && v !== null) as unknown[]
        const target = key.replace(/_?id$/i, '').toLowerCase()
        let type: Field['type'] = 'lorem'
        if (values.length && values.every((v) => typeof v === 'boolean'))
          type = 'boolean'
        if (values.length && values.every((v) => typeof v === 'number'))
          type = 'number'
        if (
          values.length &&
          values.every(
            (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v),
          )
        )
          type = 'date'
        if (
          values.length &&
          values.every(
            (v) => typeof v === 'string' && /^[^@]+@[^@]+\.[^@]+$/.test(v),
          )
        )
          type = 'email'
        if (
          values.length &&
          values.every((v) => typeof v === 'string' && /^https?:\/\//.test(v))
        )
          type = 'url'
        const related = groups.find(
          ([name, records]) =>
            name !== target &&
            name === target + 's' &&
            /id$/i.test(key) &&
            values.length &&
            values.every((v) =>
              records.some((r: { id: unknown }) => r.id === v),
            ),
        )
        const f = field(key, related ? 'reference' : type)
        f.nullable = Math.round((1 - values.length / rows.length) * 100)
        if (related) f.target = related[0]
        if (type === 'number') {
          const nums = values as number[]
          f.min = Math.min(...nums)
          f.max = Math.max(...nums)
          f.decimals = nums.some((n) => !Number.isInteger(n)) ? 6 : 0
        }
        if (type === 'date') {
          const dates = (values as string[]).sort()
          f.from = dates[0]!
          f.to = dates.at(-1)!
        }
        return f
      })
    return {
      name,
      count: Math.min(1000, rows.length),
      fields: [field('id', 'id'), ...fields],
    }
  })
  return projectSchema.parse(schema)
}

export function openApi(input: Project) {
  const project = projectSchema.parse(input)
  const schemas: Record<string, unknown> = {}
  const paths: Record<string, unknown> = {}
  const parameter = (name: string, type = 'string') => ({
    name,
    in: 'query',
    schema: { type },
  })
  for (const resource of project.resources) {
    const list = '/mock/' + project.slug + '/' + resource.name
    const ref = { $ref: '#/components/schemas/' + resource.name }
    const writeRef = { $ref: '#/components/schemas/' + resource.name + 'Input' }
    const json = (schema: unknown) => ({ 'application/json': { schema } })
    const props = Object.fromEntries(
      resource.fields.map((f) => {
        const type = ['id', 'reference'].includes(f.type)
          ? 'integer'
          : f.type === 'number'
            ? 'number'
            : f.type === 'boolean'
              ? 'boolean'
              : 'string'
        return [
          f.name,
          {
            type: f.nullable > 0 ? [type, 'null'] : type,
            ...(f.type === 'enum'
              ? { enum: [...f.values, ...(f.nullable ? [null] : [])] }
              : {}),
            ...(['number'].includes(f.type)
              ? { minimum: f.min, maximum: f.max }
              : {}),
            ...(f.type === 'datetime'
              ? { format: 'date-time' }
              : ['date', 'uuid', 'email'].includes(f.type)
                ? { format: f.type }
                : {}),
          },
        ]
      }),
    )
    schemas[resource.name] = {
      type: 'object',
      properties: props,
      required: Object.keys(props),
    }
    const { id: _, ...write } = props
    const input = {
      type: 'object',
      properties: write,
      additionalProperties: false,
    }
    schemas[resource.name + 'Input'] = {
      ...input,
      required: Object.keys(write),
    }
    const response = { description: 'Record', content: json(ref) }
    const bad = { description: 'Invalid record' }
    const missing = { description: 'Record not found' }
    const body = (schema: unknown) => ({
      required: true,
      content: json(schema),
    })
    const relation = ['_embed', '_expand'].map((name) => parameter(name))
    paths[list] = {
      get: {
        parameters: [
          ...['_page', '_limit'].map((name) => parameter(name, 'integer')),
          ...['_sort', '_order', 'q'].map((name) => parameter(name)),
          ...relation,
          ...resource.fields.flatMap((f) =>
            ['', '_like', '_gte', '_lte'].map((s) => parameter(f.name + s)),
          ),
        ],
        responses: {
          200: {
            description: 'Records',
            headers: {
              'X-Total-Count': { schema: { type: 'integer' } },
              Link: { schema: { type: 'string' } },
            },
            content: json({ type: 'array', items: ref }),
          },
        },
      },
      post: {
        requestBody: body(writeRef),
        responses: { 201: response, 422: bad },
      },
    }
    paths[list + '/{id}'] = {
      parameters: [
        { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
      ],
      get: { parameters: relation, responses: { 200: response, 404: missing } },
      put: {
        requestBody: body(writeRef),
        responses: { 200: response, 404: missing, 422: bad },
      },
      patch: {
        requestBody: body(input),
        responses: { 200: response, 404: missing, 422: bad },
      },
      delete: {
        responses: { 204: { description: 'Deleted' }, 404: missing, 422: bad },
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: project.name, version: '1.0.0' },
    paths,
    components: { schemas },
  }
}
