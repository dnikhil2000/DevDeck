<script setup lang="ts">
import type { CommandPaletteGroup } from '@nuxt/ui'
import type { RouteLocationRaw } from 'vue-router'
import { toolCatalog } from '~/modules/toolbox/catalog'
import { readOverviewHistory } from '~/utils/overview-activity'
import {
  overviewPinsEvent,
  overviewPinsKey,
  readOverviewPins,
} from '~/utils/overview-pins'

const ui = useWorkspaceStore()
const pinnedOpen = ref(false)
const sidebarHovered = ref(false)
let hoverTimer: ReturnType<typeof setTimeout> | undefined
function scheduleSidebarHover(event: PointerEvent, open: boolean) {
  if (event.pointerType !== 'mouse') return
  clearTimeout(hoverTimer)
  hoverTimer = setTimeout(
    () => {
      sidebarHovered.value = open
    },
    open ? 140 : 220,
  )
}
const shortcutKeys = ref<string[]>([])
const sidebarPreference = 'devdeck.sidebar.pinned'
function toggleSidebarPin() {
  pinnedOpen.value = !pinnedOpen.value
  try {
    localStorage.setItem(sidebarPreference, String(pinnedOpen.value))
  } catch {
    // The current sidebar preference remains available for this visit.
  }
}
function updateSidebarShortcuts(event: Event) {
  shortcutKeys.value = (event as CustomEvent<string[]>).detail
}
useEventListener('storage', (event: StorageEvent) => {
  if (event.key === overviewPinsKey) shortcutKeys.value = readOverviewPins()
  if (event.key === sidebarPreference)
    pinnedOpen.value = event.newValue === 'true'
})
const route = useRoute()
const navigation = [
  { label: 'Workspace', links: workspaceLinks.slice(0, 5) },
  { label: 'Support', links: workspaceLinks.slice(5) },
]
const section = computed(() =>
  workspaceLinks.find(
    (item) =>
      item.to === route.path ||
      (item.to !== '/' && route.path.startsWith(item.to + '/')),
  ),
)
const currentTool = computed(() =>
  route.path.startsWith('/tools/')
    ? toolCatalog.find((tool) => tool.slug === route.params.slug)
    : undefined,
)
const searchTerm = ref('')
const recentKeys = ref<string[]>([])
const savedMocks = shallowRef<{ slug: string; name: string }[]>([])
watch(
  () => ui.paletteOpen,
  (open) => {
    if (open) {
      searchTerm.value = ''
      recentKeys.value = readOverviewHistory()
    }
  },
)
const toast = useToast()
const { theme, setTheme } = useDevDeckTheme()
const savedRequests = shallowRef<
  { id: string; name: string; method: string }[]
>([])
let disposed = false
const savedNotes = shallowRef<{ id: string; title: string }[]>([])
const shortcuts = computed(() =>
  shortcutKeys.value
    .flatMap<{
      key: string
      label: string
      icon: string
      to: RouteLocationRaw
    }>((key) => {
      const tool =
        key.startsWith('tool:') &&
        toolCatalog.find((tool) => key === 'tool:' + tool.slug)
      if (tool)
        return [
          {
            key,
            label: tool.title,
            icon: tool.icon,
            to: '/tools/' + tool.slug,
          },
        ]
      const note =
        key.startsWith('note:') &&
        savedNotes.value.find((note) => key === 'note:' + note.id)
      if (note)
        return [
          {
            key,
            label: note.title,
            icon: 'i-lucide-file-text',
            to: { path: '/notes', query: { note: note.id } },
          },
        ]
      return []
    })
    .slice(0, 5),
)
let cleanupNotes: (() => void) | undefined
let cleanupMocks: (() => void) | undefined
onMounted(async () => {
  if (!import.meta.client) return
  window.addEventListener(overviewPinsEvent, updateSidebarShortcuts)
  shortcutKeys.value = readOverviewPins()
  try {
    pinnedOpen.value = localStorage.getItem(sidebarPreference) === 'true'
  } catch {
    // Collapse by default when browser storage is unavailable.
  }
  const [{ liveQuery }, { getDatabase }] = await Promise.all([
    import('dexie'),
    import('~/utils/database'),
  ])
  if (disposed) return
  const subscription = liveQuery(() =>
    getDatabase().playground.get('workspace'),
  ).subscribe({
    next: (row) => {
      savedRequests.value = row?.value.requests ?? []
    },
    error: () => {
      savedRequests.value = []
    },
  })
  cleanupRequests = () => subscription.unsubscribe()
  const notes = liveQuery(() => getDatabase().notes.toArray()).subscribe({
    next: (rows) => {
      savedNotes.value = rows.filter(
        (row) => row.deletedAt === null && row.kind === 'note',
      )
    },
    error: () => {
      savedNotes.value = []
    },
  })
  cleanupNotes = () => notes.unsubscribe()
  const mocks = liveQuery(() => getDatabase().mockProjects.toArray()).subscribe(
    {
      next: (rows) => {
        savedMocks.value = rows.map(({ slug, value }) => ({
          slug,
          name: value.name || slug,
        }))
      },
      error: () => {
        savedMocks.value = []
      },
    },
  )
  cleanupMocks = () => mocks.unsubscribe()
})
let cleanupRequests: (() => void) | undefined
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(hoverTimer)
  if (import.meta.client)
    window.removeEventListener(overviewPinsEvent, updateSidebarShortcuts)
  cleanupRequests?.()
  cleanupNotes?.()
  cleanupMocks?.()
})
function newNote() {
  ui.paletteOpen = false
  if (route.path === '/notes')
    window.dispatchEvent(new Event('devdeck:new-note'))
  else void navigateTo({ path: '/notes', query: { new: '1' } })
}
const searchableGroups = computed<CommandPaletteGroup[]>(() => [
  {
    id: 'notes',
    label: 'Notes',
    items: [
      { label: 'New note', icon: 'i-lucide-file-plus', onSelect: newNote },
      ...savedNotes.value.map((note) => ({
        id: 'note:' + note.id,
        label: note.title,
        icon: 'i-lucide-file-text',
        to: { path: '/notes', query: { note: note.id } },
        onSelect: () => {
          ui.paletteOpen = false
        },
      })),
    ],
  },
  {
    id: 'pages',
    label: 'Go to',
    items: workspaceLinks.map((item) => ({
      ...item,
      onSelect: () => {
        ui.paletteOpen = false
      },
    })),
  },
  {
    id: 'tools',
    label: 'Toolbox',
    items: toolCatalog.map((tool) => ({
      label: tool.title,
      icon: tool.icon,
      to: '/tools/' + tool.slug,
      onSelect: () => {
        ui.paletteOpen = false
      },
    })),
  },
  {
    id: 'requests',
    label: 'Saved requests',
    items: savedRequests.value.map((item) => ({
      id: 'request:' + item.id,
      label: item.name || 'Untitled request',
      suffix: item.method,
      icon: 'i-lucide-send',
      to: { path: '/playground', query: { request: item.id } },
      onSelect: () => {
        ui.paletteOpen = false
      },
    })),
  },
  {
    id: 'mock',
    label: 'Mock projects',
    items: savedMocks.value.map((item) => ({
      id: 'mock:' + item.slug,
      label: item.name,
      icon: 'i-lucide-database',
      to: { path: '/mock', query: { project: item.slug } },
      onSelect: () => {
        ui.paletteOpen = false
      },
    })),
  },
])
const groups = computed<CommandPaletteGroup[]>(() => {
  const all = searchableGroups.value
  if (searchTerm.value.trim()) return all
  const byId = new Map(
    all.flatMap((group) => group.items ?? []).map((item) => [item.id, item]),
  )
  const recent = recentKeys.value.flatMap((key) => byId.get(key) ?? [])
  return [
    { id: 'recent', label: 'Recently opened', items: recent },
    ...all.filter((group) => group.id === 'pages'),
  ]
})

const themes = [
  { label: 'Light', icon: 'i-lucide-sun', value: 'light' },
  { label: 'Dark', icon: 'i-lucide-moon', value: 'dark' },
  { label: 'System', icon: 'i-lucide-monitor', value: 'system' },
] as const

const themeItems = computed(() =>
  themes.map((item) => ({
    label: item.label,
    icon: item.icon,
    type: 'checkbox' as const,
    checked: theme.value === item.value,
    onSelect: async () => {
      try {
        await setTheme(item.value)
      } catch {
        toast.add({ title: 'Could not save theme', color: 'error' })
      }
    },
  })),
)

defineShortcuts({
  meta_alt_n: { usingInput: true, handler: newNote },
  meta_k: () => {
    ui.paletteOpen = !ui.paletteOpen
  },
})
watch(
  () => route.path,
  () => {
    ui.mobileOpen = false
  },
)
</script>

<template>
  <div class="shell" :class="{ 'shell-sidebar-pinned': pinnedOpen }">
    <a class="skip-link" href="#main-content">Skip to content</a>
    <aside
      class="sidebar"
      :class="{
        'sidebar-pinned': pinnedOpen,
        'sidebar-hovered': sidebarHovered,
      }"
      @pointerenter="scheduleSidebarHover($event, true)"
      @pointerleave="scheduleSidebarHover($event, false)"
    >
      <div class="sidebar-brand-row">
        <NuxtLink to="/" class="brand" aria-label="DevDeck overview">
          <img
            class="brand-mark"
            src="/devdeck-mark.svg"
            width="40"
            height="40"
            alt=""
          />
          <span class="nav-label">DevDeck</span>
        </NuxtLink>
        <UTooltip :text="pinnedOpen ? 'Unpin sidebar' : 'Pin sidebar open'">
          <button
            type="button"
            class="sidebar-pin"
            :aria-pressed="pinnedOpen"
            :aria-label="pinnedOpen ? 'Unpin sidebar' : 'Pin sidebar open'"
            @click="toggleSidebarPin"
          >
            <UIcon
              name="i-lucide-columns-2"
              class="size-4"
              aria-hidden="true"
            />
          </button>
        </UTooltip>
      </div>
      <WorkspaceNavigation
        :groups="navigation"
        :active-to="section?.to"
        label="Workspace"
        :shortcuts="shortcuts"
      />
    </aside>
    <div class="min-w-0">
      <header class="topbar">
        <div class="topbar-context">
          <USlideover v-model:open="ui.mobileOpen" title="DevDeck" side="left">
            <UButton
              class="topbar-control md:hidden"
              icon="i-lucide-menu"
              color="neutral"
              variant="ghost"
              aria-label="Open navigation"
            />
            <template #body>
              <WorkspaceNavigation
                :groups="navigation"
                :active-to="section?.to"
                label="Mobile workspace"
                :shortcuts="shortcuts"
                @select="ui.mobileOpen = false"
              />
            </template>
          </USlideover>
          <nav class="topbar-section" aria-label="Breadcrumb">
            <span v-if="section" class="topbar-section-icon" aria-hidden="true">
              <UIcon :name="section.icon" class="size-4" />
            </span>
            <NuxtLink
              v-if="section && currentTool"
              :to="section.to"
              class="topbar-parent hidden sm:inline"
              >{{ section.label }}</NuxtLink
            >
            <UIcon
              v-if="currentTool"
              name="i-lucide-chevron-right"
              class="hidden size-3.5 shrink-0 text-muted sm:block"
              aria-hidden="true"
            />
            <component
              :is="
                currentTool?.slug === 'web-code-runner' ||
                (section && section.to !== '/' && !currentTool)
                  ? 'h1'
                  : 'span'
              "
              class="topbar-current truncate"
              aria-current="page"
              :title="currentTool?.title || section?.label"
              >{{
                currentTool?.title || section?.label || 'DevDeck'
              }}</component
            >
          </nav>
        </div>
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-search"
          class="search-trigger"
          aria-label="Search workspace"
          aria-haspopup="dialog"
          @click="ui.paletteOpen = true"
        >
          <span class="hidden md:inline">Search workspace</span>
          <span
            class="ml-auto hidden items-center gap-0.5 lg:inline-flex"
            aria-hidden="true"
          >
            <UKbd value="meta" /><UKbd value="K" />
          </span>
        </UButton>
        <div class="topbar-actions">
          <div id="workspace-page-action" class="hidden md:flex empty:hidden" />
          <div class="topbar-utilities">
            <div class="hidden md:block">
              <ClientOnly><GoogleWorkspaceLogin /></ClientOnly>
            </div>
            <UDropdownMenu :items="themeItems">
              <UButton
                color="neutral"
                variant="ghost"
                :icon="
                  theme === 'light'
                    ? 'i-lucide-sun'
                    : theme === 'dark'
                      ? 'i-lucide-moon'
                      : 'i-lucide-monitor'
                "
                aria-label="Choose theme"
                title="Choose theme"
                class="topbar-control hidden md:inline-flex"
              />
            </UDropdownMenu>
            <UPopover :content="{ align: 'end' }">
              <UButton
                color="neutral"
                variant="ghost"
                class="topbar-control md:hidden"
                aria-label="More workspace controls"
                title="More workspace controls"
                >⋯</UButton
              >
              <template #content>
                <div class="w-[min(17rem,calc(100vw-2rem))] p-2">
                  <ClientOnly><OverviewDriveStatus embedded /></ClientOnly>
                  <div class="border-t border-default p-2">
                    <p class="mb-1 text-xs font-medium text-muted">Theme</p>
                    <div
                      class="flex flex-wrap gap-1"
                      role="group"
                      aria-label="Theme"
                    >
                      <UButton
                        v-for="item in themeItems"
                        :key="item.label"
                        size="xs"
                        color="neutral"
                        :variant="item.checked ? 'soft' : 'ghost'"
                        :aria-pressed="item.checked"
                        @click="item.onSelect()"
                        >{{ item.label }}</UButton
                      >
                    </div>
                  </div>
                </div>
              </template>
            </UPopover>
          </div>
        </div>
      </header>
      <main id="main-content" tabindex="-1" class="content"><slot /></main>
    </div>
    <UModal
      v-model:open="ui.paletteOpen"
      title="Search workspace"
      description="Find pages, tools, notes, saved requests, and mock projects."
    >
      <template #body
        ><UCommandPalette
          v-model:search-term="searchTerm"
          :groups="groups"
          placeholder="Search your workspace…"
      /></template>
    </UModal>
  </div>
</template>
