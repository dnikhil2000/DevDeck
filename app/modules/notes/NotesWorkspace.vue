<script setup lang="ts">
import type { CommandPaletteGroup, TreeItem } from '@nuxt/ui'
import type { JSONContent } from '@tiptap/core'
import { liveQuery } from 'dexie'
import NoteEditor from './NoteEditor.vue'
import { noteDraftPrefix, saveNotes } from './storage'
import {
  noteTemplates,
  templateDocument,
  type NoteTemplate,
} from './templates'
import { getDatabase, openDatabase } from '~/utils/database'
import { rememberOverviewItem } from '~/utils/overview-activity'
import {
  descendants,
  emptyDoc,
  moveNote,
  trashNotes,
  type Note,
} from '~~/shared/notes'
import type { NoteMatch } from '~~/shared/note-search'

const route = useRoute()
const db = getDatabase()
const standalone = computed(() => route.query.view === 'note')
const toast = useToast()
const rows = shallowRef<Note[]>([])
const tabs = ref<string[]>([])
const recentlyOpened = ref<string[]>([])
const switcherOpen = ref(false)
const expanded = ref<string[]>([])
const active = ref('')
const split = ref('')
const selected = ref('')
const tag = ref('')
const favorites = ref(false)
const showTrash = ref(false)
const focus = ref(false)
const mobile = useMediaQuery('(max-width: 1023px)')
const inlinePageAction = useMediaQuery('(max-width: 767px)')
const libraryOpen = ref(false)
const libraryTarget = useTemplateRef<HTMLElement>('library-target')
const error = ref('')
const ready = ref(false)
const query = ref('')
const hits = ref<NoteMatch[]>([])
const resultIndex = ref(0)
const pending = shallowReactive(
  new Map<string, { content: JSONContent; base: Note }>(),
)
const saving = ref(false)
const menu = ref('')
const actionPanel = ref<HTMLElement>()
const renaming = ref('')
const renameInEditor = ref(false)
const title = ref('')
const dragging = ref('')
const draggedTab = ref('')
const worker = new Worker(new URL('./search.worker.ts', import.meta.url), {
  type: 'module',
})
const channel =
  typeof BroadcastChannel === 'undefined'
    ? undefined
    : new BroadcastChannel('devdeck-notes:' + db.name)
const draftPrefix = noteDraftPrefix(db)
let draftSession: string = crypto.randomUUID()
try {
  draftSession =
    sessionStorage.getItem('devdeck.notes.session') || draftSession
  sessionStorage.setItem('devdeck.notes.session', draftSession)
} catch {
  // The session key is only used for recovery.
}
const draftKey = (id: string) => draftPrefix + draftSession + '.' + id
let timer: ReturnType<typeof setTimeout> | undefined
let flushInProgress: Promise<void> | undefined
let closed = false
let subscription: { unsubscribe(): void } | undefined
let request = 0

const live = computed(() =>
  rows.value.filter((item) => item.deletedAt === null),
)
const notes = computed(() =>
  live.value.filter((item) => item.kind === 'note'),
)
const switcherGroups = computed<CommandPaletteGroup[]>(() => {
  const ordered = [...notes.value].sort((a, b) => b.updatedAt - a.updatedAt)
  const availableIds = new Set(ordered.map(({ id }) => id))
  const recentIds = [
    ...new Set([...recentlyOpened.value, ...ordered.map(({ id }) => id)]),
  ]
    .filter((id) => availableIds.has(id))
    .slice(0, 5)
  const item = (note: Note) => ({
    id: note.id,
    label: note.title,
    suffix: note.parentId ? byId.value.get(note.parentId)?.title : undefined,
    icon: 'i-lucide-file-text',
    onSelect: () => {
      open(note.id)
      switcherOpen.value = false
    },
  })
  return [
    {
      id: 'recent',
      label: 'Recent notes',
      items: recentIds.map((id) => item(byId.value.get(id)!)),
    },
    {
      id: 'notes',
      label: 'More notes',
      items: ordered.filter((note) => !recentIds.includes(note.id)).map(item),
    },
  ]
})
const templateItems = noteTemplates.map((template) => ({
  label: template.title,
  onSelect: () => void create('note', template),
}))
const trash = computed(() =>
  rows.value.filter((item) => item.id === item.trashRoot),
)
const tags = computed(() =>
  [...new Set(live.value.flatMap((item) => item.tags))].sort(),
)
const byId = computed(
  () => new Map(rows.value.map((item) => [item.id, item])),
)
const pinnedNotes = computed(() =>
  notes.value.filter(
    (note) => note.pinned && (!tag.value || note.tags.includes(tag.value)),
  ),
)
const moveTargets = computed(() => {
  if (!menu.value) return []
  const blocked = descendants(rows.value, menu.value)
  return live.value.filter(
    (row) => row.kind === 'folder' && !blocked.has(row.id),
  )
})
const visible = computed(() =>
  (focus.value ? [active.value] : [active.value, split.value]).filter(
    (id, index, list) =>
      id &&
      list.indexOf(id) === index &&
      byId.value.get(id)?.deletedAt === null,
  ),
)
const tree = computed(() => {
  const children = Map.groupBy(live.value, (row) => row.parentId)
  function branch(parent: string | null): TreeItem[] {
    return (children.get(parent) || [])
      .sort((a, b) => a.order - b.order)
      .flatMap((row) => {
        const nested = branch(row.id)
        if (
          !nested.length &&
          ((tag.value && !row.tags.includes(tag.value)) ||
            (favorites.value && !row.pinned))
        )
          return []
        return [
          {
            id: row.id,
            label: row.title,
            children: row.kind === 'folder' ? nested : undefined,
          },
        ]
      })
  }
  return branch(null)
})
function crumbs(id: string) {
  const path = []
  const seen = new Set<string>()
  for (
    let item = byId.value.get(id);
    item && !seen.has(item.id);
    item = item.parentId ? byId.value.get(item.parentId) : undefined
  ) {
    path.unshift(item.title)
    seen.add(item.id)
  }
  return path.join(' / ')
}
function search() {
  worker.postMessage({ query: query.value, request: ++request })
}
worker.onmessage = ({
  data,
}: MessageEvent<{ request: number; results: NoteMatch[] }>) => {
  if (data.request !== request) return
  hits.value = data.results
  resultIndex.value = 0
}
watch(query, search)
function highlight(text: string, terms: string[]) {
  if (!terms.length) return [{ text, match: false }]
  const pattern = new RegExp(
    '(' + terms.map((term) => RegExp.escape(term)).join('|') + ')',
    'gi',
  )
  return text
    .split(pattern)
    .map((text, index) => ({ text, match: index % 2 === 1 }))
}
function updateRows(next: Note[]) {
  const previous = byId.value
  const ids = new Set(next.map((row) => row.id))
  const changed = next.filter(
    (row) => previous.get(row.id)?.revision !== row.revision,
  )
  for (const row of changed) {
    const draft = pending.get(row.id)
    if (draft && !saving.value && draft.base.revision !== row.revision)
      error.value =
        'A note changed in another tab. Your draft is preserved here.'
  }
  worker.postMessage({
    rows: changed,
    removed: rows.value
      .filter((row) => !ids.has(row.id))
      .map((row) => row.id),
  })
  rows.value = next
  if (query.value) search()
}
function open(id: string, side = false) {
  const note = byId.value.get(id)
  if (note?.kind !== 'note' || note.deletedAt !== null) return
  rememberOverviewItem('note', id)
  selected.value = id
  if (standalone.value) {
    tabs.value = [id]
    active.value = id
    split.value = ''
    return
  }
  recentlyOpened.value = [
    id,
    ...recentlyOpened.value.filter((noteId) => noteId !== id),
  ].slice(0, 10)
  if (!tabs.value.includes(id)) tabs.value.push(id)
  if (side && active.value && id !== active.value) split.value = id
  else {
    if (split.value === id) split.value = ''
    active.value = id
  }
}
function close(id: string) {
  void flush()
  const index = tabs.value.indexOf(id)
  tabs.value = tabs.value.filter((tab) => tab !== id)
  if (split.value === id) split.value = ''
  if (active.value === id) {
    active.value = tabs.value[Math.max(0, index - 1)] || ''
    if (active.value === split.value) split.value = ''
  }
}
function tabDrop(id: string) {
  const from = tabs.value.indexOf(draggedTab.value)
  const to = tabs.value.indexOf(id)
  if (from >= 0 && to >= 0 && from !== to) {
    const next = [...tabs.value]
    next.splice(to, 0, ...next.splice(from, 1))
    tabs.value = next
  }
}
watch(
  [tabs, expanded, active, split, recentlyOpened],
  () => {
    if (!ready.value || standalone.value) return
    try {
      localStorage.setItem(
        'devdeck.notes.layout',
        JSON.stringify({
          tabs: tabs.value,
          expanded: expanded.value,
          active: active.value,
          split: split.value,
          recentlyOpened: recentlyOpened.value,
        }),
      )
    } catch {
      /* layout is optional */
    }
  },
  { deep: true },
)
function announce() {
  if (!closed) channel?.postMessage('changed')
  window.dispatchEvent(new Event('devdeck:notes-changed'))
}
async function change(items: Note[], expected = items) {
  try {
    const saved = await saveNotes(items, expected, db)
    const changed = new Map(saved.map((row) => [row.id, row]))
    updateRows([
      ...rows.value.filter((row) => !changed.has(row.id)),
      ...saved,
    ])
    announce()
    return true
  } catch (failure) {
    error.value =
      failure instanceof Error ? failure.message : 'Could not save notes.'
    return false
  }
}
function edit(note: Note, content: JSONContent) {
  const draft = { content, base: pending.get(note.id)?.base || toRaw(note) }
  pending.set(note.id, draft)
  try {
    localStorage.setItem(draftKey(note.id), JSON.stringify(draft))
  } catch {
    /* Dexie remains the primary save path */
  }
  clearTimeout(timer)
  timer = setTimeout(() => void flush(), 450)
}
function flush() {
  clearTimeout(timer)
  if (flushInProgress) return flushInProgress
  if (!pending.size) return
  flushInProgress = flushDrafts().finally(() => {
    flushInProgress = undefined
  })
  return flushInProgress
}
async function flushDrafts() {
  saving.value = true
  let failed = false
  try {
    for (const [id, draft] of [...pending]) {
      const ok = await change(
        [{ ...draft.base, content: draft.content }],
        [draft.base],
      )
      if (!ok) {
        failed = true
        continue
      }
      if (pending.get(id) === draft) {
        pending.delete(id)
        try {
          localStorage.removeItem(draftKey(id))
        } catch {
          /* optional recovery copy */
        }
      } else {
        const next = pending.get(id)!
        const base = byId.value.get(id)!
        const updated = { ...next, base }
        pending.set(id, updated)
        try {
          localStorage.setItem(draftKey(id), JSON.stringify(updated))
        } catch {
          /* optional recovery copy */
        }
      }
    }
  } finally {
    saving.value = false
    if (pending.size && !failed) timer = setTimeout(() => void flush(), 450)
  }
}
async function create(kind: Note['kind'], template?: NoteTemplate) {
  const item = byId.value.get(selected.value)
  const parentId =
    item?.deletedAt === null
      ? item.kind === 'folder'
        ? item.id
        : item.parentId
      : null
  const now = Date.now()
  const id = crypto.randomUUID()
  const row: Note = {
    id,
    title:
      template?.title ?? (kind === 'note' ? 'Untitled note' : 'New folder'),
    kind,
    parentId,
    tags: [],
    pinned: false,
    icon: '',
    color: '#94a3b8',
    order:
      Math.max(
        -1,
        ...live.value
          .filter((note) => note.parentId === parentId)
          .map((note) => note.order),
      ) + 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    trashRoot: null,
    revision: 0,
    content: template ? templateDocument(template) : emptyDoc(),
  }
  if (!(await change([row], []))) return
  if (parentId && !expanded.value.includes(parentId))
    expanded.value.push(parentId)
  selected.value = id
  if (kind === 'note') open(id)
  if (!template) {
    if (kind === 'folder' && mobile.value) libraryOpen.value = true
    startRename(row, kind === 'note' && mobile.value)
  }
}
function startRename(row: Note, inEditor = false) {
  menu.value = ''
  renaming.value = row.id
  renameInEditor.value = inEditor
  title.value = row.title
  void nextTick(() => {
    const input = document.getElementById(
      'rename-' + row.id,
    ) as HTMLInputElement | null
    input?.focus()
    input?.select()
  })
}
watch(libraryTarget, (target) => {
  if (!target || !renaming.value || renameInEditor.value) return
  void nextTick(() => {
    const input = target.querySelector<HTMLInputElement>(
      'input[aria-label="Rename item"]',
    )
    input?.focus()
    input?.select()
  })
})
async function patch(id: string, patch: Partial<Note>) {
  await flush()
  const row = byId.value.get(id)
  if (row && !pending.has(id)) await change([{ ...row, ...patch }])
}
function rename() {
  const id = renaming.value
  renaming.value = ''
  if (id && title.value.trim()) void patch(id, { title: title.value.trim() })
}
async function remove(row: Note) {
  menu.value = ''
  await flush()
  const ids = descendants(rows.value, row.id)
  if ([...ids].some((id) => pending.has(id))) return
  if (await change(trashNotes(rows.value, row.id, Date.now()))) {
    for (const id of ids) if (tabs.value.includes(id)) close(id)
    toast.add({
      title: 'Moved to Trash',
      actions: [{ label: 'Undo', onClick: () => void restore(row.id) }],
    })
  }
}
async function restore(id: string) {
  await change(trashNotes(rows.value, id, null))
}
async function emptyTrash() {
  if (!window.confirm('Permanently delete all items in Trash?')) return
  await db.transaction('rw', db.notes, async () => {
    const deleted = (await db.notes.toArray()).filter(
      (row) => row.deletedAt !== null,
    )
    await db.notes.bulkDelete(deleted.map((row) => row.id))
  })
  announce()
}
async function duplicate(row: Note) {
  menu.value = ''
  await flush()
  const branch = descendants(rows.value, row.id)
  const originals = rows.value.filter(
    (item) => item.deletedAt === null && branch.has(item.id),
  )
  if (!originals.length) return
  const ids = new Map(originals.map((item) => [item.id, crypto.randomUUID()]))
  const copies = originals.map((item) => ({
    ...item,
    content: pending.get(item.id)?.content || item.content,
    id: ids.get(item.id)!,
    parentId: ids.get(item.parentId || '') ?? item.parentId,
    title:
      item.id === row.id ? item.title.slice(0, 143) + ' (copy)' : item.title,
    revision: 0,
    createdAt: Date.now(),
  }))
  if ((await change(copies, [])) && row.kind === 'note')
    open(ids.get(row.id)!)
}
async function drop(target?: Note, before = false) {
  const id = dragging.value
  dragging.value = ''
  await flush()
  if (!id || pending.has(id)) return
  const parent =
    target && (before || target.kind === 'note')
      ? target.parentId
      : (target?.id ?? null)
  await change(
    moveNote(
      rows.value,
      id,
      parent,
      before || target?.kind === 'note' ? target?.id : undefined,
    ),
  )
  if (parent && !expanded.value.includes(parent)) expanded.value.push(parent)
}
async function moveFromMenu(parent: string) {
  const id = menu.value
  menu.value = ''
  await flush()
  if (!id || pending.has(id)) return
  if (
    (await change(moveNote(rows.value, id, parent || null))) &&
    parent &&
    !expanded.value.includes(parent)
  )
    expanded.value.push(parent)
}
function treeKey(event: KeyboardEvent) {
  if (event.target instanceof HTMLInputElement) return
  if (!(event.target instanceof HTMLElement)) return
  const id = event.target
    .closest('[role="treeitem"]')
    ?.querySelector<HTMLElement>('[data-note-id]')?.dataset.noteId
  const row = id ? byId.value.get(id) : undefined
  if (!row) return
  if (event.key === 'F2') {
    event.preventDefault()
    startRename(row)
  }
  if (event.key === 'Delete') {
    event.preventDefault()
    void remove(row)
  }
  if (event.key === 'Enter' && row.kind === 'note') open(row.id)
  if (event.shiftKey && event.key === 'F10') {
    event.preventDefault()
    showActions(row.id)
  }
}
function selectResult() {
  const hit = hits.value[resultIndex.value]
  if (hit) openResult(hit.id)
}
function openResult(id: string) {
  open(id)
  libraryOpen.value = false
  query.value = ''
}
function selectItem(id: string) {
  selected.value = id
  open(id)
  if (byId.value.get(id)?.kind === 'note') libraryOpen.value = false
}
function showActions(id: string) {
  menu.value = id
  selected.value = id
  void nextTick(() => actionPanel.value?.querySelector('button')?.focus())
}
function startDrag(event: DragEvent, id: string, tab = false) {
  if (tab) draggedTab.value = id
  else dragging.value = id
  event.dataTransfer?.setData('text/plain', id)
}
function splitFromMenu() {
  open(menu.value, true)
  menu.value = ''
}
function command() {
  void create('note')
}
function switcherShortcut(event: KeyboardEvent) {
  if (
    !ready.value ||
    standalone.value ||
    event.defaultPrevented ||
    event.altKey ||
    !(event.ctrlKey || event.metaKey) ||
    event.key.toLowerCase() !== 'p'
  )
    return
  event.preventDefault()
  switcherOpen.value = true
}
function onHidden() {
  if (document.visibilityState === 'hidden') void flush()
}
watch(
  () => route.query.note,
  (id) => {
    if (typeof id === 'string') open(id)
  },
)
onMounted(async () => {
  window.addEventListener('devdeck:new-note', command)
  window.addEventListener('keydown', switcherShortcut)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', onHidden)
  try {
    await openDatabase(db)
    updateRows(await db.notes.toArray())
    try {
      const layout = JSON.parse(
        localStorage.getItem('devdeck.notes.layout') || '{}',
      )
      if (!standalone.value) {
        tabs.value = (Array.isArray(layout.tabs) ? layout.tabs : []).filter(
          (id: string) => byId.value.get(id)?.deletedAt === null,
        )
        expanded.value = Array.isArray(layout.expanded) ? layout.expanded : []
        active.value = tabs.value.includes(layout.active)
          ? layout.active
          : tabs.value[0] || ''
        split.value = tabs.value.includes(layout.split) ? layout.split : ''
        recentlyOpened.value = Array.isArray(layout.recentlyOpened)
          ? layout.recentlyOpened
              .filter((id: unknown) => typeof id === 'string')
              .slice(0, 10)
          : []
      }
      for (const row of notes.value) {
        const raw = localStorage.getItem(draftKey(row.id))
        if (!raw) continue
        const draft = JSON.parse(raw)
        if (draft.base?.id === row.id && draft.content?.type === 'doc') {
          if (JSON.stringify(draft.content) === JSON.stringify(row.content)) {
            localStorage.removeItem(draftKey(row.id))
            continue
          }
          pending.set(row.id, draft)
          if (draft.base.revision !== row.revision)
            error.value =
              'A recovered draft conflicts with a newer saved version. Copy the draft before discarding it.'
        }
      }
    } catch {
      /* unusable browser recovery state can be ignored */
    }
    subscription = liveQuery(() => db.notes.toArray()).subscribe({
      next: updateRows,
      error: () => {
        error.value = 'Could not read notes from browser storage.'
      },
    })
    if (channel)
      channel.onmessage = () => void db.notes.toArray().then(updateRows)
    if (typeof route.query.note === 'string') open(route.query.note)
    ready.value = true
    if (route.query.new === '1') {
      await navigateTo('/notes', { replace: true })
      await create('note')
    }
    void flush()
  } catch (failure) {
    error.value =
      failure instanceof Error ? failure.message : 'Could not open notes.'
  }
})
onBeforeUnmount(() => {
  void flush()
  window.removeEventListener('devdeck:new-note', command)
  window.removeEventListener('keydown', switcherShortcut)
  window.removeEventListener('pagehide', flush)
  document.removeEventListener('visibilitychange', onHidden)
  subscription?.unsubscribe()
  worker.terminate()
  closed = true
  channel?.close()
})
</script>

<template>
  <div
    class="space-y-4"
    :class="{ 'mx-auto max-w-5xl': standalone || focus }"
  >
    <div
      v-if="!standalone"
      class="notes-action-bar workspace-toolbar flex flex-wrap items-center justify-between gap-3"
    >
      <div v-if="!focus" class="flex flex-wrap gap-2">
        <UButton
          v-if="mobile"
          color="neutral"
          variant="outline"
          icon="i-lucide-menu"
          @click="libraryOpen = true"
          >Browse notes</UButton
        >
        <Teleport to="#workspace-page-action" :disabled="inlinePageAction">
          <UButton
            :disabled="!ready"
            icon="i-lucide-file-plus"
            size="sm"
            @click="create('note')"
            >New note</UButton
          >
        </Teleport>
        <UDropdownMenu :items="templateItems" :content="{ align: 'start' }">
          <UButton
            :disabled="!ready"
            color="neutral"
            variant="outline"
            trailing-icon="i-lucide-chevron-down"
            >Templates</UButton
          >
        </UDropdownMenu>
        <UButton
          :disabled="!ready"
          color="neutral"
          variant="outline"
          icon="i-lucide-folder-plus"
          @click="create('folder')"
          >New folder</UButton
        >
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          color="neutral"
          :variant="focus ? 'soft' : 'ghost'"
          :aria-pressed="focus"
          @click="focus = !focus"
          >{{ focus ? 'Exit focus' : 'Focus mode' }}</UButton
        >
        <UButton
          v-if="!focus"
          :disabled="!ready"
          color="neutral"
          variant="soft"
          icon="i-lucide-search"
          @click="switcherOpen = true"
          >Quick switch <UKbd class="hidden sm:inline-flex">Ctrl</UKbd
          ><UKbd class="hidden sm:inline-flex">P</UKbd></UButton
        >
      </div>
    </div>
    <UModal
      v-model:open="switcherOpen"
      title="Quick switch notes"
      description="Search by title or open a recent note."
    >
      <template #body>
        <UCommandPalette
          :groups="switcherGroups"
          placeholder="Find a note by title…"
        />
      </template>
    </UModal>
    <USlideover
      v-if="mobile && !focus && !standalone"
      v-model:open="libraryOpen"
      title="Browse notes"
      side="left"
    >
      <template #body><div ref="library-target" /></template>
    </USlideover>
    <p v-if="error" role="alert" class="text-error">{{ error }}</p>
    <div
      class="grid min-h-[70vh] gap-4"
      :class="
        focus || standalone ? '' : 'lg:grid-cols-[16.5rem_minmax(0,1fr)]'
      "
    >
      <Teleport
        v-if="!focus && !standalone && (!mobile || libraryTarget)"
        :to="libraryTarget ?? 'body'"
        :disabled="!mobile"
      >
        <aside
          class="workspace-panel notes-library min-w-0 space-y-4 rounded-[0.9rem] border p-3"
          aria-label="Note library"
        >
          <div v-if="!mobile" class="flex items-center gap-2 px-1 pt-1">
            <UIcon
              name="i-lucide-notebook-pen"
              class="size-4 text-primary"
              aria-hidden="true"
            />
            <h2 class="text-sm font-semibold">Note library</h2>
          </div>
          <UInput
            v-model="query"
            icon="i-lucide-search"
            aria-label="Search notes"
            placeholder="Search notes…"
            class="w-full"
            @keydown.down.prevent="
              resultIndex = Math.max(
                0,
                Math.min(resultIndex + 1, hits.length - 1),
              )
            "
            @keydown.up.prevent="resultIndex = Math.max(0, resultIndex - 1)"
            @keydown.enter.prevent="selectResult"
          />
          <ul v-if="query" aria-label="Search results" class="space-y-1">
            <li v-for="(hit, index) in hits" :key="hit.id">
              <button
                class="w-full rounded-lg border border-transparent p-2 text-left text-sm hover:border-default hover:bg-elevated"
                :class="index === resultIndex && 'bg-elevated'"
                @click="openResult(hit.id)"
              >
                <strong
                  ><template
                    v-for="(part, i) in highlight(hit.title, hit.terms)"
                    :key="i"
                    ><mark v-if="part.match">{{ part.text }}</mark
                    ><template v-else>{{ part.text }}</template></template
                  ></strong
                ><span class="block text-xs text-muted"
                  ><template
                    v-for="(part, i) in highlight(hit.snippet, hit.terms)"
                    :key="i"
                    ><mark v-if="part.match">{{ part.text }}</mark
                    ><template v-else>{{ part.text }}</template></template
                  ></span
                >
              </button>
            </li>
            <li v-if="!hits.length" class="text-sm text-muted">
              No matching notes
            </li>
          </ul>
          <div v-else>
            <div
              class="mb-3 flex flex-wrap items-center gap-1.5 border-b border-default pb-3"
            >
              <select
                v-model="tag"
                aria-label="Filter by tag"
                class="max-w-full rounded-md border border-default bg-default px-1.5 py-1 text-xs"
              >
                <option value="">All tags</option>
                <option v-for="option in tags" :key="option">
                  {{ option }}
                </option>
              </select>
              <UButton
                size="xs"
                :variant="favorites ? 'soft' : 'ghost'"
                :color="favorites ? 'primary' : 'neutral'"
                :aria-pressed="favorites"
                @click="favorites = !favorites"
                >Favorites</UButton
              >
              <UButton
                size="xs"
                :variant="showTrash ? 'soft' : 'ghost'"
                :color="showTrash ? 'primary' : 'neutral'"
                @click="showTrash = !showTrash"
                >Trash</UButton
              >
            </div>
            <div v-if="showTrash" class="space-y-2">
              <div
                v-for="item in trash"
                :key="item.id"
                class="flex items-center justify-between gap-2 text-sm"
              >
                {{ item.title }}
                <UButton size="xs" @click="restore(item.id)">Restore</UButton>
              </div>
              <UButton
                v-if="trash.length"
                color="error"
                variant="outline"
                size="xs"
                @click="emptyTrash"
                >Empty Trash</UButton
              >
              <p v-else class="text-sm text-muted">Trash is empty.</p>
            </div>
            <template v-else>
              <section
                v-if="pinnedNotes.length"
                class="mb-3 border-b border-default pb-2"
                aria-label="Pinned notes"
              >
                <h2 class="px-2 pb-1 text-xs font-semibold text-muted">
                  Pinned
                </h2>
                <button
                  v-for="note in pinnedNotes"
                  :key="note.id"
                  type="button"
                  class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-elevated"
                  :class="{
                    'bg-primary/10 font-semibold text-primary':
                      active === note.id,
                  }"
                  @click="selectItem(note.id)"
                >
                  <span aria-hidden="true">★</span
                  ><span class="truncate">{{ note.title }}</span>
                </button>
              </section>
              <UTree
                v-model:expanded="expanded"
                :items="tree"
                :get-key="(item) => String(item.id)"
                aria-label="Notes tree"
                @keydown.capture="treeKey"
                @select="(_event, item) => selectItem(String(item.id))"
              >
                <template #item-label="{ item }">
                  <span
                    v-if="byId.get(String(item.id))"
                    :data-note-id="String(item.id)"
                    class="group/note flex min-w-0 flex-1 items-center gap-1 rounded-md px-1"
                    :class="{
                      'bg-primary/10 text-primary': selected === item.id,
                    }"
                    draggable="true"
                    @dragstart.stop="startDrag($event, String(item.id))"
                    @dragend="dragging = ''"
                    @dragover.prevent.stop
                    @drop.prevent.stop="
                      drop(byId.get(String(item.id)), $event.shiftKey)
                    "
                    @click="selectItem(String(item.id))"
                    @contextmenu.prevent.stop="showActions(String(item.id))"
                  >
                    <span
                      :style="{ color: byId.get(String(item.id))!.color }"
                      >{{
                        byId.get(String(item.id))!.icon ||
                        (item.children ? '◆' : '●')
                      }}</span
                    >
                    <input
                      v-if="renaming === item.id && !renameInEditor"
                      :id="'rename-' + item.id"
                      v-model="title"
                      maxlength="150"
                      aria-label="Rename item"
                      class="min-w-0 rounded border border-default bg-default px-1"
                      @click.stop
                      @keydown.enter.prevent.stop="rename"
                      @keydown.esc.stop="renaming = ''"
                      @blur="rename"
                    />
                    <span
                      v-else
                      class="truncate"
                      :class="selected === item.id && 'font-bold'"
                      >{{ item.label
                      }}{{
                        byId.get(String(item.id))!.pinned ? ' ★' : ''
                      }}</span
                    >
                    <button
                      v-if="renaming !== item.id"
                      type="button"
                      class="ml-auto size-7 shrink-0 rounded text-muted hover:bg-elevated hover:text-default lg:opacity-0 lg:group-hover/note:opacity-100 lg:group-focus-within/note:opacity-100 focus-visible:opacity-100"
                      :aria-label="'Actions for ' + item.label"
                      @click.stop="showActions(String(item.id))"
                      @keydown.stop
                    >
                      ⋯
                    </button>
                  </span>
                </template>
              </UTree>
              <div
                v-if="dragging"
                class="mt-2 rounded border border-dashed border-default p-2 text-xs text-muted"
                @dragover.prevent
                @drop.prevent="drop()"
              >
                Drop here to move to root. Shift-drop before an item.
              </div>
            </template>
          </div>
          <div
            v-if="menu && byId.get(menu)"
            ref="actionPanel"
            class="space-y-2 rounded-lg border border-default bg-elevated p-2"
            role="group"
            aria-label="Item actions"
            @keydown.esc.stop="menu = ''"
          >
            <div class="flex flex-wrap gap-1">
              <UButton size="xs" @click="startRename(byId.get(menu)!)"
                >Rename</UButton
              >
              <UButton size="xs" @click="duplicate(byId.get(menu)!)"
                >Duplicate</UButton
              >
              <UButton
                size="xs"
                @click="patch(menu, { pinned: !byId.get(menu)!.pinned })"
                >Toggle favorite</UButton
              >
              <UButton
                v-if="byId.get(menu)!.kind === 'note'"
                size="xs"
                @click="splitFromMenu"
                >Open in split</UButton
              >
              <UButton
                size="xs"
                color="error"
                @click="remove(byId.get(menu)!)"
                >Delete</UButton
              >
            </div>
            <label class="block text-xs"
              >Move to
              <select
                class="mt-1 w-full rounded border border-default bg-default p-1"
                @change="
                  moveFromMenu(($event.target as HTMLSelectElement).value)
                "
              >
                <option selected disabled>Choose a folder</option>
                <option value="">Notes root</option>
                <option
                  v-for="folder in moveTargets"
                  :key="folder.id"
                  :value="folder.id"
                >
                  {{ crumbs(folder.id) }}
                </option>
              </select>
            </label>
            <label class="block text-xs"
              >Tags
              <input
                :key="menu"
                :value="byId.get(menu)!.tags.join(', ')"
                class="w-full rounded border border-default bg-default px-1"
                @change="
                  patch(menu, {
                    tags: [
                      ...new Set(
                        ($event.target as HTMLInputElement).value
                          .split(',')
                          .map((value) => value.trim())
                          .filter(Boolean),
                      ),
                    ],
                  })
                "
            /></label>
            <label class="block text-xs"
              >Emoji
              <input
                :key="menu"
                :value="byId.get(menu)!.icon"
                maxlength="12"
                class="w-full rounded border border-default bg-default px-1"
                @change="
                  patch(menu, {
                    icon: ($event.target as HTMLInputElement).value,
                  })
                "
            /></label>
            <label class="block text-xs"
              >Color
              <input
                type="color"
                :value="byId.get(menu)!.color"
                @change="
                  patch(menu, {
                    color: ($event.target as HTMLInputElement).value,
                  })
                "
            /></label>
            <UButton size="xs" variant="ghost" @click="menu = ''"
              >Close actions</UButton
            >
          </div>
        </aside>
      </Teleport>
      <section
        class="workspace-panel min-w-0 rounded-[0.9rem] border"
        aria-label="Note editor"
      >
        <div
          v-if="tabs.length && !standalone && !focus"
          class="notes-tab-bar flex gap-1.5 overflow-x-auto rounded-t-[0.9rem] border-b border-default px-3 py-2"
          aria-label="Open notes"
        >
          <div
            v-for="id in tabs.filter((id) => byId.has(id))"
            :key="id"
            class="flex max-w-full shrink-0 items-center gap-0.5 rounded-lg border p-0.5"
            :class="
              active === id
                ? 'notes-tab-active border-default bg-default shadow-sm'
                : 'border-transparent hover:bg-elevated/70'
            "
            draggable="true"
            @dragstart="startDrag($event, id, true)"
            @dragover.prevent
            @drop.prevent="tabDrop(id)"
          >
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              class="min-w-0 font-medium"
              :aria-current="active === id ? 'page' : undefined"
              :title="byId.get(id)?.title"
              @click="open(id)"
            >
              <UIcon
                name="i-lucide-file-text"
                class="size-4 shrink-0"
                :class="active === id ? 'text-primary' : 'text-muted'"
                aria-hidden="true"
              />
              <span class="max-w-44 truncate">{{ byId.get(id)?.title }}</span>
              <span
                v-if="pending.has(id)"
                class="size-1.5 shrink-0 rounded-full bg-primary"
                title="Unsaved changes"
                ><span class="sr-only">Unsaved changes</span></span
              >
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-columns-2"
              :aria-pressed="split === id"
              :aria-label="'Split ' + byId.get(id)?.title"
              title="Split note"
              @click="split === id ? (split = '') : open(id, true)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              :aria-label="'Close ' + byId.get(id)?.title"
              title="Close note"
              @click="close(id)"
            />
          </div>
        </div>
        <div
          v-if="!visible.length"
          class="mx-auto flex min-h-80 max-w-sm flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted"
        >
          <div
            class="grid size-12 place-items-center rounded-xl bg-primary/10 text-primary"
          >
            <UIcon
              name="i-lucide-file-text"
              class="size-6"
              aria-hidden="true"
            />
          </div>
          {{
            !ready
              ? 'Opening notes…'
              : standalone
                ? 'This note is unavailable in this browser.'
                : 'Open a note from your library or start a new one.'
          }}
          <UButton
            v-if="ready && !standalone && !focus"
            icon="i-lucide-file-plus"
            @click="create('note')"
            >Create a note</UButton
          >
          <NuxtLink
            v-if="standalone && ready"
            to="/notes"
            class="ml-2 text-primary hover:underline"
            >Go to Notes</NuxtLink
          >
        </div>
        <div
          class="grid divide-y divide-default xl:divide-x xl:divide-y-0"
          :class="visible.length === 2 && 'xl:grid-cols-2'"
        >
          <section v-for="id in visible" :key="id" class="min-w-0 p-3 sm:p-5">
            <header
              class="notes-document-header mb-4 flex flex-wrap items-start justify-between gap-3 rounded-[0.9rem] border border-default p-3 sm:px-5 sm:py-4"
            >
              <div class="min-w-0 flex-1 basis-44 space-y-1">
                <p
                  v-if="byId.get(id)?.parentId"
                  class="truncate text-xs text-muted"
                >
                  {{ crumbs(byId.get(id)!.parentId!) }}
                </p>
                <input
                  v-if="renaming === id && renameInEditor"
                  :id="'rename-' + id"
                  v-model="title"
                  maxlength="150"
                  aria-label="Rename item"
                  class="w-full rounded-md border border-primary/40 bg-default px-2 py-1 text-2xl font-semibold"
                  @keydown.enter.prevent="rename"
                  @keydown.esc.stop="renaming = ''"
                  @blur="rename"
                />
                <h2
                  v-else
                  class="text-2xl leading-tight font-semibold tracking-tight sm:text-[1.85rem]"
                >
                  <button
                    type="button"
                    class="max-w-full rounded-md text-left break-words hover:text-primary"
                    title="Rename note"
                    @click="startRename(byId.get(id)!, true)"
                  >
                    {{ byId.get(id)?.title }}
                  </button>
                </h2>
                <ul
                  v-if="byId.get(id)?.tags.length"
                  class="flex flex-wrap gap-1"
                  aria-label="Note tags"
                >
                  <li
                    v-for="noteTag in byId.get(id)?.tags"
                    :key="noteTag"
                    class="rounded-md bg-muted px-2 py-0.5 text-xs text-muted"
                  >
                    {{ noteTag }}
                  </li>
                </ul>
              </div>
              <div class="flex items-center gap-2">
                <span
                  role="status"
                  class="inline-flex items-center gap-1.5 rounded-md border border-default bg-default px-2 py-1 text-xs text-muted"
                  ><span
                    aria-hidden="true"
                    class="size-1.5 rounded-full"
                    :class="pending.has(id) ? 'bg-warning' : 'bg-success'"
                  />{{
                    pending.has(id)
                      ? error
                        ? 'Draft pending'
                        : 'Saving…'
                      : 'Saved'
                  }}</span
                >
                <UButton
                  v-if="!standalone"
                  :to="{ path: '/notes', query: { note: id, view: 'note' } }"
                  target="_blank"
                  rel="noopener"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-external-link"
                  @click="flush"
                  >Open in new tab</UButton
                >
                <UButton
                  v-else
                  to="/notes"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  >Back to Notes</UButton
                >
              </div>
            </header>
            <NoteEditor
              :content="pending.get(id)?.content || byId.get(id)!.content"
              :titles="
                notes.map((note) => ({ id: note.id, title: note.title }))
              "
              @update="edit(byId.get(id)!, $event)"
              @blur="flush"
              @open="open"
            />
          </section>
        </div>
      </section>
    </div>
  </div>
</template>
<style scoped>
.notes-action-bar {
  border-inline-start: 3px solid var(--ui-primary);
}
.notes-library,
.notes-tab-bar {
  background: color-mix(in srgb, var(--ui-bg) 55%, var(--ui-bg-muted));
}
.notes-tab-active {
  box-shadow:
    inset 0 -2px var(--ui-primary),
    var(--workspace-shadow);
}
.notes-document-header {
  background: linear-gradient(
    112deg,
    color-mix(in srgb, var(--ui-primary) 7%, var(--ui-bg)),
    var(--ui-bg) 64%
  );
}
</style>
