<script setup lang="ts">
import {
  getDatabase,
  getTemporarySettings,
  readSettings,
} from '~/utils/database'
import { rememberOverviewItem } from '~/utils/overview-activity'
import { z } from 'zod'
import {
  bodyTypes,
  environments,
  methods,
  playgroundSchema,
  proxySchema,
  type RequestDraft,
} from '~~/shared/playground'
import {
  buildRequest,
  makeRequest,
  newWorkspace,
  readResponse,
  type ResponseData,
} from './request'
import {
  fromCurl,
  fromPostman,
  readShare,
  shareRequest,
  snippet,
  toPostman,
} from './transfer'
import PairEditor from './PairEditor.vue'

const Editor = defineAsyncComponent(
  () => import('~/modules/toolbox/components/CodeEditor.vue'),
)
const state = reactive(newWorkspace())
const toast = useToast()
const route = useRoute()
const db = getDatabase()
const router = useRouter()
const config = useRuntimeConfig()
const storageError = ref('')
const ready = ref(false)
const inlinePageAction = useMediaQuery('(max-width: 767px)')
const customProxy = ref('')
const collectionFile = useTemplateRef<HTMLInputElement>('collection-file')
const request = computed(() =>
  state.requests.find((item) => item.id === state.active),
)
const fallbackDraft = makeRequest()
const activeRequest = computed(() => request.value ?? fallbackDraft)
const environmentRows = computed({
  get: () => state.variables[state.environment],
  set: (rows) => {
    state.variables[state.environment] = rows
  },
})
const tabs = computed(() =>
  state.tabs
    .map((id) => state.requests.find((row) => row.id === id))
    .filter((row) => !!row),
)
const activePanel = ref('Query')
const responsePanel = ref('Pretty')
const panels = ['Query', 'Headers', 'Body', 'Auth', 'Tests', 'Environments']
const responsePanels = ['Pretty', 'Raw', 'Headers', 'Tests']
const folderLabels = computed(() =>
  state.folders.map((folder) => {
    const path = [folder.name]
    const seen = new Set([folder.id])
    let parent = state.folders.find((item) => item.id === folder.parentId)
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id)
      path.unshift(parent.name)
      parent = state.folders.find((item) => item.id === parent?.parentId)
    }
    return { label: path.join(' / '), value: folder.id }
  }),
)
const folderOptions = computed(() => [
  { label: 'Collection root', value: 'root' },
  ...folderLabels.value,
])
const collectionQuery = ref('')
const displayedFolders = computed(() => {
  const query = collectionQuery.value.trim().toLowerCase()
  return folderOptions.value
    .map((folder) => ({
      ...folder,
      requests: state.requests.filter(
        (row) =>
          (row.folderId ?? 'root') === folder.value &&
          (!query ||
            [row.name, row.method, folder.label].some((value) =>
              value.toLowerCase().includes(query),
            )),
      ),
    }))
    .filter((folder) => !query || folder.requests.length)
})
const folderName = ref('')
const newParent = ref('root')
const dragged = ref('')
const curlOpen = ref(false)
const curlText = ref('')
const shareOpen = ref(false)
const includeSecrets = ref(false)
const shareUrl = ref('')
const transferError = ref('')
const historyOpen = ref(false)
const historyEntries = computed(() => state.history)
let saveTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false

interface ViewResult extends ResponseData {
  pretty: string
  json: boolean
  tests: { type: string; path: string; expected: string; pass: boolean }[]
}
const results = shallowReactive(new Map<string, ViewResult>())
const failures = shallowReactive(
  new Map<string, { message: string; canProxy: boolean }>(),
)
const pending = reactive(new Map<string, AbortController>())
const sending = computed(() => pending.has(state.active))
const currentResult = computed(() => results.get(state.active))
const currentError = computed(() => failures.get(state.active))
const proxyAvailable = computed(
  () =>
    !!customProxy.value ||
    config.public.proxyAvailable === true ||
    String(config.public.proxyAvailable) === 'true',
)

function openRequest(id: string) {
  if (!state.requests.some((row) => row.id === id)) return
  rememberOverviewItem('request', id)
  if (!state.tabs.includes(id)) state.tabs.push(id)
  state.active = id
}
function closeTab(id: string) {
  const index = state.tabs.indexOf(id)
  if (index < 0) return
  state.tabs.splice(index, 1)
  if (state.active === id)
    state.active = state.tabs[Math.max(0, index - 1)] ?? ''
}
function saveSoon() {
  if (!ready.value) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(persist, 300)
}
async function persist() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  const value = playgroundSchema.safeParse(JSON.parse(JSON.stringify(state)))
  if (!value.success) {
    storageError.value =
      'Some fields exceed workspace limits. Shorten the request to save your latest changes.'
    return
  }
  try {
    await db.playground.put({ id: 'workspace', value: value.data })
    storageError.value = ''
  } catch {
    storageError.value =
      'Could not save requests in browser storage. Requests are available for this tab.'
  }
}
watch(state, saveSoon)
useEventListener('pagehide', () => {
  if (saveTimer) persist()
})
onMounted(async () => {
  let freshWorkspace = true
  try {
    const stored = await db.playground.get('workspace')
    const parsed = playgroundSchema.safeParse(stored?.value)
    if (parsed.success) {
      Object.assign(state, parsed.data)
      freshWorkspace = false
    }
  } catch {
    storageError.value =
      'Browser storage is unavailable. Requests are only available in this tab.'
  } finally {
    customProxy.value = (
      await readSettings(db).catch(getTemporarySettings)
    ).proxyUrl
    if (!disposed) ready.value = true
  }
  if (!disposed) applyLocation(freshWorkspace)
})
watch(
  () => route.fullPath,
  () => {
    if (ready.value) applyLocation()
  },
)
onBeforeUnmount(() => {
  disposed = true
  if (saveTimer) persist()
  for (const controller of pending.values()) controller.abort()
})
let consumingQuickCreate = false
function applyLocation(useInitialDraft = false) {
  const { mockUrl, mockMethod, ...remaining } = route.query
  if (route.query.new === '1') {
    if (consumingQuickCreate) return
    consumingQuickCreate = true
    const query = { ...route.query }
    delete query.new
    if (useInitialDraft) {
      rememberOverviewItem('request', state.active)
      saveSoon()
    } else createRequest()
    void router.replace({ query }).finally(() => {
      consumingQuickCreate = false
    })
    return
  }
  if (
    typeof mockUrl === 'string' &&
    /^\/mock\/[a-z0-9-]+\/[a-z0-9-]+(?:\/\d+)?$/.test(mockUrl)
  ) {
    const method = methods.find((method) => method === mockMethod) ?? 'GET'
    createRequest({
      name: 'Local mock',
      method,
      url: new URL(mockUrl, location.origin).href,
      bodyType: ['POST', 'PUT', 'PATCH'].includes(method) ? 'json' : 'none',
      body: '{}',
    })
    void router.replace({ query: remaining })
    return
  }
  if (typeof route.query.request === 'string')
    openRequest(route.query.request)
  if (!route.hash.startsWith('#request=')) return
  try {
    const shared = readShare(route.hash)
    if (shared)
      createRequest({ ...shared, id: crypto.randomUUID(), folderId: null })
  } catch {
    toast.add({
      title: 'Could not open shared request',
      description: 'The link is invalid or too large.',
      color: 'error',
    })
  }
  void router.replace({ query: route.query, hash: '' })
}
function createRequest(overrides: Partial<RequestDraft> = {}) {
  if (state.requests.length >= 500) {
    toast.add({
      title: 'Workspace limit reached',
      description: 'Remove a request before adding another.',
      color: 'warning',
    })
    return
  }
  const draft = makeRequest(overrides)
  state.requests.push(draft)
  openRequest(draft.id)
}
function removeRequest(id: string) {
  pending.get(id)?.abort()
  closeTab(id)
  state.requests = state.requests.filter((item) => item.id !== id)
  results.delete(id)
  failures.delete(id)
}
function createFolder() {
  if (!folderName.value.trim() || state.folders.length >= 500) return
  state.folders.push({
    id: crypto.randomUUID(),
    name: folderName.value.trim(),
    parentId: newParent.value === 'root' ? null : newParent.value,
  })
  folderName.value = ''
}
function moveRequest(id: string, folderId: string | null, before?: string) {
  const index = state.requests.findIndex((row) => row.id === id)
  if (index < 0 || id === before) return
  const [item] = state.requests.splice(index, 1)
  if (!item) return
  item.folderId = folderId
  const target = before
    ? state.requests.findIndex((row) => row.id === before)
    : -1
  state.requests.splice(target < 0 ? state.requests.length : target, 0, item)
}
function dropRequest(folder: string, before?: string) {
  if (dragged.value)
    moveRequest(dragged.value, folder === 'root' ? null : folder, before)
  dragged.value = ''
}
function reorder(delta: number) {
  const selected = request.value
  if (!selected) return
  const siblings = state.requests.filter(
    (row) => row.folderId === selected.folderId,
  )
  const index = siblings.findIndex((row) => row.id === selected.id)
  if (index + delta < 0 || index + delta >= siblings.length) return
  moveRequest(
    selected.id,
    selected.folderId,
    siblings[index + delta + (delta > 0 ? 1 : 0)]?.id,
  )
}
async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast.add({ title: 'Copied to clipboard', color: 'success' })
}
function download(data: string | Blob, name: string, type = 'text/plain') {
  const url = URL.createObjectURL(
    typeof data === 'string' ? new Blob([data], { type }) : data,
  )
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function report(error: unknown) {
  toast.add({
    color: 'error',
    title: 'Action failed',
    description: error instanceof Error ? error.message : 'Try again.',
  })
}
function openCurl() {
  transferError.value = ''
  curlOpen.value = true
}
function beginDrag(event: DragEvent, id: string) {
  dragged.value = id
  event.dataTransfer?.setData('text/plain', id)
}
function openShare() {
  includeSecrets.value = false
  shareUrl.value = ''
  transferError.value = ''
  shareOpen.value = true
}
function openFromHistory(id: string) {
  openRequest(id)
  historyOpen.value = false
}
function importCurl() {
  transferError.value = ''
  try {
    createRequest(fromCurl(curlText.value))
    curlOpen.value = false
    curlText.value = ''
  } catch (error) {
    transferError.value =
      error instanceof Error ? error.message : 'Could not import cURL.'
  }
}
async function importCollection(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (file.size > 10 * 1024 * 1024)
      throw new Error('Choose a collection smaller than 10 MB.')
    const imported = fromPostman(JSON.parse(await file.text()))
    if (
      state.requests.length + imported.requests.length > 500 ||
      state.folders.length + imported.folders.length > 500
    )
      throw new Error('The imported collection exceeds the workspace limit.')
    state.folders.push(...imported.folders)
    state.requests.push(...imported.requests)
    if (imported.requests[0]) openRequest(imported.requests[0].id)
    toast.add({ title: 'Collection imported', color: 'success' })
  } catch (error) {
    report(error)
  }
}
async function copySnippet(format: 'curl' | 'fetch' | 'axios') {
  if (!request.value) return
  try {
    await copy(
      snippet(
        buildRequest(request.value, state.variables[state.environment]),
        format,
      ),
    )
  } catch (error) {
    report(error)
  }
}
function createShare() {
  if (!request.value) return
  transferError.value = ''
  try {
    const target = new URL('/playground', window.location.origin)
    target.hash = shareRequest(request.value, includeSecrets.value)
    shareUrl.value = target.href
  } catch (error) {
    shareUrl.value = ''
    transferError.value =
      error instanceof Error ? error.message : 'Could not create link.'
  }
}
async function inspect(
  response: ResponseData,
  assertions: RequestDraft['assertions'],
) {
  const { wrap } = await import('comlink')
  const worker = new Worker(
    new URL('./response.worker.ts', import.meta.url),
    {
      type: 'module',
    },
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const processResponse =
      wrap<
        (
          response: ResponseData,
          assertions: RequestDraft['assertions'],
        ) => Pick<ViewResult, 'pretty' | 'json' | 'tests'>
      >(worker)
    return await Promise.race([
      processResponse(response, assertions),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Response analysis timed out.')),
          10000,
        )
        worker.onerror = () =>
          reject(new Error('Response analysis could not start.'))
      }),
    ])
  } finally {
    clearTimeout(timer)
    worker.terminate()
  }
}
async function send(viaProxy = false) {
  const item = request.value
  if (!item || pending.has(item.id)) return
  const draft = JSON.parse(JSON.stringify(item)) as RequestDraft
  const id = draft.id
  const controller = new AbortController()
  pending.set(id, controller)
  failures.delete(id)
  results.delete(id)
  let fetchStarted = false
  const deadline = setTimeout(() => controller.abort('timeout'), 20000)
  try {
    const built = buildRequest(draft, state.variables[state.environment])
    const target = new URL(built.url)
    if (
      target.origin === location.origin &&
      /^\/mock\/[^/]+\/[^/]+/.test(target.pathname)
    ) {
      const { startMock } = await import('~/modules/mock/transport')
      await startMock()
    }
    const started = performance.now()
    let response: ResponseData
    if (viaProxy) {
      const proxy = customProxy.value || '/api/proxy'
      let body = built.body?.toString()
      if (built.body instanceof FormData) {
        const multipart = new Request(built.url, {
          method: built.method,
          body: built.body,
        })
        const contentType = multipart.headers.get('content-type')
        if (contentType) built.headers.set('content-type', contentType)
        body = await multipart.text()
      }
      if (
        built.body instanceof URLSearchParams &&
        !built.headers.has('content-type')
      )
        built.headers.set(
          'content-type',
          'application/x-www-form-urlencoded;charset=UTF-8',
        )
      const payload = proxySchema.parse({
        url: built.url,
        method: built.method,
        headers: [...built.headers],
        body,
      })
      const returned = await fetch(proxy, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      })
      if (!returned.ok)
        throw new Error(
          'The proxy could not complete the request (HTTP ' +
            returned.status +
            ').',
        )
      const envelope = JSON.parse(
        (await readResponse(returned, started)).text,
      )
      const parsed = z
        .object({
          status: z.number().int().min(100).max(599),
          statusText: z.string(),
          headers: z.array(z.tuple([z.string(), z.string()])),
          text: z.string(),
          bytes: z.number().int().nonnegative(),
        })
        .parse(envelope)
      response = {
        ...parsed,
        milliseconds: Math.round(performance.now() - started),
      }
    } else {
      fetchStarted = true
      const returned = await fetch(built.url, {
        method: built.method,
        headers: built.headers,
        body: built.body,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      })
      fetchStarted = false
      response = await readResponse(returned, started)
    }
    clearTimeout(deadline)
    const display = await inspect(response, draft.assertions)
    if (disposed || controller.signal.aborted) return
    results.set(id, { ...response, ...display })
    const url = new URL(built.url)
    url.search = ''
    state.history = [
      {
        id,
        name: draft.name,
        method: draft.method,
        url: url.href,
        status: response.status,
        at: Date.now(),
      },
      ...state.history,
    ].slice(0, 50)
  } catch (error) {
    if (disposed || !state.requests.some((row) => row.id === id)) return
    const networkError =
      !viaProxy &&
      fetchStarted &&
      error instanceof TypeError &&
      !controller.signal.aborted
    failures.set(id, {
      canProxy: networkError,
      message: controller.signal.aborted
        ? controller.signal.reason === 'timeout'
          ? 'The request timed out.'
          : 'The request was cancelled.'
        : networkError
          ? 'The browser could not reach the endpoint. Check the URL, network, or server CORS policy.'
          : error instanceof Error
            ? error.message
            : 'The request failed.',
    })
  } finally {
    clearTimeout(deadline)
    pending.delete(id)
  }
}
</script>

<template>
  <div class="space-y-5">
    <div
      class="workspace-toolbar flex flex-wrap items-center justify-between gap-3"
    >
      <div>
        <p class="text-sm text-muted">
          Build requests, inspect responses, and organize saved requests into
          collections.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="outline" @click="openCurl"
          >Import cURL</UButton
        >
        <UButton
          color="neutral"
          variant="outline"
          @click="collectionFile?.click()"
          >Import Postman</UButton
        >
        <input
          ref="collection-file"
          type="file"
          accept=".json,application/json"
          hidden
          @change="importCollection"
        />
        <UButton
          color="neutral"
          variant="outline"
          @click="
            download(
              JSON.stringify(toPostman(state), null, 2),
              'devdeck.postman_collection.json',
              'application/json',
            )
          "
          >Export Postman</UButton
        >
        <UButton color="neutral" variant="outline" @click="historyOpen = true"
          >History</UButton
        >
      </div>
    </div>
    <UAlert v-if="storageError" color="warning" :description="storageError" />
    <p v-if="!ready" role="status" class="text-muted">
      Loading local requests…
    </p>
    <div
      v-else
      class="grid min-w-0 items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)]"
    >
      <aside
        class="workspace-panel min-w-0 space-y-3 rounded-xl border p-3"
        aria-label="Collection"
      >
        <div class="flex items-center justify-between gap-2">
          <h2 class="font-semibold">Collection</h2>
          <Teleport to="#workspace-page-action" :disabled="inlinePageAction">
            <UButton size="sm" icon="i-lucide-plus" @click="createRequest()"
              >New request</UButton
            >
          </Teleport>
        </div>
        <UInput
          v-model="collectionQuery"
          type="search"
          icon="i-lucide-search"
          aria-label="Filter saved requests"
          placeholder="Find a request…"
          class="w-full"
        />
        <details>
          <summary class="cursor-pointer text-sm">New folder</summary>
          <form class="mt-2 grid gap-2" @submit.prevent="createFolder">
            <UInput
              v-model="folderName"
              aria-label="Folder name"
              placeholder="Folder name"
              maxlength="120"
            />
            <USelect
              v-model="newParent"
              :items="folderOptions"
              aria-label="Parent folder"
            />
            <UButton type="submit" size="sm">Create folder</UButton>
          </form>
        </details>
        <p v-if="!displayedFolders.length" class="px-1 text-sm text-muted">
          No requests match your search.
        </p>
        <div
          v-for="folder in displayedFolders"
          :key="folder.value"
          class="space-y-1 rounded-lg border border-default bg-default p-1.5"
          @dragover.prevent
          @drop.prevent="dropRequest(folder.value)"
        >
          <h3 class="break-words px-2 py-1 text-xs font-semibold text-muted">
            {{ folder.label }}
          </h3>
          <UButton
            v-for="row in folder.requests"
            :key="row.id"
            color="neutral"
            :variant="row.id === state.active ? 'soft' : 'ghost'"
            class="w-full justify-start truncate"
            draggable="true"
            @dragstart="beginDrag($event, row.id)"
            @dragend="dragged = ''"
            @dragover.prevent
            @drop.stop.prevent="dropRequest(folder.value, row.id)"
            @click="openRequest(row.id)"
          >
            <span class="font-mono text-xs font-bold text-primary">{{
              row.method
            }}</span><span class="truncate">{{
              row.name || 'Untitled request'
            }}</span>
          </UButton>
        </div>
      </aside>
      <div class="min-w-0 space-y-4">
        <div
          v-if="tabs.length"
          aria-label="Open requests"
          class="flex gap-2 overflow-x-auto rounded-lg border border-default bg-muted/30 p-2"
        >
          <UFieldGroup v-for="tab in tabs" :key="tab.id" class="shrink-0">
            <UButton
              color="neutral"
              :variant="tab.id === state.active ? 'soft' : 'outline'"
              :aria-pressed="tab.id === state.active"
              @click="openRequest(tab.id)"
              ><span class="font-mono text-xs font-semibold text-primary">{{
                tab.method
              }}</span
              ><span class="max-w-40 truncate">{{
                tab.name || 'Untitled request'
              }}</span></UButton
            >
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              :aria-label="'Close ' + (tab.name || 'request')"
              @click="closeTab(tab.id)"
            />
          </UFieldGroup>
        </div>
        <section
          v-if="request"
          :key="activeRequest.id"
          aria-label="Request builder"
          class="space-y-4 rounded-xl border border-default bg-default p-3 sm:p-4"
        >
          <form
            class="flex flex-wrap items-end gap-2 rounded-lg border border-default bg-muted/40 p-3"
            aria-label="Send request"
            @submit.prevent="send()"
          >
            <UFormField label="HTTP method"
              ><USelect v-model="activeRequest.method" :items="[...methods]"
            /></UFormField>
            <UFormField label="Request URL" class="min-w-32 grow"
              ><UInput
                v-model="activeRequest.url"
                placeholder="https://api.example.com/items"
                class="w-full"
            /></UFormField>
            <UButton
              v-if="pending.has(activeRequest.id)"
              color="neutral"
              variant="outline"
              @click="pending.get(activeRequest.id)?.abort()"
              >Cancel</UButton
            >
            <UButton
              type="submit"
              icon="i-lucide-send"
              :loading="pending.has(activeRequest.id)"
              :disabled="!activeRequest.url.trim()"
              >Send</UButton
            >
          </form>
          <div class="flex flex-wrap items-end gap-2">
            <UFormField label="Request name" class="grow"
              ><UInput
                v-model="activeRequest.name"
                maxlength="120"
                class="w-full"
            /></UFormField>
            <UFormField label="Folder"
              ><USelect
                :model-value="activeRequest.folderId ?? 'root'"
                :items="folderOptions"
                @update:model-value="
                  activeRequest.folderId = $event === 'root' ? null : $event
                "
            /></UFormField>
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-lucide-chevron-up"
              aria-label="Move request up"
              @click="reorder(-1)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-lucide-chevron-down"
              aria-label="Move request down"
              @click="reorder(1)"
            />
            <UButton
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              aria-label="Delete request"
              @click="removeRequest(activeRequest.id)"
            />
          </div>

          <div
            class="flex flex-wrap gap-1 border-b border-default pb-2"
            role="group"
            aria-label="Request options"
          >
            <UButton
              v-for="panel in panels"
              :key="panel"
              size="sm"
              color="neutral"
              :variant="activePanel === panel ? 'soft' : 'ghost'"
              :aria-pressed="activePanel === panel"
              @click="activePanel = panel"
              >{{ panel }}</UButton
            >
          </div>
          <PairEditor
            v-if="activePanel === 'Query'"
            v-model="activeRequest.query"
            label="Query parameters"
          />
          <PairEditor
            v-else-if="activePanel === 'Headers'"
            v-model="activeRequest.headers"
            label="Request headers"
          />
          <div v-else-if="activePanel === 'Body'" class="space-y-3">
            <UFormField label="Body type"
              ><USelect
                v-model="activeRequest.bodyType"
                :items="[...bodyTypes]"
            /></UFormField>
            <p
              v-if="
                activeRequest.method === 'GET' ||
                activeRequest.method === 'HEAD'
              "
              class="text-sm text-muted"
            >
              This method sends no request body.
            </p>
            <Editor
              v-if="
                activeRequest.bodyType === 'json' ||
                activeRequest.bodyType === 'raw'
              "
              :key="activeRequest.bodyType"
              v-model="activeRequest.body"
              label="Request body"
              :language="
                activeRequest.bodyType === 'json' ? 'json' : undefined
              "
            />
            <PairEditor
              v-else-if="
                activeRequest.bodyType === 'form-data' ||
                activeRequest.bodyType === 'urlencoded'
              "
              v-model="activeRequest.fields"
              label="Body fields"
            />
          </div>
          <div
            v-else-if="activePanel === 'Auth'"
            class="grid gap-3 sm:grid-cols-2"
          >
            <UFormField label="Authentication"
              ><USelect
                v-model="activeRequest.auth.type"
                :items="['none', 'bearer', 'basic', 'api-key']"
            /></UFormField>
            <UFormField
              v-if="activeRequest.auth.type === 'bearer'"
              label="Bearer token"
              ><UInput
                v-model="activeRequest.auth.token"
                type="password"
                autocomplete="off"
            /></UFormField>
            <template v-if="activeRequest.auth.type === 'basic'">
              <UFormField label="Username"
                ><UInput v-model="activeRequest.auth.username"
              /></UFormField>
              <UFormField label="Password"
                ><UInput
                  v-model="activeRequest.auth.password"
                  type="password"
                  autocomplete="off"
              /></UFormField>
            </template>
            <template v-if="activeRequest.auth.type === 'api-key'">
              <UFormField label="Key name"
                ><UInput v-model="activeRequest.auth.key"
              /></UFormField>
              <UFormField label="Key value"
                ><UInput
                  v-model="activeRequest.auth.value"
                  type="password"
                  autocomplete="off"
              /></UFormField>
              <UFormField label="Send in"
                ><USelect
                  v-model="activeRequest.auth.location"
                  :items="['header', 'query']"
              /></UFormField>
            </template>
          </div>
          <div v-else-if="activePanel === 'Tests'" class="space-y-2">
            <div
              v-for="(assertion, index) in activeRequest.assertions"
              :key="index"
              class="flex flex-wrap gap-2"
            >
              <USelect
                v-model="assertion.type"
                :items="['status', 'time', 'json']"
                aria-label="Assertion type"
              />
              <UInput
                v-if="assertion.type === 'json'"
                v-model="assertion.path"
                placeholder="$.items[0].id"
                aria-label="JSON path"
              />
              <UInput
                v-model="assertion.expected"
                :placeholder="
                  assertion.type === 'status'
                    ? '200'
                    : assertion.type === 'time'
                      ? 'Maximum milliseconds'
                      : 'Expected JSON value'
                "
                aria-label="Expected value"
              />
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="ghost"
                aria-label="Remove assertion"
                @click="activeRequest.assertions.splice(index, 1)"
              />
            </div>
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              :disabled="activeRequest.assertions.length >= 50"
              @click="
                activeRequest.assertions.push({
                  type: 'status',
                  path: '',
                  expected: '200',
                })
              "
              >Add assertion</UButton
            >
          </div>
          <div v-else class="space-y-3">
            <UFormField
              label="Environment"
              help="Reference a variable with double braces in the URL, headers, auth, or body."
              ><USelect
                v-model="state.environment"
                :items="[...environments]"
            /></UFormField>
            <PairEditor
              v-model="environmentRows"
              label="Environment variables"
            />
          </div>
          <div class="flex flex-wrap gap-2 border-t border-default pt-3">
            <UButton
              v-for="format in ['curl', 'fetch', 'axios'] as const"
              :key="format"
              size="sm"
              color="neutral"
              variant="outline"
              @click="copySnippet(format)"
              >Copy {{ format }}</UButton
            >
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              @click="openShare"
              >Share link</UButton
            >
          </div>
        </section>
        <p v-else class="rounded-lg border border-default p-4 text-muted">
          Open a saved request or create one.
        </p>
        <UAlert
          v-if="currentError"
          color="error"
          title="Request failed"
          :description="currentError.message"
        >
          <template v-if="currentError.canProxy" #actions>
            <UButton
              v-if="proxyAvailable"
              color="neutral"
              variant="outline"
              @click="send(true)"
              >{{
                customProxy
                  ? 'Send via custom proxy'
                  : 'Send via DevDeck proxy'
              }}</UButton
            >
            <UButton v-else to="/settings" color="neutral" variant="outline"
              >Configure a proxy</UButton
            >
          </template>
        </UAlert>
        <section
          v-if="currentResult"
          aria-label="Response"
          class="space-y-3 rounded-xl border border-default bg-default p-3 sm:p-4"
        >
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="font-semibold">Response</h2>
            <UBadge
              :color="
                currentResult.status >= 400
                  ? 'error'
                  : currentResult.status >= 300
                    ? 'warning'
                    : 'success'
              "
              >{{ currentResult.status }}
              {{ currentResult.statusText }}</UBadge
            >
            <span class="rounded bg-muted px-2 py-1 text-xs text-muted"
              ><span class="sr-only">Duration </span
              >{{ currentResult.milliseconds }} ms</span
            >
            <span class="rounded bg-muted px-2 py-1 text-xs text-muted"
              ><span class="sr-only">Size </span
              >{{ currentResult.bytes.toLocaleString() }} bytes</span
            >
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              @click="
                copy(
                  responsePanel === 'Pretty'
                    ? currentResult.pretty
                    : currentResult.text,
                ).catch(report)
              "
              >Copy body</UButton
            >
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              @click="
                download(
                  currentResult.raw ?? currentResult.text,
                  currentResult.json
                    ? 'response.json'
                    : currentResult.raw &&
                        !currentResult.raw.type.startsWith('text/')
                      ? 'response.bin'
                      : 'response.txt',
                )
              "
              >Download</UButton
            >
          </div>
          <div
            class="flex flex-wrap gap-1 border-b border-default pb-2"
            role="group"
            aria-label="Response views"
          >
            <UButton
              v-for="panel in responsePanels"
              :key="panel"
              size="sm"
              color="neutral"
              :variant="responsePanel === panel ? 'soft' : 'ghost'"
              :aria-pressed="responsePanel === panel"
              @click="responsePanel = panel"
              >{{ panel }}</UButton
            >
          </div>
          <Editor
            v-if="responsePanel === 'Pretty' || responsePanel === 'Raw'"
            :key="responsePanel + String(currentResult.json)"
            readonly
            label="Response body"
            :model-value="
              responsePanel === 'Pretty'
                ? currentResult.pretty
                : currentResult.text
            "
            :language="
              responsePanel === 'Pretty' && currentResult.json
                ? 'json'
                : undefined
            "
          />
          <dl
            v-else-if="responsePanel === 'Headers'"
            class="grid gap-2 text-sm"
          >
            <div
              v-for="[name, value] in currentResult.headers"
              :key="name"
              class="grid grid-cols-[minmax(6rem,1fr)_2fr] gap-2 border-b border-default py-1"
            >
              <dt class="break-all font-semibold">{{ name }}</dt>
              <dd class="break-all">{{ value }}</dd>
            </div>
          </dl>
          <ul v-else class="space-y-2 text-sm">
            <li v-if="!currentResult.tests.length" class="text-muted">
              No assertions configured.
            </li>
            <li
              v-for="(test, index) in currentResult.tests"
              :key="index"
              class="flex items-center gap-2"
            >
              <UBadge :color="test.pass ? 'success' : 'error'">{{
                test.pass ? 'Pass' : 'Fail'
              }}</UBadge>{{ test.type }} {{ test.path }} {{ test.expected }}
            </li>
          </ul>
        </section>
        <section
          v-else-if="request && !currentError"
          aria-label="Response"
          class="rounded-xl border border-dashed border-default bg-muted/30 px-4 py-8 text-center"
        >
          <UIcon name="i-lucide-terminal" class="mb-2 size-5 text-muted" />
          <h2 class="font-semibold">Response</h2>
          <p class="mt-1 text-sm text-muted" role="status">
            {{
              sending
                ? 'Sending request…'
                : 'Send a request to view its response here.'
            }}
          </p>
        </section>
      </div>
    </div>
    <UModal
      v-model:open="curlOpen"
      title="Import cURL"
      description="Paste one cURL command to create a request."
    >
      <template #body
        ><UTextarea
          v-model="curlText"
          :rows="7"
          class="w-full"
          aria-label="cURL command"
        />
        <p v-if="transferError" role="alert" class="mt-2 text-error">
          {{ transferError }}
        </p></template
      >
      <template #footer
        ><UButton @click="importCurl">Create request</UButton></template
      >
    </UModal>
    <UModal
      v-model:open="shareOpen"
      title="Share request"
      description="Anyone with the link can read its contents. The default link includes the destination origin and field names."
    >
      <template #body>
        <div class="space-y-3">
          <USwitch
            v-model="includeSecrets"
            label="Include values and authentication"
            @update:model-value="shareUrl = ''"
          />
          <p v-if="includeSecrets" class="text-warning">
            Review the URL, body, header values, and credentials before
            sharing.
          </p>
          <UInput
            v-if="shareUrl"
            :model-value="shareUrl"
            readonly
            aria-label="Share URL"
            class="w-full"
          />
          <p v-if="transferError" role="alert" class="text-error">
            {{ transferError }}
          </p>
        </div>
      </template>
      <template #footer
        ><UButton @click="createShare">Create link</UButton
        ><UButton
          v-if="shareUrl"
          variant="outline"
          @click="copy(shareUrl).catch(report)"
          >Copy link</UButton
        ></template
      >
    </UModal>
    <UModal
      v-model:open="historyOpen"
      title="Request history"
      description="View the last 50 completed requests."
    >
      <template #body>
        <p v-if="!historyEntries.length" class="text-muted">
          No requests sent yet.
        </p>
        <ul v-else class="max-h-80 space-y-2 overflow-auto">
          <li
            v-for="(entry, index) in historyEntries"
            :key="entry.at + ':' + index"
          >
            <button
              class="w-full rounded p-2 text-left hover:bg-muted"
              type="button"
              @click="openFromHistory(entry.id)"
            >
              <strong>{{ entry.method }} {{ entry.status }}</strong>
              {{ entry.name
              }}<span class="block break-all text-xs text-muted"
                >{{ entry.url }} ·
                {{ new Date(entry.at).toLocaleString() }}</span
              >
            </button>
          </li>
        </ul>
      </template>
    </UModal>
  </div>
</template>
