import { expose } from 'comlink'
import { checkAssertions, type ResponseData } from './request'
import type { RequestDraft } from '~~/shared/playground'

expose((response: ResponseData, assertions: RequestDraft['assertions']) => {
  let pretty = response.text
  let json = false
  try {
    pretty = JSON.stringify(JSON.parse(response.text), null, 2)
    json = true
  } catch {
    // Keep unstructured response text as received.
  }
  return { pretty, json, tests: checkAssertions(assertions, response) }
})
