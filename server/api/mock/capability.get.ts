import { hosting, privateResponse } from '../../utils/mock-hosting'
export default defineEventHandler((event) => {
  privateResponse(event)
  return { enabled: !!hosting(event) }
})
