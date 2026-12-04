import { createNoteIndex } from '../../../shared/note-search'
import type { Note } from '../../../shared/notes'
const index = createNoteIndex()
self.onmessage = ({
  data,
}: MessageEvent<{
  rows?: Note[]
  removed?: string[]
  query?: string
  request?: number
}>) => {
  data.rows?.forEach(index.update)
  data.removed?.forEach(index.remove)
  if (data.query !== undefined)
    self.postMessage({
      request: data.request,
      results: index.search(data.query),
    })
}
