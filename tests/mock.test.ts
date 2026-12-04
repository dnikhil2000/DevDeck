import { describe, expect, it } from 'vitest'
import { field, project, projectSchema, resource } from '../shared/mock/schema'
import { generate } from '../shared/mock/generate'
import { queryRows } from '../shared/mock/query'
import { infer, openApi } from '../shared/mock/exports'
import { rowIssue } from '../shared/mock/records'

describe('Mock API', () => {
  function model() {
    const value = project('demo')
    value.resources.push(resource('posts'))
    value.resources[1]!.fields.push({
      ...field('userId', 'reference'),
      target: 'users',
    })
    return value
  }
  it('validates limits, ids and duplicate names', () => {
    const value = model()
    expect(projectSchema.safeParse(value).success).toBe(true)
    value.resources[0]!.count = 1001
    expect(projectSchema.safeParse(value).success).toBe(false)
    value.resources[0]!.count = 1
    value.resources[0]!.fields.push(field('id'))
    expect(projectSchema.safeParse(value).success).toBe(false)
  })
  it('blocks circular and missing references', () => {
    const value = model()
    value.resources[0]!.fields.push({
      ...field('postId', 'reference'),
      target: 'posts',
    })
    expect(
      projectSchema.safeParse(value).error?.issues.map((i) => i.message),
    ).toContain('Circular reference: users → posts → users')
    value.resources[0]!.fields.pop()
    value.resources[1]!.fields[2]!.target = 'missing'
    expect(
      projectSchema.safeParse(value).error?.issues.map((i) => i.message),
    ).toContain('Unknown reference target: missing')
  })
  it('generates deterministically with valid references', async () => {
    const value = model()
    const first = await generate(value)
    expect(await generate(value)).toEqual(first)
    expect(
      first.posts!.every((p) => first.users!.some((u) => u.id === p.userId)),
    ).toBe(true)
    expect(await generate({ ...value, seed: value.seed + 1 })).not.toEqual(
      first,
    )
  })
  it('filters, sorts, searches, paginates and includes relationships', () => {
    const value = model()
    const data = {
      users: [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Alex' },
        { id: 3, name: 'Bob' },
      ],
      posts: [{ id: 1, name: 'Article', userId: 2 }],
    }
    const users = queryRows(
      value.resources[0]!,
      value.resources,
      data,
      new URL(
        'https://example.com/mock/demo/users?name_like=al&id_gte=1&id_lte=2&_sort=id&_order=desc&_page=1&_limit=1&q=al&_embed=posts',
      ),
    )
    expect(users.rows).toEqual([{ id: 2, name: 'Alex', posts: data.posts }])
    expect(users.headers['X-Total-Count']).toBe('2')
    expect(users.headers.Link).toContain('rel="next"')
    const posts = queryRows(
      value.resources[1]!,
      value.resources,
      data,
      new URL('https://example.com/mock/demo/posts?userId=2&_expand=users'),
    )
    expect(posts.rows[0]).toMatchObject({ users: { id: 2, name: 'Alex' } })
  })
  it('validates writes and infers numeric types and references', () => {
    const inferred = infer(
      {
        users: [{ id: 2, name: 'Alex' }],
        posts: [{ id: 4, userId: 2, rating: 1.25 }],
      },
      'inferred',
    )
    const posts = inferred.resources[1]!
    expect(posts.fields[1]).toMatchObject({
      name: 'userId',
      type: 'reference',
      target: 'users',
    })
    expect(posts.fields[2]).toMatchObject({
      type: 'number',
      min: 1.25,
      max: 1.25,
      decimals: 6,
    })
    expect(
      rowIssue(
        { id: 4, userId: 999, rating: 1.25 },
        posts,
        { users: [{ id: 2 }] },
        4,
      ),
    ).toMatch(/Missing reference/)
  })
  it('exports OpenAPI 3.1 routes, response headers and PATCH schemas', () => {
    const result = openApi(model())
    expect(result.openapi).toBe('3.1.0')
    expect(result.paths['/mock/demo/users']).toMatchObject({
      get: {
        responses: {
          200: {
            headers: { 'X-Total-Count': { schema: { type: 'integer' } } },
          },
        },
      },
      post: { responses: { 201: { description: 'Record' } } },
    })
    expect(result.paths['/mock/demo/users/{id}']).toHaveProperty('patch')
    expect(result.components.schemas.usersInput).toMatchObject({
      required: ['name'],
    })
  })
})
