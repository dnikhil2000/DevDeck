import { queryRows, relations } from './query'
import type { Dataset, Project } from './schema'

export function publicReply(
  project: Project,
  data: Dataset,
  resourceName: string,
  id: number | undefined,
  method: string,
  url: URL,
) {
  const resource = project.resources.find(
    (resource) => resource.name === resourceName,
  )
  if (!resource) return { status: 404, body: { error: 'Resource not found' } }
  const rows = data[resource.name] ?? []
  if ((method === 'GET' || method === 'HEAD') && id === undefined) {
    const result = queryRows(resource, project.resources, data, url)
    return { status: 200, headers: result.headers, body: result.rows }
  }
  if (method === 'POST' && id === undefined) {
    return {
      status: 201,
      body: {
        id: Math.max(0, ...rows.map((row) => row.id)) + 1,
        simulated: true,
      },
    }
  }
  if (
    id !== undefined &&
    ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE'].includes(method)
  ) {
    const row = rows.find((row) => row.id === id)
    if (!row) return { status: 404, body: { error: 'Record not found' } }
    if (method === 'DELETE') return { status: 204 }
    if (method === 'PUT' || method === 'PATCH')
      return { status: 200, body: { id, simulated: true } }
    return {
      status: 200,
      body: relations(row, resource, project.resources, data, url.searchParams),
    }
  }
  return { status: 405, body: { error: 'Method not allowed' } }
}
