<script setup lang="ts">
import type { WorkspaceToolSlug } from '../catalog'
import { detectImageMime } from '../utils/encoding'
import {
  initialState,
  toolModes,
  type ToolJob,
  type ToolResult,
} from '../utils/types'
import { toolStateSchema } from '~~/shared/toolbox'

const props = defineProps<{
  slug: WorkspaceToolSlug
  label: string
  sample: string
}>()
const CodeEditor = defineAsyncComponent(() => import('./CodeEditor.vue'))
const JsonTree = defineAsyncComponent(() => import('./JsonTree.vue'))
const CronBuilder = defineAsyncComponent(() => import('./CronBuilder.vue'))
const toast = useToast()
const db = getDatabase()
const initial = () => {
  const value = initialState(props.slug, props.sample)
  if (props.slug === 'cron-explainer') value.zones = 'UTC'
  return value
}
const state = reactive(initial())
const secret = ref('')
const claims = ref('{\n  "sub": "example-user"\n}')
const file = shallowRef<File>()
const fileInput = useTemplateRef<HTMLInputElement>('file-input')
const result = shallowRef<ToolResult>()
const error = ref('')
const inputCode = useTemplateRef<{
  goToLine: (line: number, column: number) => void
}>('input-code')
const errorLocation = computed(() => {
  const match = /\bline (\d+),?\s+column (\d+)/i.exec(error.value)
  return match
    ? { line: Number(match[1]), column: Number(match[2]) }
    : undefined
})
type Transfer = { target: 'json-formatter' | 'jwt-decoder'; input: string }
const handoff = useState<Transfer | undefined>('toolbox-handoff')
const pendingHandoff = shallowRef<Transfer>()
const storageError = ref('')
const ready = ref(false)
const running = ref(false)
const preview = ref('')
const mime = ref('')
const decodedUrl = ref('')
let generation = 0
let worker: Worker | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let abortRun: (() => void) | undefined
let disposed = false
let saveTimer: ReturnType<typeof setTimeout> | undefined

const modes = computed(() => toolModes[props.slug] ?? [])
const liveRegex = computed(() => props.slug === 'regex-tester')
const outputTarget = computed<Transfer['target'] | undefined>(() => {
  if (!result.value?.text) return
  if (props.slug === 'base64' && state.mode === 'Decode text')
    return 'json-formatter'
  if (props.slug === 'jwt-decoder' && state.mode === 'Encode with HS256')
    return 'jwt-decoder'
  return undefined
})
async function sendResult() {
  if (!outputTarget.value || !result.value?.text) return
  handoff.value = { target: outputTarget.value, input: result.value.text }
  if (outputTarget.value !== props.slug)
    await navigateTo('/tools/' + outputTarget.value)
}
function acceptHandoff(transfer: Transfer) {
  state.mode =
    transfer.target === 'jwt-decoder' ? 'Verify with HS256' : 'Format'
  state.input = transfer.input
  pendingHandoff.value = undefined
}
watch([ready, handoff], ([loaded, transfer]) => {
  if (!loaded || transfer?.target !== props.slug) return
  handoff.value = undefined
  if (
    state.input.trim() &&
    state.input !== props.sample &&
    state.input !== transfer.input
  )
    pendingHandoff.value = transfer
  else acceptHandoff(transfer)
})
function runShortcut(event: KeyboardEvent) {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    if (!running.value) void run()
  }
}
const encodingJwt = computed(
  () => props.slug === 'jwt-decoder' && state.mode === 'Encode with HS256',
)
const inputLabel = computed(() =>
  encodingJwt.value ? 'JWT claims (JSON)' : props.label,
)
const editorInput = computed({
  get: () => (encodingJwt.value ? claims.value : state.input),
  set: (value: string) => {
    if (encodingJwt.value) claims.value = value
    else state.input = value
  },
})
const isFileMode = computed(
  () => props.slug === 'base64' && state.mode === 'Encode file',
)
const inputLanguage = computed(() =>
  props.slug === 'json-formatter' || encodingJwt.value ? 'json' : undefined,
)
const outputLanguage = computed(() => {
  if (props.slug === 'text-diff') return 'diff'
  if (props.slug === 'jwt-decoder')
    return encodingJwt.value ? undefined : 'json'
  if (props.slug === 'json-formatter') {
    if (state.mode === 'YAML') return 'yaml'
    if (!['CSV', 'Validate'].includes(state.mode)) return 'json'
  }
  return undefined
})
const compactInput = computed(() =>
  ['uuid-generator', 'timestamp-converter', 'cron-explainer'].includes(
    props.slug,
  ),
)

onMounted(async () => {
  try {
    const saved = await db.toolStates.get(props.slug)
    if (saved && !disposed)
      Object.assign(state, toolStateSchema.parse(saved.value))
  } catch {
    storageError.value =
      'Browser storage is unavailable. Changes may be lost on reload.'
  } finally {
    if (!disposed) ready.value = true
  }
})

function snapshot() {
  return {
    ...toRaw(state),
    savedPatterns: state.savedPatterns.map((item) => ({ ...item })),
  }
}

function persist() {
  if (!ready.value) return
  clearTimeout(saveTimer)
  saveTimer = undefined
  const value = snapshot()
  void db.toolStates.put({ id: props.slug, value }).catch(() => {
    storageError.value =
      'Could not save this tool’s settings in browser storage.'
  })
}

function releaseResult() {
  if (decodedUrl.value) URL.revokeObjectURL(decodedUrl.value)
  decodedUrl.value = ''
  preview.value = ''
  mime.value = ''
  result.value = undefined
}
function cancel() {
  generation++
  abortRun?.()
  abortRun = undefined
  clearTimeout(timer)
  worker?.terminate()
  worker = undefined
  running.value = false
}
async function run() {
  cancel()
  releaseResult()
  error.value = ''
  const current = generation
  running.value = true
  try {
    const { wrap, transfer } = await import('comlink')
    const buffer = isFileMode.value
      ? await file.value?.arrayBuffer()
      : undefined
    if (current !== generation) return
    const currentWorker = new Worker(
      new URL('../workers/tool.worker.ts', import.meta.url),
      { type: 'module' },
    )
    worker = currentWorker
    const work = wrap<(job: ToolJob) => Promise<ToolResult>>(currentWorker)
    const job = {
      slug: props.slug,
      state: { ...snapshot(), input: editorInput.value },
      file: buffer,
      secret: secret.value,
    }
    const response = await Promise.race([
      work(buffer ? transfer(job, [buffer]) : job),
      new Promise<never>((_, reject) => {
        abortRun = () => reject(new Error('Processing cancelled.'))
        timer = setTimeout(
          () =>
            reject(
              new Error(
                liveRegex.value
                  ? 'This pattern took too long. Simplify it or use less test text.'
                  : 'Processing took too long. Try a smaller input.',
              ),
            ),
          liveRegex.value ? 2000 : 20000,
        )
        currentWorker.onerror = () =>
          reject(
            new Error(
              'The processing worker could not start. Reload and try again.',
            ),
          )
      }),
    ])
    if (current !== generation) return
    if (response.decoded) {
      mime.value = detectImageMime(response.decoded)
      decodedUrl.value = URL.createObjectURL(
        new Blob([response.decoded], {
          type: mime.value || 'application/octet-stream',
        }),
      )
      preview.value = mime.value ? decodedUrl.value : ''
    }
    result.value = response
  } catch (failure) {
    if (current === generation)
      error.value =
        failure instanceof Error
          ? failure.message
          : 'Could not process this input.'
  } finally {
    if (current === generation) cancel()
  }
}
const rerun = useDebounceFn(
  () => {
    if (ready.value && liveRegex.value && state.pattern) void run()
  },
  250,
  { maxWait: 1000 },
)
watch(
  () => [
    state.input,
    state.secondary,
    state.mode,
    state.pattern,
    state.flags,
    state.replacement,
    state.urlSafe,
    state.zones,
    state.savedPatterns,
  ],
  () => {
    cancel()
    releaseResult()
    error.value = ''
    if (ready.value) {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(persist, 350)
      void rerun()
    }
  },
  { flush: 'sync' },
)
watch(ready, (value) => {
  if (value) void rerun()
})
watch(
  [claims, secret],
  () => {
    cancel()
    releaseResult()
    error.value = ''
  },
  { flush: 'sync' },
)

function clear() {
  Object.assign(state, initialState(props.slug), {
    zones: initial().zones,
    savedPatterns: state.savedPatterns,
  })
  secret.value = ''
  claims.value = ''
  file.value = undefined
  if (fileInput.value) fileInput.value.value = ''
  cancel()
  releaseResult()
  error.value = ''
  persist()
}
function applyPattern(saved: { pattern: string; flags: string }) {
  state.pattern = saved.pattern
  state.flags = saved.flags
}
function savePattern() {
  if (
    !state.pattern ||
    state.savedPatterns.some(
      (item) => item.pattern === state.pattern && item.flags === state.flags,
    )
  )
    return
  if (state.savedPatterns.length >= 50) {
    toast.add({
      title: 'Remove a saved pattern before adding another',
      color: 'warning',
    })
    return
  }
  state.savedPatterns = [
    ...state.savedPatterns,
    { pattern: state.pattern, flags: state.flags },
  ]
}
function chooseFile(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0]
  cancel()
  releaseResult()
  error.value = ''
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: 'Copied to clipboard', color: 'success' })
  } catch {
    toast.add({
      title: 'Clipboard access unavailable',
      description: 'Select and copy the text manually.',
      color: 'error',
    })
  }
}
const fileName = computed(
  () =>
    ({
      'image/png': 'decoded.png',
      'image/jpeg': 'decoded.jpg',
      'image/gif': 'decoded.gif',
      'image/webp': 'decoded.webp',
    })[mime.value] ?? 'decoded.bin',
)
function saveOnExit() {
  if (saveTimer) persist()
}
useEventListener('pagehide', saveOnExit)
onBeforeUnmount(() => {
  disposed = true
  if (saveTimer) persist()
  ready.value = false
  cancel()
  releaseResult()
})
</script>

<template>
  <p v-if="!ready" role="status" class="text-muted">
    Loading local workspace…
  </p>
  <div v-else class="space-y-5" @keydown.capture="runShortcut">
    <div
      v-if="pendingHandoff"
      role="group"
      aria-label="Replace current input"
      class="space-y-2 rounded-lg border border-default bg-muted p-3 text-sm"
    >
      <p>
        This tool has an existing draft. Replace it with the result you sent?
      </p>
      <div class="flex gap-2">
        <UButton size="xs" @click="acceptHandoff(pendingHandoff)"
          >Replace draft</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          @click="pendingHandoff = undefined"
          >Keep draft</UButton
        >
      </div>
    </div>
    <UAlert v-if="storageError" color="warning" :description="storageError" />
    <div class="flex flex-wrap items-end gap-3">
      <UFormField v-if="modes.length > 1" label="Operation">
        <USelect v-model="state.mode" :items="modes" class="min-w-36" />
      </UFormField>
      <USwitch
        v-if="slug === 'base64'"
        v-model="state.urlSafe"
        label="URL-safe alphabet"
        class="mb-2"
      />
      <UFormField
        v-if="slug === 'jwt-decoder' && state.mode !== 'Decode'"
        label="Signing secret"
        help="Used for this run only."
      >
        <UInput v-model="secret" type="password" autocomplete="off" />
      </UFormField>
      <UFormField
        v-if="slug === 'timestamp-converter' || slug === 'cron-explainer'"
        :label="
          slug === 'cron-explainer'
            ? 'Time zone'
            : 'Time zones (comma-separated)'
        "
      >
        <UInput v-model="state.zones" class="w-full sm:min-w-70" />
      </UFormField>
      <div class="ml-auto flex gap-2">
        <UButton variant="outline" color="neutral" @click="clear"
          >Clear</UButton
        >
        <UButton
          :loading="running"
          title="Ctrl+Enter or Cmd+Enter"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          @click="run"
          >{{
            encodingJwt
              ? 'Encode'
              : slug === 'uuid-generator'
                ? 'Generate'
                : 'Run'
          }}</UButton
        >
      </div>
    </div>

    <CronBuilder v-if="slug === 'cron-explainer'" v-model="state.input" />

    <div v-if="liveRegex" class="space-y-3">
      <div class="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <div class="space-y-2">
          <label for="regex-pattern" class="text-sm font-medium"
            >Pattern</label
          >
          <CodeEditor
            id="regex-pattern"
            v-model="state.pattern"
            label="Pattern"
            language="regex"
            class="tool-editor-short"
          />
        </div>
        <UFormField label="Flags" help="g i m s u v y d">
          <UInput v-model="state.flags" />
        </UFormField>
      </div>
      <UFormField v-if="state.mode === 'Replace'" label="Replacement">
        <UInput v-model="state.replacement" />
      </UFormField>
      <div class="flex flex-wrap gap-2">
        <UButton
          size="sm"
          variant="outline"
          color="neutral"
          icon="i-lucide-bookmark"
          :disabled="!state.pattern"
          @click="savePattern"
          >Save pattern</UButton
        >
        <UFieldGroup
          v-for="(pattern, index) in state.savedPatterns"
          :key="pattern.pattern + '\u0000' + pattern.flags"
        >
          <UButton
            size="sm"
            variant="soft"
            class="max-w-48 truncate"
            :title="pattern.pattern"
            @click="applyPattern(pattern)"
            >/{{ pattern.pattern }}/{{ pattern.flags }}</UButton
          >
          <UButton
            size="sm"
            variant="soft"
            icon="i-lucide-x"
            :aria-label="'Remove saved pattern ' + (index + 1)"
            @click="
              state.savedPatterns = state.savedPatterns.filter(
                (_, i) => i !== index,
              )
            "
          />
        </UFieldGroup>
      </div>
    </div>

    <div
      class="grid min-w-0 gap-5"
      :class="slug === 'text-diff' ? '' : 'lg:grid-cols-2'"
    >
      <div
        class="grid min-w-0 gap-3"
        :class="slug === 'text-diff' ? 'lg:grid-cols-2' : ''"
      >
        <div class="min-w-0 space-y-2">
          <div class="flex h-8 items-center justify-between">
            <label for="tool-input" class="text-sm font-medium">{{
              isFileMode ? 'Choose a file' : inputLabel
            }}</label>
            <UButton
              v-if="!isFileMode"
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-lucide-copy"
              :disabled="!editorInput"
              @click="copy(editorInput)"
              >Copy input</UButton
            >
          </div>
          <div
            v-if="error"
            class="rounded-lg border border-error/30 bg-error/5 p-2 text-sm text-error"
            role="alert"
          >
            {{ error }}
            <UButton
              v-if="errorLocation"
              size="xs"
              color="error"
              variant="ghost"
              @click="
                inputCode?.goToLine(errorLocation.line, errorLocation.column)
              "
              >Go to line {{ errorLocation.line }}</UButton
            >
          </div>
          <input
            v-if="isFileMode"
            id="tool-input"
            ref="file-input"
            type="file"
            class="block max-w-full rounded border border-default p-2"
            @change="chooseFile"
          />
          <UInput
            v-else-if="compactInput"
            id="tool-input"
            v-model="state.input"
            class="w-full"
            @keydown.enter.prevent="run"
          />
          <CodeEditor
            v-else
            id="tool-input"
            ref="input-code"
            :key="inputLanguage"
            v-model="editorInput"
            :label="inputLabel"
            :language="inputLanguage"
            :highlights="result?.matches"
          />
        </div>
        <div v-if="slug === 'text-diff'" class="min-w-0 space-y-2">
          <div class="flex h-8 items-center justify-between">
            <label for="tool-secondary" class="text-sm font-medium"
              >Modified text</label
            >
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-lucide-copy"
              :disabled="!state.secondary"
              @click="copy(state.secondary)"
              >Copy modified</UButton
            >
          </div>
          <CodeEditor
            id="tool-secondary"
            v-model="state.secondary"
            label="Modified text"
          />
        </div>
      </div>
      <section aria-label="Result" class="min-w-0 space-y-2">
        <span role="status" class="sr-only">{{
          running ? 'Processing input' : result ? 'Result ready' : ''
        }}</span>
        <div class="flex h-8 items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-sm font-medium">Result</span
            ><UBadge v-if="result?.expired" color="error">Expired</UBadge>
          </div>
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            icon="i-lucide-copy"
            :disabled="!result?.text"
            @click="copy(result?.text ?? '')"
            >Copy result</UButton
          >
        </div>
        <UButton
          v-if="outputTarget"
          size="xs"
          variant="soft"
          @click="sendResult"
          >{{
            outputTarget === 'jwt-decoder'
              ? 'Send to Verify'
              : 'Send to JSON formatter'
          }}</UButton
        >
        <JsonTree v-if="result?.tree" :rows="result.tree" />
        <CodeEditor
          v-else
          :key="outputLanguage"
          :model-value="result?.text ?? ''"
          label="Result text"
          :language="outputLanguage"
          readonly
        />
        <div v-if="decodedUrl" class="space-y-3">
          <UButton
            :href="decodedUrl"
            :download="fileName"
            icon="i-lucide-download"
            >Download decoded file</UButton
          >
          <img
            v-if="preview"
            :src="preview"
            alt="Decoded image preview"
            class="max-h-80 max-w-full rounded border border-default"
          />
        </div>
      </section>
    </div>

    <div
      v-if="liveRegex && result?.matches"
      class="grid gap-4 lg:grid-cols-2"
    >
      <section class="min-w-0 rounded-lg border border-default p-4">
        <h2 class="mb-2 font-semibold">Matches and groups</h2>
        <p class="mb-2 text-sm text-muted">
          {{ result.matches.length
          }}{{ result.matchLimitReached ? '+' : '' }} matches.
          <span v-if="result.matches.length > 100"
            >Showing the first 100 in the table.</span
          >
        </p>
        <div v-if="result.matches.length" class="max-h-64 overflow-auto">
          <table class="w-full text-left text-sm">
            <thead class="sticky top-0 bg-default">
              <tr>
                <th scope="col" class="p-1">Index</th>
                <th scope="col" class="p-1">Match</th>
                <th scope="col" class="p-1">Capture groups</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in result.matches.slice(0, 100)"
                :key="item.start"
              >
                <td class="p-1">{{ item.start }}</td>
                <td class="p-1 break-all">
                  {{ item.value.slice(0, 200) || '(empty)' }}
                </td>
                <td class="p-1 break-all">
                  {{
                    item.groups
                      .slice(0, 20)
                      .map((group) => group.slice(0, 100))
                      .join(' · ') || '—'
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section
        v-if="result.explanation"
        class="min-w-0 rounded-lg border border-default p-4"
      >
        <h2 class="mb-2 font-semibold">Pattern explanation</h2>
        <pre class="max-h-64 overflow-auto text-sm whitespace-pre-wrap">{{
          result.explanation
        }}</pre>
      </section>
    </div>
  </div>
</template>
