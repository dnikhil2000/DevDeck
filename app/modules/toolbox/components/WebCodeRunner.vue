<script setup lang="ts">
import CodeEditor from './CodeEditor.vue'
import { webStarters } from '../web-starters'
import { z } from 'zod'

const languages = [
  { id: 'html', label: 'HTML', file: 'index.html', icon: 'i-lucide-code-xml' },
  { id: 'css', label: 'CSS', file: 'styles.css', icon: 'i-lucide-hash' },
  {
    id: 'javascript',
    label: 'JavaScript',
    file: 'script.js',
    icon: 'i-lucide-braces',
  },
] as const
const active = ref<(typeof languages)[number]['id']>('html')
const source = reactive({
  html: '<main>\n  <h1>Hello, DevDeck!</h1>\n  <button>Click me</button>\n</main>',
  css: 'body { font-family: system-ui, sans-serif; padding: 2rem; }\nbutton { padding: .5rem 1rem; cursor: pointer; }',
  javascript:
    "document.querySelector('button').addEventListener('click', () => {\n  console.log('Button clicked');\n});",
})
const snippetSchema = z.object({
  name: z.string().min(1).max(100),
  source: z.object({
    html: z.string(),
    css: z.string(),
    javascript: z.string(),
  }),
})
const draftKey = 'devdeck.web-runner.draft'
const snippetKey = 'devdeck.web-runner.snippets'
const snippets = ref<z.infer<typeof snippetSchema>[]>([])
const snippetName = ref('')
const activeSnippet = ref('')
const snippetSearch = ref('')
const renamingSnippet = ref('')
const renameValue = ref('')
const deletingSnippet = ref('')
const starterOpen = ref(false)
const visibleSnippets = computed(() =>
  snippets.value.filter((item) =>
    item.name.toLowerCase().includes(snippetSearch.value.trim().toLowerCase()),
  ),
)
const unsavedSnippet = computed(() => {
  const saved = snippets.value.find((item) => item.name === activeSnippet.value)
  return !!saved && languages.some(({ id }) => source[id] !== saved.source[id])
})
const snippetOpen = ref(false)
const snippetStatus = ref('')
const storageReady = ref(false)
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    snippetStatus.value = 'Could not save to browser storage.'
    return false
  }
}
onMounted(() => {
  try {
    const draft = snippetSchema.shape.source
      .extend({ activeSnippet: z.string().optional() })
      .safeParse(JSON.parse(localStorage.getItem(draftKey) ?? 'null'))
    if (draft.success) {
      const { activeSnippet: openName, ...code } = draft.data
      Object.assign(source, code)
      activeSnippet.value = openName ?? ''
      snippetName.value = activeSnippet.value
    }
    const saved = z
      .array(snippetSchema)
      .safeParse(JSON.parse(localStorage.getItem(snippetKey) ?? '[]'))
    if (saved.success) snippets.value = saved.data
    if (!snippets.value.some((item) => item.name === activeSnippet.value)) {
      activeSnippet.value = ''
      snippetName.value = ''
    }
    const layout = layoutSchema.safeParse(
      JSON.parse(localStorage.getItem(layoutKey) ?? 'null'),
    )
    if (layout.success) {
      resizeSplit(layout.data.split)
      consoleOpen.value = layout.data.consoleOpen
      previewWidth.value = layout.data.previewWidth
      if (layout.data.consoleHeight !== undefined)
        resizeConsole(layout.data.consoleHeight)
    }
  } catch {
    snippetStatus.value = 'Could not read browser storage.'
  } finally {
    storageReady.value = true
  }
})
watch([source, activeSnippet], () => {
  if (storageReady.value)
    store(draftKey, { ...source, activeSnippet: activeSnippet.value })
})
function saveSnippets(next: typeof snippets.value) {
  if (!store(snippetKey, next)) return false
  snippets.value = next
  return true
}
function saveSnippet() {
  const name = snippetName.value.trim()
  if (!name) return
  const next = [
    ...snippets.value.filter((item) => item.name !== name),
    { name, source: { ...source } },
  ]
  if (saveSnippets(next)) {
    activeSnippet.value = name
    snippetStatus.value = 'Saved ' + name
    snippetOpen.value = false
  }
}
function openSnippet(snippet: z.infer<typeof snippetSchema>) {
  Object.assign(source, snippet.source)
  activeSnippet.value = snippet.name
  snippetName.value = snippet.name
  resetPreview()
  snippetOpen.value = false
}
function renameSnippet() {
  const original = renamingSnippet.value
  const name = renameValue.value.trim()
  if (
    !name ||
    (original !== name && snippets.value.some((item) => item.name === name))
  ) {
    snippetStatus.value = 'Enter a unique snippet name.'
    return
  }
  if (
    !saveSnippets(
      snippets.value.map((item) =>
        item.name === original ? { ...item, name } : item,
      ),
    )
  )
    return
  if (activeSnippet.value === original) {
    activeSnippet.value = name
    snippetName.value = name
  }
  renamingSnippet.value = ''
  snippetStatus.value = 'Renamed snippet'
}
function beginRename(name: string) {
  renamingSnippet.value = name
  renameValue.value = name
}
function duplicateSnippet(snippet: z.infer<typeof snippetSchema>) {
  let number = 1
  let name = snippet.name.slice(0, 80) + ' (copy)'
  while (snippets.value.some((item) => item.name === name)) {
    number++
    name = snippet.name.slice(0, 80) + ' (copy ' + number + ')'
  }
  if (
    saveSnippets([...snippets.value, { name, source: { ...snippet.source } }])
  )
    snippetStatus.value = 'Created ' + name
}
function deleteSnippet(name: string) {
  if (!saveSnippets(snippets.value.filter((item) => item.name !== name))) return
  if (activeSnippet.value === name) {
    activeSnippet.value = ''
    snippetName.value = ''
  }
  deletingSnippet.value = ''
  snippetStatus.value = 'Deleted ' + name
}
function loadStarter(starter: (typeof webStarters)[number]) {
  Object.assign(source, starter.source)
  activeSnippet.value = ''
  snippetName.value = ''
  starterOpen.value = false
  resetPreview()
}
function resetPreview() {
  preview.value = ''
  renderedHtml.value = ''
  messages.value = []
}
function clear() {
  Object.assign(source, { html: '', css: '', javascript: '' })
  snippetName.value = ''
  activeSnippet.value = ''
  resetPreview()
}
async function copySource() {
  await copyText(source[active.value], 'Source copied')
}
async function copyText(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text)
    snippetStatus.value = message
  } catch {
    snippetStatus.value = 'Clipboard access is unavailable.'
  }
}
function exportHtml() {
  const url = URL.createObjectURL(
    new Blob([buildHtml(false)], { type: 'text/html' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download =
    (snippetName.value.trim().replace(/[^a-z0-9_-]+/gi, '-') ||
      'devdeck-snippet') + '.html'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function runShortcut(event: KeyboardEvent) {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    run()
  }
}
const frame = useTemplateRef<HTMLIFrameElement>('frame')
const preview = ref('')
const renderedHtml = ref('')
const runNumber = ref(0)
type SourceLocation = { line: number; column: number }
const messages = ref<
  { level: string; text: string; location?: SourceLocation }[]
>([])
const javascriptEditor = shallowRef<{
  goToLine: (line: number, column: number) => void
}>()
function setJavascriptEditor(value: unknown) {
  javascriptEditor.value = value as typeof javascriptEditor.value
}
async function jumpToError(location: SourceLocation) {
  previewOnly.value = false
  active.value = 'javascript'
  await nextTick()
  javascriptEditor.value?.goToLine(location.line, location.column)
}
const live = ref(false)
const liveRun = useDebounceFn(() => {
  if (live.value) run()
}, 500)
watch(source, () => {
  if (live.value) void liveRun()
})
watch(live, (enabled) => {
  if (enabled) run()
})
const widths = [
  { label: 'Fit', value: '100%' },
  { label: 'Phone', value: '390px' },
  { label: 'Tablet', value: '768px' },
]
const previewWidth = ref('100%')
const consoleOpen = ref(true)
const split = ref(50)
const previewOnly = ref(false)
const consoleFilter = ref<'all' | 'warn' | 'error'>('all')
const consoleFilters = [
  { label: 'All', value: 'all' },
  { label: 'Warnings', value: 'warn' },
  { label: 'Errors', value: 'error' },
] as const
const visibleMessages = computed(() =>
  messages.value.filter(
    (entry) =>
      consoleFilter.value === 'all' || entry.level === consoleFilter.value,
  ),
)
const errorCount = computed(
  () => messages.value.filter((entry) => entry.level === 'error').length,
)
const layoutKey = 'devdeck.web-runner.layout'
const layoutSchema = z.object({
  split: z.number().min(28).max(72),
  consoleOpen: z.boolean(),
  previewWidth: z.enum(['100%', '390px', '768px']),
  consoleHeight: z.number().min(88).max(384).optional(),
})
const panes = useTemplateRef<HTMLElement>('panes')
const splitDrag = ref<number>()
function resizeSplit(value: number) {
  split.value = Math.max(28, Math.min(72, Math.round(value)))
}
function startSplit(event: PointerEvent) {
  if (event.button !== 0 || splitDrag.value !== undefined) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  splitDrag.value = event.pointerId
}
function moveSplit(event: PointerEvent) {
  if (event.pointerId !== splitDrag.value || !panes.value) return
  const { left, width } = panes.value.getBoundingClientRect()
  resizeSplit(((event.clientX - left) * 100) / width)
}
function stopSplit(event: PointerEvent) {
  if (event.pointerId === splitDrag.value) splitDrag.value = undefined
}
const levels = new Set(['log', 'info', 'warn', 'error'])
const minConsoleHeight = 88
const previewPanel = useTemplateRef<HTMLElement>('preview-panel')
const previewToolbar = useTemplateRef<HTMLElement>('preview-toolbar')
const { height: panelHeight } = useElementSize(previewPanel)
const { height: toolbarHeight } = useElementSize(previewToolbar)
const maxConsoleHeight = computed(() =>
  panelHeight.value
    ? Math.max(
        minConsoleHeight,
        Math.min(
          384,
          Math.floor(panelHeight.value - toolbarHeight.value - 126),
        ),
      )
    : 384,
)
const consoleHeight = ref(144)
watch([split, previewWidth, consoleOpen, consoleHeight], () => {
  if (storageReady.value)
    store(layoutKey, {
      split: split.value,
      previewWidth: previewWidth.value,
      consoleOpen: consoleOpen.value,
      consoleHeight: consoleHeight.value,
    })
})
const consoleId = useId()
const drag = shallowRef<{ pointer: number; startY: number; height: number }>()

function resizeConsole(height: number) {
  consoleHeight.value = Math.min(
    maxConsoleHeight.value,
    Math.max(minConsoleHeight, height),
  )
}
watch(maxConsoleHeight, () => resizeConsole(consoleHeight.value))

function startResize(event: PointerEvent) {
  if (event.button !== 0 || drag.value) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  drag.value = {
    pointer: event.pointerId,
    startY: event.clientY,
    height: consoleHeight.value,
  }
}

function dragResize(event: PointerEvent) {
  const start = drag.value
  if (start?.pointer === event.pointerId)
    resizeConsole(start.height + start.startY - event.clientY)
}

function stopResize(event: PointerEvent) {
  if (drag.value?.pointer === event.pointerId) drag.value = undefined
}

function run() {
  runNumber.value++
  messages.value = []
  preview.value = buildHtml(true)
  renderedHtml.value = buildHtml(false)
}
function buildHtml(sandboxed: boolean) {
  // Keep closing script tags in editor text from ending the bootstrap script.
  const payload = JSON.stringify({
    css: source.css,
    javascript: source.javascript,
  }).replaceAll('<', '\\u003c')
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    sandboxed
      ? "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'\">"
      : '',
    '<script>',
    `(({ css, javascript }, sandboxed) => {
      if (sandboxed) {
      let count = 0;
      const send = (level, text, location) => {
        if (++count <= 100)
          parent.postMessage({ type: 'devdeck-preview-console', level, text: text.slice(0, 2000), location }, '*');
      };
      const format = (value) => {
        if (typeof value === 'string') return value.slice(0, 2000);
        if (value instanceof Error) return value.message;
        try { return (JSON.stringify(value) ?? String(value)).slice(0, 2000); }
        catch { return '[unserializable value]'; }
      };
      for (const level of ['log', 'info', 'warn', 'error']) {
        const original = console[level];
        console[level] = (...values) => {
          if (count < 100) send(level, values.slice(0, 20).map(format).join(' '));
          original.apply(console, values);
        };
      }
      window.addEventListener('error', (event) => {
        const location = event.filename.endsWith('devdeck-runner.js')
          ? { line: event.lineno, column: event.colno }
          : undefined;
        send('error', event.message, location);
      });
      window.addEventListener('unhandledrejection', (event) => send('error', format(event.reason)));
      }
      const style = document.createElement('style');
      style.textContent = css;
      document.head.append(style);
      document.addEventListener('DOMContentLoaded', () => {
        const script = document.createElement('script');
        script.textContent = sandboxed ? javascript + '\\n//# sourceURL=devdeck-runner.js' : javascript;
        document.body.append(script);
      }, { once: true });
    })(` +
      payload +
      ', ' +
      sandboxed +
      ');',
    '</' + 'script></head><body>',
    source.html,
    '</body></html>',
  ].join('\n')
}

function receiveMessage(event: MessageEvent) {
  if (event.source !== frame.value?.contentWindow || event.origin !== 'null')
    return
  const entry = event.data
  if (
    entry?.type !== 'devdeck-preview-console' ||
    !levels.has(entry.level) ||
    typeof entry.text !== 'string' ||
    messages.value.length >= 100
  )
    return
  const { line, column } = entry.location ?? {}
  const location =
    Number.isSafeInteger(line) &&
    line > 0 &&
    Number.isSafeInteger(column) &&
    column > 0
      ? { line, column }
      : undefined
  messages.value.push({
    level: entry.level,
    text: entry.text.slice(0, 2000),
    location,
  })
}

onMounted(() => window.addEventListener('message', receiveMessage))
onBeforeUnmount(() => window.removeEventListener('message', receiveMessage))
</script>

<template>
  <div class="space-y-3" @keydown.capture="runShortcut">
    <div
      class="runner-command-bar flex flex-wrap items-center justify-between gap-3 border border-default p-2.5"
      role="group"
      aria-label="Runner controls"
    >
      <div class="flex flex-wrap items-center gap-1.5">
        <UButton
          size="sm"
          icon="i-lucide-play"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          title="Ctrl+Enter or Cmd+Enter"
          @click="run"
          >Run code</UButton
        >
        <UButton
          size="sm"
          color="neutral"
          :variant="live ? 'soft' : 'outline'"
          :aria-pressed="live"
          @click="live = !live"
          ><span
            class="runner-live-dot"
            :class="{ 'runner-live-on': live }"
            aria-hidden="true"
          />Live preview</UButton
        >
      </div>
      <div class="runner-actions flex flex-wrap items-center gap-1">
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :aria-pressed="previewOnly"
          @click="previewOnly = !previewOnly"
          >{{ previewOnly ? 'Back to split' : 'Preview only' }}</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          @click="starterOpen = true"
          >Starters</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-bookmark"
          @click="snippetOpen = true"
          >Snippets</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-download"
          @click="exportHtml"
          >Export HTML</UButton
        >
        <UButton size="xs" color="neutral" variant="ghost" @click="clear"
          >Clear</UButton
        >
        <span v-if="snippetStatus" role="status" class="text-xs text-muted">{{
          snippetStatus
        }}</span>
      </div>
      <p v-if="activeSnippet" class="basis-full text-xs text-muted">
        {{ activeSnippet }}
        <span v-if="unsavedSnippet" class="text-warning"
          >· Unsaved changes</span
        >
      </p>
    </div>
    <UModal
      v-model:open="starterOpen"
      title="Starter templates"
      description="Choose a template to replace the current editor draft. Saved snippets are kept."
    >
      <template #body>
        <div class="grid gap-2 sm:grid-cols-2">
          <UButton
            v-for="starter in webStarters"
            :key="starter.name"
            color="neutral"
            variant="outline"
            @click="loadStarter(starter)"
            >{{ starter.name }}</UButton
          >
        </div>
      </template>
    </UModal>
    <UModal
      v-model:open="snippetOpen"
      title="Web snippets"
      description="Save or reopen HTML, CSS, and JavaScript together."
    >
      <template #body>
        <form
          class="flex flex-wrap items-end gap-2"
          @submit.prevent="saveSnippet"
        >
          <UFormField label="Snippet name" class="min-w-0 flex-1">
            <UInput v-model="snippetName" maxlength="100" class="w-full" />
          </UFormField>
          <UButton type="submit" :disabled="!snippetName.trim()">{{
            snippets.some((item) => item.name === snippetName.trim())
              ? 'Update snippet'
              : 'Save snippet'
          }}</UButton>
        </form>
        <UInput
          v-if="snippets.length"
          v-model="snippetSearch"
          class="mt-3 w-full"
          aria-label="Search snippets"
          placeholder="Search snippets…"
        />
        <ul
          v-if="visibleSnippets.length"
          class="mt-2 max-h-64 space-y-2 overflow-auto"
        >
          <li
            v-for="snippet in visibleSnippets"
            :key="snippet.name"
            class="rounded-lg border border-default p-2"
          >
            <form
              v-if="renamingSnippet === snippet.name"
              class="flex flex-wrap gap-1"
              @submit.prevent="renameSnippet"
            >
              <UInput
                v-model="renameValue"
                aria-label="New snippet name"
                maxlength="100"
                class="min-w-0 flex-1"
              />
              <UButton type="submit" size="xs">Save name</UButton>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                @click="renamingSnippet = ''"
                >Cancel</UButton
              >
            </form>
            <div
              v-else-if="deletingSnippet === snippet.name"
              class="flex flex-wrap items-center gap-1"
            >
              <span class="mr-auto text-xs">Delete {{ snippet.name }}?</span>
              <UButton
                size="xs"
                color="error"
                @click="deleteSnippet(snippet.name)"
                >Delete snippet</UButton
              >
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                @click="deletingSnippet = ''"
                >Cancel</UButton
              >
            </div>
            <div v-else class="flex flex-wrap items-center gap-1">
              <UButton
                color="neutral"
                variant="ghost"
                class="min-w-0 flex-1 justify-start"
                @click="openSnippet(snippet)"
                ><span class="truncate">{{ snippet.name }}</span></UButton
              >
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="'Rename ' + snippet.name"
                @click="beginRename(snippet.name)"
                >Rename</UButton
              >
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="'Duplicate ' + snippet.name"
                @click="duplicateSnippet(snippet)"
                >Duplicate</UButton
              >
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="'Delete ' + snippet.name"
                @click="deletingSnippet = snippet.name"
                >Delete</UButton
              >
            </div>
          </li>
        </ul>
        <p v-else-if="snippetSearch" class="mt-2 text-xs text-muted">
          No snippets match your search.
        </p>
        <p v-if="snippetStatus" class="mt-2 text-xs text-muted">
          {{ snippetStatus }}
        </p>
      </template>
    </UModal>
    <div
      ref="panes"
      class="runner-panes"
      :class="{ 'runner-preview-only': previewOnly }"
      :style="{ '--runner-split': split + '%' }"
    >
      <section
        v-show="!previewOnly"
        aria-label="Source code"
        class="runner-panel workspace-panel flex min-h-0 min-w-0 flex-col overflow-hidden border"
      >
        <div
          class="runner-panel-head flex shrink-0 flex-wrap items-center justify-between gap-1 border-b border-default px-2 py-1.5"
        >
          <div
            class="flex flex-wrap gap-1"
            role="group"
            aria-label="Editor language"
          >
            <UButton
              v-for="language in languages"
              :key="language.id"
              size="xs"
              color="neutral"
              variant="ghost"
              class="runner-file"
              :data-language="language.id"
              :icon="language.icon"
              :aria-label="language.label"
              :aria-pressed="active === language.id"
              @click="active = language.id"
              >{{ language.file }}</UButton
            >
          </div>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-copy"
            @click="copySource"
            >Copy source</UButton
          >
        </div>
        <div class="min-h-0 flex-1 p-2">
          <div
            v-for="language in languages"
            v-show="active === language.id"
            :key="language.id"
            class="runner-editor h-full min-h-0"
          >
            <CodeEditor
              :ref="
                language.id === 'javascript' ? setJavascriptEditor : undefined
              "
              v-model="source[language.id]"
              :label="language.label + ' editor'"
              :language="language.id"
            />
          </div>
        </div>
      </section>
      <div
        v-show="!previewOnly"
        role="separator"
        tabindex="0"
        aria-label="Resize editor and preview"
        aria-orientation="vertical"
        :aria-valuemin="28"
        :aria-valuemax="72"
        :aria-valuenow="split"
        class="runner-divider group cursor-col-resize touch-none select-none items-center justify-center rounded-md outline-primary hover:bg-muted"
        @pointerdown="startSplit"
        @pointermove="moveSplit"
        @lostpointercapture="stopSplit"
        @keydown.left.prevent="resizeSplit(split - 4)"
        @keydown.right.prevent="resizeSplit(split + 4)"
        @keydown.home.prevent="resizeSplit(28)"
        @keydown.end.prevent="resizeSplit(72)"
      >
        <span
          class="h-10 w-1 rounded-full bg-accented group-hover:bg-primary"
        />
      </div>
      <section
        ref="preview-panel"
        aria-labelledby="web-preview-title"
        class="runner-panel workspace-panel flex min-h-0 min-w-0 flex-col overflow-hidden border"
      >
        <div
          ref="preview-toolbar"
          class="runner-panel-head flex shrink-0 flex-wrap items-center gap-1 border-b border-default px-2 py-1.5"
        >
          <h2
            id="web-preview-title"
            class="mr-auto flex items-center gap-2 px-1 text-sm font-semibold"
          >
            <UIcon
              name="i-lucide-monitor"
              class="size-4 text-primary"
              aria-hidden="true"
            />
            Preview
          </h2>
          <div
            role="group"
            aria-label="Preview width"
            class="runner-widths flex gap-0.5 rounded-lg border border-default p-0.5"
          >
            <UButton
              v-for="width in widths"
              :key="width.value"
              size="xs"
              :color="previewWidth === width.value ? 'primary' : 'neutral'"
              :variant="previewWidth === width.value ? 'soft' : 'ghost'"
              :aria-pressed="previewWidth === width.value"
              @click="previewWidth = width.value"
              >{{ width.label }}</UButton
            >
          </div>
          <UButton
            size="xs"
            color="neutral"
            :variant="consoleOpen ? 'soft' : 'ghost'"
            icon="i-lucide-terminal"
            :aria-expanded="consoleOpen"
            :aria-controls="consoleId"
            @click="consoleOpen = !consoleOpen"
            >Console<span
              v-if="!consoleOpen && errorCount"
              class="rounded bg-error/15 px-1 text-error"
              :aria-label="errorCount + ' errors'"
              >{{ errorCount }}</span
            ></UButton
          >
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            :disabled="!renderedHtml"
            @click="copyText(renderedHtml, 'Result copied')"
            >Copy result</UButton
          >
        </div>
        <div
          class="runner-preview flex min-h-28 flex-1 overflow-auto"
          :class="{
            'runner-device-preview': previewWidth !== '100%' && preview,
          }"
        >
          <iframe
            v-if="preview"
            :key="runNumber"
            ref="frame"
            title="Web code preview"
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            :srcdoc="preview"
            class="mx-auto block h-full shrink-0 bg-white"
            :class="{ 'pointer-events-none': drag || splitDrag !== undefined }"
            :style="{ width: previewWidth }"
          />
          <div
            v-else
            class="m-auto grid justify-items-center gap-3 p-4 text-center text-sm text-muted"
          >
            <UIcon
              name="i-lucide-play"
              class="size-10 rounded-xl bg-elevated p-2.5 text-primary"
              aria-hidden="true"
            />
            <p>Run code to see the result here.</p>
          </div>
        </div>
        <template v-if="consoleOpen">
          <div
            role="separator"
            tabindex="0"
            aria-label="Resize console"
            aria-orientation="horizontal"
            :aria-controls="consoleId"
            :aria-valuemin="minConsoleHeight"
            :aria-valuemax="maxConsoleHeight"
            :aria-valuenow="consoleHeight"
            class="group flex h-3 shrink-0 cursor-row-resize touch-none select-none items-center justify-center border-y border-default bg-muted hover:bg-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
            @pointerdown="startResize"
            @pointermove="dragResize"
            @lostpointercapture="stopResize"
            @keydown.up.prevent="resizeConsole(consoleHeight + 16)"
            @keydown.down.prevent="resizeConsole(consoleHeight - 16)"
            @keydown.home.prevent="resizeConsole(minConsoleHeight)"
            @keydown.end.prevent="resizeConsole(maxConsoleHeight)"
          >
            <span
              aria-hidden="true"
              class="h-1 w-9 rounded-full bg-accented group-hover:bg-primary"
            />
          </div>
          <div
            :id="consoleId"
            class="runner-console flex min-h-0 shrink-0 flex-col px-3 py-2"
            :style="{ height: consoleHeight + 'px' }"
          >
            <div class="flex shrink-0 items-center justify-between gap-2">
              <h3 class="flex items-center gap-2 text-sm font-semibold">
                <UIcon
                  name="i-lucide-terminal"
                  class="size-4 text-primary"
                  aria-hidden="true"
                />
                Console
              </h3>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                :disabled="!messages.length"
                @click="messages = []"
                >Clear console</UButton
              >
            </div>
            <div
              role="group"
              aria-label="Console filters"
              class="flex shrink-0 flex-wrap gap-1"
            >
              <UButton
                v-for="filter in consoleFilters"
                :key="filter.value"
                size="xs"
                color="neutral"
                :variant="consoleFilter === filter.value ? 'soft' : 'ghost'"
                :aria-pressed="consoleFilter === filter.value"
                @click="consoleFilter = filter.value"
                >{{ filter.label }}</UButton
              >
            </div>
            <p v-if="!visibleMessages.length" class="mt-2 text-xs text-muted">
              {{
                messages.length
                  ? 'No messages match this filter.'
                  : 'No messages.'
              }}
            </p>
            <ul
              v-else
              role="log"
              aria-label="Preview console"
              class="mt-2 min-h-0 flex-1 divide-y divide-default overflow-auto rounded-lg border border-default bg-default font-mono text-xs"
            >
              <li
                v-for="(entry, index) in visibleMessages"
                :key="index"
                class="break-all whitespace-pre-wrap px-2.5 py-1.5"
                :class="
                  entry.level === 'error'
                    ? 'text-error'
                    : entry.level === 'warn'
                      ? 'text-warning'
                      : 'text-default'
                "
              >
                <strong>{{ entry.level }}</strong> {{ entry.text }}
                <button
                  v-if="entry.location"
                  type="button"
                  class="rounded px-1 text-primary underline hover:bg-elevated"
                  @click="jumpToError(entry.location)"
                >
                  JavaScript {{ entry.location.line }}:{{
                    entry.location.column
                  }}
                </button>
              </li>
            </ul>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<style scoped>
.runner-command-bar {
  border-radius: 14px;
  background: linear-gradient(
    110deg,
    color-mix(in srgb, var(--ui-primary) 8%, var(--ui-bg-muted)),
    var(--ui-bg-muted) 48%,
    var(--ui-bg)
  );
}
.runner-actions {
  border-radius: 9px;
  background: color-mix(in srgb, var(--ui-bg) 72%, transparent);
  padding: 0.125rem;
}
.runner-live-dot {
  width: 0.4375rem;
  height: 0.4375rem;
  border: 1px solid currentColor;
  border-radius: 50%;
}
.runner-live-on {
  color: var(--ui-primary);
  background: currentColor;
  box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 18%, transparent);
}
.runner-panes {
  display: grid;
  gap: 0.75rem;
}
.runner-panel {
  border-radius: 14px;
  height: clamp(22rem, calc(100dvh - 10rem), 52rem);
}
.runner-panel-head {
  min-height: 2.75rem;
  background: var(--ui-bg-muted);
}
.runner-file {
  font-family: var(--font-mono);
  border: 1px solid transparent;
}
.runner-file[aria-pressed='true'] {
  border-color: var(--ui-border);
  background: var(--ui-bg);
  box-shadow: inset 0 -2px var(--ui-primary);
}
.runner-file[data-language='html'] :deep([aria-hidden='true']) {
  color: var(--ui-primary);
}
.runner-file[data-language='css'] :deep([aria-hidden='true']) {
  color: var(--ui-info);
}
.runner-file[data-language='javascript'] :deep([aria-hidden='true']) {
  color: var(--ui-warning);
}
.runner-widths {
  background: var(--ui-bg);
}
.runner-preview {
  background-color: var(--ui-bg-muted);
  background-image: radial-gradient(
    var(--ui-border-accented) 1px,
    transparent 1px
  );
  background-size: 16px 16px;
}
.runner-device-preview {
  padding: 0.75rem;
}
.runner-device-preview iframe {
  border-radius: 8px;
  box-shadow:
    0 0 0 1px var(--ui-border-accented),
    0 8px 18px #0002;
}
.runner-console {
  background: var(--ui-bg-muted);
}
.runner-divider {
  display: none;
}
.runner-editor :deep(.tool-editor) {
  height: 100%;
}
@media (width >= 64rem) {
  .runner-panes {
    grid-template-columns:
      minmax(0, calc(var(--runner-split) - 0.375rem))
      0.75rem minmax(0, 1fr);
    gap: 0;
  }
  .runner-divider {
    display: flex;
  }
  .runner-panes.runner-preview-only {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
