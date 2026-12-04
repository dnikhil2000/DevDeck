<script setup lang="ts">
import { liveQuery } from 'dexie'
import { VueDraggable } from 'vue-draggable-plus'
import { getDatabase } from '~/utils/database'
import { rememberOverviewItem } from '~/utils/overview-activity'
import {
  field,
  fieldTypes,
  locales,
  project,
  projectSchema,
  resource,
  segment,
  type Dataset,
  type Field,
  type Project,
} from '~~/shared/mock/schema'
import { infer, openApi } from '~~/shared/mock/exports'
import { buildRequest, makeRequest } from '~/modules/playground/request'
import { snippet } from '~/modules/playground/transfer'
import { startMock } from './transport'
import SimulationFields from './SimulationFields.vue'
import PublishMock from './PublishMock.vue'
import { useVirtualizer } from '@tanstack/vue-virtual'

const Editor = defineAsyncComponent(
  () => import('~/modules/toolbox/components/CodeEditor.vue'),
)
const db = getDatabase()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const slugInput = useTemplateRef<{ inputRef?: HTMLInputElement }>('slug-input')
const inlinePageAction = useMediaQuery('(max-width: 767px)')
const items = ref<{ slug: string; name: string }[]>([])
const draft = ref<Project>()
const savedSlug = ref('')
const newSlug = ref('')
const resourceIndex = ref(0)
const source = ref('')
const error = ref('')
const status = ref('Starting')
const reload = ref(false)
const waiting = ref(false)
const data = shallowRef<Dataset>({})
const display = ref('Table')
const selected = computed(() => draft.value?.resources[resourceIndex.value])
const rows = computed(() =>
  selected.value ? (data.value[selected.value.name] ?? []) : [],
)
const scroll = useTemplateRef<HTMLElement>('scroll')
const virtualizer = useVirtualizer(
  computed(() => ({
    count: rows.value.length,
    getScrollElement: () => scroll.value,
    estimateSize: () => 36,
    overscan: 8,
  })),
)
const jsonPreview = computed(() =>
  display.value === 'JSON' ? JSON.stringify(rows.value, null, 2) : '',
)
const activeEndpoint = ref('')
const response = ref('')
const sampleId = ref(1)
const methodList = [
  'GET list',
  'GET record',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
] as const
const endpoints = computed(() =>
  selected.value
    ? methodList.map((label) => {
        const method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' =
          label === 'GET list' || label === 'GET record' ? 'GET' : label
        const detail = label !== 'GET list' && label !== 'POST'
        const name = selected.value!.name
        const prefix = '/mock/' + savedSlug.value + '/' + name
        return {
          label,
          method,
          path: prefix + (detail ? '/:id' : ''),
          key: method + ' ' + name + (detail ? '/:id' : ''),
          url: prefix + (detail ? '/' + (sampleId.value ?? 1) : ''),
          detail,
        }
      })
    : [],
)
const endpoint = computed(() =>
  endpoints.value.find((item) => item.key === activeEndpoint.value),
)
watch(
  () => endpoint.value?.key,
  () => {
    response.value = ''
  },
)
const override = computed(() =>
  endpoint.value ? draft.value?.overrides[endpoint.value.key] : undefined,
)
const enumText = (field: Field) => field.values.join(', ')
const exportLabels = {
  schema: 'Project JSON',
  openapi: 'OpenAPI 3.1',
  all: 'Combined JSON',
  resource: 'Resource JSON',
  db: 'db.json',
  csv: 'Resource CSV',
}
function updateEnum(field: Field, event: Event) {
  field.values = (event.target as HTMLInputElement).value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
}
let subscription: { unsubscribe(): void } | undefined
let controller: ServiceWorkerContainer | undefined
let job: Worker | undefined
let unsubscribeItems: (() => void) | undefined
let disposed = false

function activeWorker() {
  if (controller?.controller) {
    status.value = 'Ready'
    reload.value = false
  }
}
async function connect() {
  status.value = 'Starting'
  try {
    await startMock()
    if (navigator.serviceWorker.controller) status.value = 'Ready'
    else {
      status.value = 'Reload required'
      reload.value = true
    }
  } catch (error) {
    status.value =
      error instanceof Error ? error.message : 'Local worker failed.'
  }
}
onMounted(() => {
  const index = liveQuery(() => db.mockProjects.toArray()).subscribe({
    next: (rows) => {
      items.value = rows.map((row) => ({
        slug: row.slug,
        name: row.value.name,
      }))
      if (route.query.new === '1') return
      if (!draft.value) {
        const slug =
          typeof route.query.project === 'string'
            ? route.query.project
            : rows[0]?.slug
        if (slug) void select(slug, typeof route.query.project === 'string')
      }
    },
    error: () => {
      error.value = 'Browser storage is unavailable.'
    },
  })
  unsubscribeItems = () => index.unsubscribe()
  controller = navigator.serviceWorker
  controller?.addEventListener('controllerchange', activeWorker)
  void connect()
  if (route.query.new === '1')
    void nextTick(() => slugInput.value?.inputRef?.focus())
})
watch(
  () => route.query.project,
  (slug) => {
    if (typeof slug === 'string') void select(slug)
  },
)
onBeforeUnmount(() => {
  disposed = true
  unsubscribeItems?.()
  subscription?.unsubscribe()
  controller?.removeEventListener('controllerchange', activeWorker)
  job?.terminate()
})
function observe(slug: string) {
  subscription?.unsubscribe()
  data.value = {}
  subscription = liveQuery(() => db.mockData.get(slug)).subscribe({
    next: (row) => {
      data.value = row?.rows ?? {}
    },
    error: () => {
      error.value = 'Could not read mock data.'
    },
  })
}
async function select(slug: string, opened = true) {
  if (waiting.value) return
  try {
    const item = await db.mockProjects.get(slug)
    if (!item || disposed) return
    draft.value = projectSchema.parse(item.value)
    if (opened) rememberOverviewItem('mock', slug)
    savedSlug.value = slug
    resourceIndex.value = 0
    activeEndpoint.value = ''
    response.value = ''
    error.value = ''
    observe(slug)
  } catch (e) {
    showError(e)
  }
}
function showError(failure: unknown) {
  error.value =
    failure instanceof Error ? failure.message : 'Mock operation failed.'
}
function setDraft(value: Project) {
  subscription?.unsubscribe()
  draft.value = value
  savedSlug.value = ''
  newSlug.value = ''
  resourceIndex.value = 0
  activeEndpoint.value = ''
  response.value = ''
  data.value = {}
  error.value = ''
}
function create() {
  try {
    setDraft(project(segment.parse(newSlug.value.trim())))
    if (route.query.new === '1') {
      const query = { ...route.query }
      delete query.new
      void router.replace({ query })
    }
  } catch {
    error.value =
      'Use a unique project slug, starting with a lowercase letter and followed by letters, numbers or dashes.'
  }
}
function projectValue() {
  return projectSchema.parse(JSON.parse(JSON.stringify(draft.value)))
}
async function save(regenerate: boolean, seed?: number, snapshot?: Project) {
  if (waiting.value) return
  waiting.value = true
  error.value = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const value = snapshot ?? projectValue()
    if (seed !== undefined) value.seed = seed
    if (
      savedSlug.value !== value.slug &&
      (await db.mockProjects.get(value.slug))
    )
      throw new Error('A project already uses this slug.')
    if (regenerate) {
      const { wrap } = await import('comlink')
      if (disposed) return
      job = new Worker(new URL('./generate.worker.ts', import.meta.url), {
        type: 'module',
      })
      const run = wrap<(project: Project) => Promise<Dataset>>(job)
      const rows = await Promise.race([
        run(value),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  'Generation timed out. Reduce the schema or record counts.',
                ),
              ),
            30000,
          )
          job!.onerror = () =>
            reject(
              new Error(
                'Could not start generation worker. Reload and try again.',
              ),
            )
        }),
      ])
      if (disposed) return
      await db.transaction('rw', db.mockProjects, db.mockData, async () => {
        await db.mockProjects.put({
          slug: value.slug,
          value,
          updatedAt: Date.now(),
        })
        await db.mockData.put({ slug: value.slug, rows })
      })
    } else
      await db.mockProjects.put({
        slug: value.slug,
        value,
        updatedAt: Date.now(),
      })
    if (draft.value && !snapshot) draft.value.seed = value.seed
    if (savedSlug.value !== value.slug) {
      rememberOverviewItem('mock', value.slug)
      savedSlug.value = value.slug
      observe(value.slug)
    }
    toast.add({
      title: regenerate ? 'Mock data generated' : 'Project saved',
      color: 'success',
    })
  } catch (e) {
    showError(e)
  } finally {
    clearTimeout(timer)
    job?.terminate()
    job = undefined
    waiting.value = false
  }
}
async function resetData() {
  try {
    const stored = await db.mockProjects.get(savedSlug.value)
    if (stored) await save(true, undefined, projectSchema.parse(stored.value))
  } catch (error) {
    showError(error)
  }
}
function regenerate() {
  if (draft.value) void save(true, (draft.value.seed + 1) % 2147483648)
}
function addResource() {
  if (!draft.value || draft.value.resources.length >= 15) return
  let i = draft.value.resources.length + 1
  while (draft.value.resources.some((r) => r.name === 'resource-' + i)) i++
  draft.value.resources.push(resource('resource-' + i))
  resourceIndex.value = draft.value.resources.length - 1
}
function removeResource() {
  if (!draft.value || draft.value.resources.length < 2) return
  draft.value.resources.splice(resourceIndex.value, 1)
  resourceIndex.value = 0
}
function addField() {
  if (!selected.value || selected.value.fields.length >= 40) return
  let i = selected.value.fields.length
  while (selected.value.fields.some((f) => f.name === 'field' + i)) i++
  selected.value.fields.push(field('field' + i))
}
function moveField(index: number, offset: number) {
  const fields = selected.value?.fields
  if (!fields || !fields[index + offset]) return
  const item = fields.splice(index, 1)[0]!
  fields.splice(index + offset, 0, item)
}
function updateOverride(checked: boolean) {
  if (!endpoint.value || !draft.value) return
  const key = endpoint.value.key
  if (checked) draft.value.overrides[key] = { ...draft.value.simulation }
  else
    draft.value.overrides = Object.fromEntries(
      Object.entries(draft.value.overrides).filter(([name]) => name !== key),
    )
}
async function chooseImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    if (file.size > 5 * 1024 * 1024)
      throw new Error('Choose a JSON file smaller than 5 MB.')
    source.value = await file.text()
  } catch (error) {
    showError(error)
  }
}
function loadSchema(asSample: boolean) {
  try {
    const parsed = JSON.parse(source.value)
    const value = asSample
      ? infer(parsed, segment.parse(newSlug.value.trim()))
      : projectSchema.parse(parsed)
    setDraft(value)
    source.value = ''
  } catch (e) {
    showError(e)
  }
}
function download(name: string, value: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([value], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function exportFile(kind: string) {
  try {
    const value = projectValue()
    if (kind === 'csv') {
      const { default: Papa } = await import('papaparse')
      if (selected.value)
        download(
          selected.value.name + '.csv',
          Papa.unparse(
            {
              fields: selected.value.fields.map((f) => f.name),
              data: rows.value,
            },
            { escapeFormulae: true },
          ),
          'text/csv',
        )
      return
    }
    const payload =
      kind === 'schema'
        ? value
        : kind === 'openapi'
          ? openApi(value)
          : kind === 'resource'
            ? rows.value
            : data.value
    const name =
      kind === 'resource'
        ? (selected.value?.name ?? 'records')
        : kind === 'db'
          ? 'db'
          : value.slug + '-' + kind
    download(name + '.json', JSON.stringify(payload, null, 2))
  } catch (e) {
    showError(e)
  }
}
async function tryEndpoint() {
  const selectedEndpoint = endpoint.value
  if (!selectedEndpoint) return
  if (selectedEndpoint.method !== 'GET') {
    await navigateTo({
      path: '/playground',
      query: {
        mockUrl: selectedEndpoint.url,
        mockMethod: selectedEndpoint.method,
      },
    })
    return
  }
  try {
    await startMock()
    const result = await fetch(selectedEndpoint.url)
    const body = await result.text()
    if (
      endpoint.value?.key === selectedEndpoint.key &&
      endpoint.value.url === selectedEndpoint.url
    )
      response.value = result.status + ' ' + result.statusText + '\n' + body
  } catch (e) {
    showError(e)
  }
}
function playgroundLink() {
  return {
    path: '/playground',
    query: { mockUrl: endpoint.value?.url, mockMethod: endpoint.value?.method },
  }
}
async function copy(format: 'curl' | 'fetch' | 'axios') {
  if (!endpoint.value) return
  try {
    const built = buildRequest(
      makeRequest({
        method: endpoint.value.method,
        url: new URL(endpoint.value.url, location.origin).href,
      }),
      [],
    )
    await navigator.clipboard.writeText(snippet(built, format))
    toast.add({ title: 'Copied ' + format, color: 'success' })
  } catch (e) {
    showError(e)
  }
}
function reloadPage() {
  location.reload()
}
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-5">
    <Teleport v-if="!inlinePageAction" to="#workspace-page-action">
      <UButton
        size="sm"
        icon="i-lucide-plus"
        :disabled="waiting"
        @click="slugInput?.inputRef?.focus()"
      >
        New mock project
      </UButton>
    </Teleport>
    <section
      aria-label="Mock projects"
      class="space-y-4 rounded-xl border border-default bg-muted/40 p-4 sm:p-5"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm text-muted">
          Build schemas, generate test data, and try endpoints in this browser.
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge :color="status === 'Ready' ? 'success' : 'warning'">{{
            status
          }}</UBadge>
          <UButton v-if="reload" @click="reloadPage"
            >Reload to activate local endpoints</UButton
          >
          <UButton
            v-else-if="status !== 'Ready' && status !== 'Starting'"
            variant="outline"
            @click="connect"
            >Retry worker</UButton
          >
        </div>
      </div>
      <UAlert
        v-if="error"
        color="error"
        title="Mock API error"
        :description="error"
        role="alert"
      />
      <div class="flex flex-wrap items-end gap-3">
        <UFormField label="Saved project"
          ><USelect
            :model-value="savedSlug || undefined"
            :items="
              items.map((item) => ({ label: item.name, value: item.slug }))
            "
            placeholder="Open project"
            @update:model-value="select"
        /></UFormField>
        <UFormField label="Project slug"
          ><UInput
            ref="slug-input"
            v-model="newSlug"
            placeholder="example-project" /></UFormField
        ><UButton :disabled="waiting" @click="create">New project</UButton>
      </div>
      <details class="rounded-lg border border-default bg-default p-3">
        <summary class="cursor-pointer text-sm font-semibold">
          Import JSON
        </summary>
        <UFormField label="Choose a JSON file" class="mt-3"
          ><UInput
            type="file"
            accept=".json,application/json"
            @change="chooseImportFile"
        /></UFormField>
        <UTextarea
          v-model="source"
          aria-label="JSON to import"
          class="my-3 w-full"
          :rows="5"
        />
        <div class="flex flex-wrap gap-2">
          <UButton :disabled="waiting" @click="loadSchema(false)"
            >Import project definition</UButton
          ><UButton
            :disabled="waiting"
            variant="outline"
            @click="loadSchema(true)"
            >Infer schema from sample or db.json</UButton
          >
        </div>
      </details>
    </section>
    <p
      v-if="!draft"
      class="rounded-xl border border-dashed border-default px-5 py-10 text-center text-sm text-muted"
    >
      Open a saved project, create one from a slug, or import JSON to get
      started.
    </p>
    <template v-if="draft">
      <nav aria-label="Mock API project sections" class="flex flex-wrap gap-2">
        <a href="#mock-schema" class="mock-section-link">Schema</a>
        <a href="#mock-preview" class="mock-section-link">Data preview</a>
        <a v-if="savedSlug" href="#mock-endpoints" class="mock-section-link"
          >Endpoints</a
        >
      </nav>
      <PublishMock :project="draft" />
      <section
        id="mock-schema"
        aria-label="Project schema"
        class="min-w-0 space-y-4 rounded-xl border border-default p-4"
      >
        <h2 class="font-semibold">Project schema</h2>
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Project name"
            ><UInput v-model="draft.name"
          /></UFormField>
          <UFormField label="Faker locale"
            ><USelect v-model="draft.locale" :items="[...locales]"
          /></UFormField>
          <UFormField label="Seed"
            ><UInputNumber v-model="draft.seed" :min="0" :max="2147483647"
          /></UFormField>
          <UButton :disabled="waiting" variant="outline" @click="save(false)"
            >Save schema</UButton
          >
          <UButton :loading="waiting" @click="save(true)"
            >Generate data</UButton
          >
          <UButton :disabled="waiting" variant="outline" @click="regenerate"
            >Regenerate with next seed</UButton
          >
          <UButton
            :disabled="waiting || !savedSlug"
            variant="outline"
            @click="resetData"
            >Reset data</UButton
          >
        </div>
        <details class="rounded border border-default p-3">
          <summary class="cursor-pointer font-medium">
            Project simulation
          </summary>
          <div class="mt-3">
            <SimulationFields v-model="draft.simulation" />
          </div>
        </details>
        <div
          class="flex flex-wrap gap-2 border-b border-default pb-3"
          role="group"
          aria-label="Resources"
        >
          <UButton
            v-for="(item, index) in draft.resources"
            :key="index"
            color="neutral"
            :variant="index === resourceIndex ? 'soft' : 'outline'"
            :aria-pressed="index === resourceIndex"
            @click="resourceIndex = index"
            >{{ item.name }}</UButton
          >
          <UButton variant="outline" @click="addResource">Add resource</UButton>
        </div>
        <template v-if="selected">
          <div class="flex flex-wrap items-end gap-2">
            <UFormField label="Resource URL segment"
              ><UInput v-model="selected.name"
            /></UFormField>
            <UFormField label="Record count"
              ><UInputNumber v-model="selected.count" :min="1" :max="1000"
            /></UFormField>
            <UButton
              :disabled="draft.resources.length === 1"
              color="error"
              variant="outline"
              @click="removeResource"
              >Remove resource</UButton
            >
          </div>
          <VueDraggable
            v-model="selected.fields"
            handle=".mock-drag"
            :animation="120"
            class="space-y-2"
          >
            <div
              v-for="(item, index) in selected.fields"
              :key="index"
              class="space-y-3 rounded-lg border border-default bg-muted/25 p-3"
            >
              <div class="flex flex-wrap items-end gap-2">
                <span aria-hidden="true" class="mock-drag cursor-grab p-2"
                  >↕</span
                >
                <UFormField :label="'Field ' + (index + 1) + ' name'"
                  ><UInput v-model="item.name"
                /></UFormField>
                <UFormField label="Field type"
                  ><USelect v-model="item.type" :items="[...fieldTypes]"
                /></UFormField>
                <UFormField label="Nullable (%)"
                  ><UInputNumber v-model="item.nullable" :min="0" :max="100"
                /></UFormField>
                <UCheckbox v-model="item.unique" label="Unique" class="p-2" />
                <UButton
                  variant="ghost"
                  :aria-label="'Move ' + item.name + ' up'"
                  @click="moveField(index, -1)"
                  >↑</UButton
                >
                <UButton
                  variant="ghost"
                  :aria-label="'Move ' + item.name + ' down'"
                  @click="moveField(index, 1)"
                  >↓</UButton
                >
                <UButton
                  :aria-label="'Remove ' + item.name"
                  color="error"
                  variant="ghost"
                  @click="selected.fields.splice(index, 1)"
                  >Remove</UButton
                >
              </div>
              <div class="flex flex-wrap gap-3">
                <template v-if="item.type === 'number'">
                  <UFormField label="Minimum"
                    ><UInputNumber v-model="item.min" /></UFormField
                  ><UFormField label="Maximum"
                    ><UInputNumber v-model="item.max" /></UFormField
                  ><UFormField label="Decimals"
                    ><UInputNumber v-model="item.decimals" :min="0" :max="6"
                  /></UFormField>
                </template>
                <template
                  v-if="item.type === 'date' || item.type === 'datetime'"
                >
                  <UFormField label="From date"
                    ><UInput v-model="item.from" type="date" /></UFormField
                  ><UFormField label="To date"
                    ><UInput v-model="item.to" type="date"
                  /></UFormField>
                </template>
                <UFormField
                  v-if="item.type === 'boolean'"
                  label="True probability (%)"
                  ><UInputNumber v-model="item.probability" :min="0" :max="100"
                /></UFormField>
                <UFormField
                  v-if="item.type === 'enum'"
                  label="Allowed values (comma separated)"
                  ><UInput
                    :model-value="enumText(item)"
                    @change="updateEnum(item, $event)"
                /></UFormField>
                <UFormField
                  v-if="item.type === 'reference'"
                  label="Target resource"
                  ><USelect
                    v-model="item.target"
                    :items="draft.resources.map((item) => item.name)"
                /></UFormField>
                <UFormField v-if="item.type === 'phone'" label="Phone format"
                  ><UInput v-model="item.format" placeholder="###-###-####"
                /></UFormField>
                <UFormField v-if="item.type === 'lorem'" label="Lorem format"
                  ><USelect
                    v-model="item.lorem"
                    :items="['words', 'sentences', 'paragraphs']"
                /></UFormField>
              </div>
            </div>
          </VueDraggable>
          <UButton variant="outline" @click="addField">Add field</UButton>
        </template>
      </section>
      <section
        id="mock-preview"
        class="space-y-3 rounded-xl border border-default p-4"
        aria-label="Data preview"
      >
        <div class="flex flex-wrap items-center gap-2">
          <h2 class="mr-auto font-semibold">
            Data preview ({{ rows.length }} records)
          </h2>
          <USelect
            v-model="display"
            aria-label="Preview mode"
            :items="['Table', 'JSON']"
          />
        </div>
        <p
          v-if="!rows.length"
          class="rounded-lg border border-dashed border-default p-5 text-sm text-muted"
        >
          Generate data in the schema to preview records for this resource.
        </p>
        <Editor
          v-else-if="display === 'JSON'"
          :model-value="jsonPreview"
          label="JSON preview"
          language="json"
          readonly
        />
        <div
          v-else
          ref="scroll"
          tabindex="0"
          aria-label="Scrollable data table"
          class="max-h-80 overflow-auto"
        >
          <div role="table" class="min-w-max text-sm">
            <div role="row" class="sticky top-0 z-10 flex bg-default">
              <div
                v-for="item in selected?.fields"
                :key="item.name"
                role="columnheader"
                class="w-40 truncate border-b border-default bg-muted p-2 font-semibold"
              >
                {{ item.name }}
              </div>
            </div>
            <div
              role="rowgroup"
              class="relative"
              :style="{ height: virtualizer.getTotalSize() + 'px' }"
            >
              <div
                v-for="item in virtualizer.getVirtualItems()"
                :key="String(item.key)"
                role="row"
                class="absolute left-0 top-0 flex"
                :style="{ transform: 'translateY(' + item.start + 'px)' }"
              >
                <div
                  v-for="f in selected?.fields"
                  :key="f.name"
                  role="cell"
                  class="h-9 w-40 truncate border-b border-default p-2"
                  :title="String(rows[item.index]?.[f.name])"
                >
                  {{ String(rows[item.index]?.[f.name] ?? 'null') }}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="kind in Object.keys(
              exportLabels,
            ) as (keyof typeof exportLabels)[]"
            :key="kind"
            variant="outline"
            color="neutral"
            @click="exportFile(kind)"
            >{{ exportLabels[kind] }}</UButton
          >
        </div>
      </section>
      <section
        v-if="savedSlug"
        id="mock-endpoints"
        class="space-y-3 rounded-xl border border-default p-4"
        aria-label="Endpoint explorer"
      >
        <h2 class="font-semibold">Endpoint explorer</h2>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-for="item in endpoints"
            :key="item.key"
            color="neutral"
            :variant="activeEndpoint === item.key ? 'soft' : 'outline'"
            :aria-pressed="activeEndpoint === item.key"
            class="min-w-0 max-w-full"
            @click="activeEndpoint = item.key"
            ><UBadge
              :color="
                item.method === 'GET'
                  ? 'success'
                  : item.method === 'DELETE'
                    ? 'error'
                    : 'info'
              "
              >{{ item.method }}</UBadge
            ><span class="truncate">{{ item.path }}</span></UButton
          >
        </div>
        <template v-if="endpoint">
          <UFormField v-if="endpoint.detail" label="Record ID"
            ><UInputNumber v-model="sampleId" :min="1"
          /></UFormField>
          <USwitch
            :model-value="!!override"
            label="Override endpoint simulation"
            @update:model-value="updateOverride"
          />
          <SimulationFields v-if="override" :model-value="override" />
          <div class="flex flex-wrap gap-2">
            <UButton :disabled="status !== 'Ready'" @click="tryEndpoint"
              >Try it</UButton
            >
            <UButton :to="playgroundLink()" variant="outline"
              >Open in Playground</UButton
            >
            <UButton variant="outline" @click="copy('curl')">Copy cURL</UButton
            ><UButton variant="outline" @click="copy('fetch')"
              >Copy fetch</UButton
            ><UButton variant="outline" @click="copy('axios')"
              >Copy axios</UButton
            >
          </div>
          <pre
            v-if="response"
            aria-label="Endpoint response"
            class="max-h-60 overflow-auto rounded-lg border border-default bg-muted p-3 text-sm break-all whitespace-pre-wrap"
            >{{ response }}</pre>
        </template>
        <p v-else class="text-sm text-muted">
          Select an endpoint to try it or open it in API Playground.
        </p>
      </section>
    </template>
  </div>
</template>
