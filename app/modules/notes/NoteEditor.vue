<script setup lang="ts">
import {
  Node,
  mergeAttributes,
  type Editor,
  type JSONContent,
} from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { useEditor, EditorContent, VueNodeViewRenderer } from '@tiptap/vue-3'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Highlight from '@tiptap/extension-highlight'
import { TextStyle, Color } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import {
  Details,
  DetailsContent,
  DetailsSummary,
} from '@tiptap/extension-details'
import { common, createLowlight } from 'lowlight'
import NoteImage from './NoteImage.vue'
import { getDatabase } from '~/utils/database'
import { imagePreferences, imageTypes, storeImage } from './images'
import { NoteFind, noteFindKey, type FindUpdate } from './note-find'

const db = getDatabase()
const props = defineProps<{
  content: JSONContent
  titles: { id: string; title: string }[]
}>()
const emit = defineEmits<{
  update: [JSONContent]
  blur: []
  open: [string]
}>()
const toast = useToast()
const error = ref('')
const picker = ref<HTMLInputElement>()
const images = reactive(imagePreferences())
watch(images, () => {
  try {
    localStorage.setItem('devdeck.note-images', JSON.stringify(images))
  } catch {
    /* preferences are optional */
  }
})
const prefs = reactive({ spellcheck: true, fontSize: 16, width: 760 })
try {
  Object.assign(
    prefs,
    JSON.parse(localStorage.getItem('devdeck.note-editor') || '{}'),
  )
} catch {
  /* use defaults */
}
watch(prefs, () => {
  try {
    localStorage.setItem('devdeck.note-editor', JSON.stringify(prefs))
  } catch {
    /* preferences are optional */
  }
})
const lowlight = createLowlight(common)
const imageNode = Node.create({
  name: 'noteImage',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      imageId: { default: null },
      alt: { default: '' },
      caption: { default: '' },
      width: { default: null },
      align: { default: 'left' },
    }
  },
  parseHTML() {
    return [{ tag: 'figure[data-note-image]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-note-image': '' }),
    ]
  },
  addNodeView() {
    return VueNodeViewRenderer(NoteImage)
  },
})
const callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { kind: { default: 'info' } }
  },
  parseHTML() {
    return [{ tag: 'aside[data-callout]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'aside',
      mergeAttributes(HTMLAttributes, { 'data-callout': '' }),
      0,
    ]
  },
})
const words = ref(0)
const characters = ref(0)
const slash = ref(false)
const linkQuery = ref<string | null>(null)
const suggestionIndex = ref(0)
const cursor = ref(0)
const links = computed(() =>
  props.titles
    .filter((note) =>
      note.title.toLowerCase().includes(linkQuery.value?.toLowerCase() || ''),
    )
    .slice(0, 8),
)
const language = ref('plaintext')
const languages = [
  'plaintext',
  'javascript',
  'typescript',
  'python',
  'bash',
  'json',
  'css',
  'xml',
  'sql',
  'java',
  'go',
  'rust',
]
function refresh(editor: Editor) {
  const text = editor.getText()
  words.value = text.trim().split(/\s+/).filter(Boolean).length
  characters.value = [...text].length
  const { $from, empty } = editor.state.selection
  const before = $from.parent.textBetween(0, $from.parentOffset)
  const nextSlash = empty && before === '/'
  const nextLink = empty
    ? (before.match(/\[\[([^\][\n]*)$/)?.[1] ?? null)
    : null
  if (nextSlash !== slash.value || nextLink !== linkQuery.value)
    suggestionIndex.value = 0
  slash.value = nextSlash
  linkQuery.value = nextLink
  cursor.value = $from.pos
  language.value = editor.getAttributes('codeBlock').language || 'plaintext'
}
async function insertFiles(files: File[], target: Editor, position?: number) {
  error.value = ''
  try {
    const estimate = await navigator.storage?.estimate()
    if (
      estimate?.quota &&
      estimate.usage &&
      estimate.usage / estimate.quota >= 0.85
    )
      toast.add({ title: 'Browser storage is nearly full', color: 'warning' })
    for (const file of files) {
      const imageId = await storeImage(file, db)
      if (target.isDestroyed) return
      const node = {
        type: 'noteImage',
        attrs: { imageId, alt: file.name.replace(/\.[^.]+$/, '') },
      }
      if (
        position !== undefined &&
        position <= target.state.doc.content.size
      ) {
        target.chain().focus().insertContentAt(position, node).run()
        position = undefined
      } else target.chain().focus().insertContent(node).run()
    }
  } catch (failure) {
    error.value =
      failure instanceof Error ? failure.message : 'Could not insert image.'
  }
}
const editor = useEditor({
  content: props.content,
  extensions: [
    NoteFind,
    StarterKit.configure({ codeBlock: false, link: { openOnClick: false } }),
    TableKit.configure({ table: { resizable: true } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: true }),
    TextStyle,
    Color,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    CodeBlockLowlight.configure({ lowlight }),
    Details.configure({ persist: true }),
    DetailsSummary,
    DetailsContent,
    callout,
    imageNode,
  ],
  editorProps: {
    attributes: {
      'aria-label': 'Note content',
      role: 'textbox',
      'aria-multiline': 'true',
      class: 'note-content outline-none',
    },
    handleKeyDown(_view, event) {
      const options = slash.value
        ? blocks
        : linkQuery.value !== null
          ? links.value
          : []
      if (!options.length) return false
      if (event.key === 'Escape') {
        slash.value = false
        linkQuery.value = null
        return true
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        suggestionIndex.value =
          (suggestionIndex.value + delta + options.length) % options.length
        return true
      }
      if (event.key !== 'Enter') return false
      const option = options[suggestionIndex.value]
      if (!option) return false
      if (typeof option === 'string') insertBlock(option, true)
      else addLink(option)
      return true
    },
    handleTextInput(view, from, to, text) {
      if (text !== ']' || from !== to || !editor.value) return false
      const position = view.state.doc.resolve(from)
      const before = position.parent.textBetween(0, position.parentOffset)
      const match = before.match(/\[\[([^\][\n]+)\]$/)
      if (!match) return false
      const title = match[1]!.trim().toLowerCase()
      const target = props.titles.find(
        (note) => note.title.toLowerCase() === title,
      )
      if (!target) return false
      return editor.value.commands.insertContentAt(
        { from: from - match[0].length, to },
        {
          type: 'text',
          text: match[0] + ']',
          marks: [
            { type: 'link', attrs: { href: '/notes?note=' + target.id } },
          ],
        },
      )
    },
    handlePaste(_view, event) {
      const files = [...(event.clipboardData?.files || [])].filter((file) =>
        imageTypes.includes(file.type),
      )
      if (!files.length || !editor.value) return false
      event.preventDefault()
      void insertFiles(files, editor.value)
      return true
    },
    handleDrop(view, event, _slice, moved) {
      const files = [...(event.dataTransfer?.files || [])].filter((file) =>
        imageTypes.includes(file.type),
      )
      if (moved || !files.length || !editor.value) return false
      event.preventDefault()
      void insertFiles(
        files,
        editor.value,
        view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos,
      )
      return true
    },
  },
  onCreate: ({ editor }) => refresh(editor),
  onUpdate: ({ editor }) => {
    emit('update', editor.getJSON())
    refresh(editor)
  },
  onSelectionUpdate: ({ editor }) => refresh(editor),
  onBlur: () => emit('blur'),
})
watch(
  () => props.content,
  (content) => {
    if (
      editor.value &&
      JSON.stringify(editor.value.getJSON()) !== JSON.stringify(content)
    ) {
      editor.value.commands.setContent(content, { emitUpdate: false })
      refresh(editor.value)
    }
  },
)
watchEffect(() =>
  editor.value?.setOptions({
    editorProps: {
      ...editor.value.options.editorProps,
      attributes: {
        ...editor.value.options.editorProps.attributes,
        spellcheck: String(prefs.spellcheck),
      },
    },
  }),
)
const blocks = [
  'Heading',
  'Bullet list',
  'Numbered list',
  'Task list',
  'Table',
  'Code block',
  'Quote',
  'Divider',
  'Info callout',
  'Warning callout',
  'Tip callout',
  'Collapsible section',
  'Image',
]
function insertBlock(name: string, removeSlash = false) {
  const current = editor.value
  if (!current) return
  const chain = current.chain().focus()
  if (removeSlash && slash.value)
    chain.deleteRange({ from: cursor.value - 1, to: cursor.value })
  switch (name) {
    case 'Heading':
      chain.toggleHeading({ level: 2 }).run()
      break
    case 'Bullet list':
      chain.toggleBulletList().run()
      break
    case 'Numbered list':
      chain.toggleOrderedList().run()
      break
    case 'Task list':
      chain.toggleTaskList().run()
      break
    case 'Table':
      chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
      break
    case 'Code block':
      chain.toggleCodeBlock().run()
      break
    case 'Quote':
      chain.toggleBlockquote().run()
      break
    case 'Divider':
      chain.setHorizontalRule().run()
      break
    case 'Collapsible section':
      chain.setDetails().run()
      break
    case 'Image':
      chain.run()
      picker.value?.click()
      break
    default:
      chain
        .insertContent({
          type: 'callout',
          attrs: { kind: name.split(' ')[0]?.toLowerCase() },
          content: [{ type: 'paragraph' }],
        })
        .run()
  }
}
function addLink(note: { id: string; title: string }) {
  if (linkQuery.value === null) return
  const text = '[[' + note.title + ']]'
  editor.value
    ?.chain()
    .focus()
    .insertContentAt(
      { from: cursor.value - linkQuery.value.length - 2, to: cursor.value },
      {
        type: 'text',
        text,
        marks: [{ type: 'link', attrs: { href: '/notes?note=' + note.id } }],
      },
    )
    .run()
  linkQuery.value = null
}
function clickLink(event: MouseEvent) {
  const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>(
    'a[href]',
  )
  if (!anchor) return
  const url = new URL(anchor.href, location.origin)
  if (url.origin !== location.origin || url.pathname !== '/notes') return
  const id = url.searchParams.get('note')
  if (id) {
    event.preventDefault()
    emit('open', id)
  }
}
const linkOpen = ref(false)
const linkUrl = ref('')
const linkLabel = ref('')
const linkError = ref('')
const editingLink = ref(false)
const insertingLink = ref(false)
function externalLink() {
  const current = editor.value
  if (!current) return
  editingLink.value = current.isActive('link')
  insertingLink.value = !editingLink.value && current.state.selection.empty
  linkUrl.value = current.getAttributes('link').href || ''
  linkLabel.value = ''
  linkError.value = ''
  linkOpen.value = true
}
function saveLink() {
  const current = editor.value
  if (!current) return
  const href = linkUrl.value.trim()
  if (!/^https?:\/\//i.test(href) || !URL.canParse(href)) {
    linkError.value = 'Enter a valid URL starting with http:// or https://.'
    return
  }
  const chain = current.chain()
  const applied = insertingLink.value
    ? chain
        .insertContent({
          type: 'text',
          text: linkLabel.value.trim() || href,
          marks: [{ type: 'link', attrs: { href } }],
        })
        .run()
    : chain.extendMarkRange('link').setLink({ href }).run()
  if (!applied) {
    linkError.value = 'Select text that supports links, then try again.'
    return
  }
  closeLink()
}
function closeLink() {
  linkOpen.value = false
  void nextTick(() => editor.value?.commands.focus())
}
function removeLink() {
  editor.value?.chain().extendMarkRange('link').unsetLink().run()
  closeLink()
}
const highlightOpen = ref(false)
const highlightColors = [
  { name: 'Yellow', value: '#fde68a' },
  { name: 'Green', value: '#bbf7d0' },
  { name: 'Blue', value: '#bfdbfe' },
  { name: 'Pink', value: '#fbcfe8' },
  { name: 'Purple', value: '#ddd6fe' },
]
function applyHighlight(color?: string) {
  const chain = editor.value?.chain().focus()
  if (color) chain?.setHighlight({ color }).run()
  else chain?.unsetHighlight().run()
  highlightOpen.value = false
}
async function copyCode() {
  const code = editor.value?.state.selection.$from.parent.textContent
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    toast.add({ title: 'Code copied' })
  } catch {
    error.value = 'Clipboard access is unavailable.'
  }
}
function chooseStyle(event: Event) {
  const target = event.target as HTMLSelectElement
  const level = Number(target.value) as 1 | 2 | 3 | 4 | 5 | 6
  if (!editor.value || !target.value) return
  if (level) editor.value.chain().focus().setHeading({ level }).run()
  else editor.value.chain().focus().setParagraph().run()
}
function chooseBlock(event: Event) {
  const target = event.target as HTMLSelectElement
  if (target.value) insertBlock(target.value)
  target.value = ''
}
function chooseImages(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files && editor.value)
    void insertFiles([...input.files], editor.value)
  input.value = ''
}
const tableActions = {
  'Add row': () => editor.value?.chain().focus().addRowAfter().run(),
  'Remove row': () => editor.value?.chain().focus().deleteRow().run(),
  'Add column': () => editor.value?.chain().focus().addColumnAfter().run(),
  'Remove column': () => editor.value?.chain().focus().deleteColumn().run(),
  'Delete table': () => editor.value?.chain().focus().deleteTable().run(),
}
const inlineFormats = [
  {
    name: 'bold',
    label: 'Bold',
    glyph: 'B',
    glyphClass: 'font-bold',
    apply: (editor: Editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    name: 'italic',
    label: 'Italic',
    glyph: 'I',
    glyphClass: 'font-serif italic',
    apply: (editor: Editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    name: 'underline',
    label: 'Underline',
    glyph: 'U',
    glyphClass: 'underline underline-offset-2',
    apply: (editor: Editor) => editor.chain().focus().toggleUnderline().run(),
  },
  {
    name: 'strike',
    label: 'Strikethrough',
    glyph: 'S',
    glyphClass: 'line-through',
    apply: (editor: Editor) => editor.chain().focus().toggleStrike().run(),
  },
  {
    name: 'code',
    label: 'Inline code',
    glyph: '</>',
    glyphClass: 'font-mono text-xs',
    apply: (editor: Editor) => editor.chain().focus().toggleCode().run(),
  },
]
const alignments = [
  { value: 'left', label: 'Align left' },
  { value: 'center', label: 'Align center' },
  { value: 'right', label: 'Align right' },
  { value: 'justify', label: 'Justify' },
]
const findOpen = ref(false)
const compactToolbar = useMediaQuery('(max-width: 639px)')
const moreFormatting = ref(false)
const visibleFormats = computed(() =>
  !compactToolbar.value || moreFormatting.value
    ? inlineFormats
    : inlineFormats.slice(0, 3),
)
const headings = computed(() => {
  const entries: { position: number; level: number; title: string }[] = []
  editor.value?.state.doc.descendants((node, position) => {
    if (node.type.name === 'heading' && node.textContent.trim())
      entries.push({
        position,
        level: Number(node.attrs.level),
        title: node.textContent,
      })
  })
  return entries
})
function jumpToHeading(position: number) {
  const target = editor.value?.view.nodeDOM(position)
  if (target instanceof HTMLElement) target.scrollIntoView({ block: 'start' })
}
const findQuery = ref('')
const findInput = useTemplateRef<HTMLInputElement>('find-input')
const replaceOpen = ref(false)
const replacement = ref('')
const matchCase = ref(false)
const replacementStatus = ref('')
const findState = computed(() =>
  editor.value ? noteFindKey.getState(editor.value.state) : undefined,
)
const findCount = computed(() => findState.value?.matches.length ?? 0)
function scrollToMatch(current: Editor) {
  if (findOpen.value)
    current.view.dom
      .querySelector('.note-find-current')
      ?.scrollIntoView({ block: 'nearest' })
}
function updateFind(update: FindUpdate) {
  const current = editor.value
  if (!current) return
  current.view.dispatch(current.state.tr.setMeta(noteFindKey, update))
  scrollToMatch(current)
}
function replaceMatches(all: boolean) {
  const current = editor.value
  if (!current) return
  const find = noteFindKey.getState(current.state)
  const match = find?.matches[find.index]
  if (!find || !match) return
  const matches = all ? find.matches : [match]
  const transaction = closeHistory(current.state.tr)
  for (const { from, to } of matches.slice().reverse())
    transaction.insertText(replacement.value, from, to)
  if (!all)
    transaction.setMeta(noteFindKey, {
      after: match.from + replacement.value.length,
    })
  current.view.dispatch(transaction)
  replacementStatus.value =
    matches.length === 1
      ? 'Replaced 1 match'
      : 'Replaced ' + matches.length + ' matches'
  scrollToMatch(current)
}
watch(
  [findQuery, matchCase],
  ([query, sensitive]) => {
    replacementStatus.value = ''
    updateFind({ query, matchCase: sensitive })
  },
  { flush: 'sync' },
)
function showFind() {
  findOpen.value = true
  void nextTick(() => {
    findInput.value?.focus()
    findInput.value?.select()
  })
}
function closeFind() {
  findOpen.value = false
  findQuery.value = ''
  replaceOpen.value = false
  replacement.value = ''
  editor.value?.commands.focus()
}
function findShortcut(event: KeyboardEvent) {
  if (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    event.key.toLowerCase() === 'f'
  ) {
    event.preventDefault()
    showFind()
  }
}
</script>
<template>
  <div v-if="editor" class="space-y-3" @keydown="findShortcut">
    <div class="sticky top-[var(--workspace-header-height)] z-10 space-y-2">
      <div
        class="notes-format-bar flex flex-wrap items-center gap-1.5 rounded-[0.9rem] border border-default bg-default p-1.5 shadow-sm"
        role="toolbar"
        aria-label="Formatting"
      >
        <div
          class="flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
          role="group"
          aria-label="Text style"
        >
          <select
            aria-label="Block style"
            class="h-8 max-w-28 rounded-md bg-transparent px-2 text-xs font-medium text-default hover:bg-elevated focus-visible:outline-primary"
            :value="
              editor.isActive('heading')
                ? editor.getAttributes('heading').level
                : editor.isActive('paragraph')
                  ? 0
                  : ''
            "
            @change="chooseStyle"
          >
            <option value="" disabled>Style</option>
            <option value="0">Paragraph</option>
            <option v-for="level in 6" :key="level" :value="level">
              Heading {{ level }}
            </option>
          </select>
        </div>
        <div
          class="flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
          role="group"
          aria-label="Text formatting"
        >
          <UTooltip
            v-for="format in visibleFormats"
            :key="format.name"
            :text="format.label"
          >
            <UButton
              square
              size="sm"
              :color="editor.isActive(format.name) ? 'primary' : 'neutral'"
              :variant="editor.isActive(format.name) ? 'soft' : 'ghost'"
              :aria-label="format.label"
              :aria-pressed="editor.isActive(format.name)"
              @mousedown.prevent
              @click="format.apply(editor)"
            >
              <span aria-hidden="true" :class="format.glyphClass">{{
                format.glyph
              }}</span>
            </UButton>
          </UTooltip>
          <UPopover v-model:open="highlightOpen">
            <UButton
              square
              size="sm"
              :color="editor.isActive('highlight') ? 'primary' : 'neutral'"
              :variant="editor.isActive('highlight') ? 'soft' : 'ghost'"
              aria-label="Highlight"
              title="Highlight color"
              @mousedown.prevent
            >
              <span aria-hidden="true" class="border-b-2 border-warning"
                >H</span
              >
            </UButton>
            <template #content>
              <div class="space-y-2 p-3">
                <p class="text-xs font-medium">Highlight color</p>
                <div class="flex gap-1.5">
                  <button
                    v-for="color in highlightColors"
                    :key="color.value"
                    type="button"
                    class="size-7 rounded-md border border-default focus-visible:outline-2 focus-visible:outline-primary"
                    :title="color.name"
                    :aria-label="color.name + ' highlight'"
                    :aria-pressed="
                      editor?.isActive('highlight', { color: color.value })
                    "
                    :style="{ backgroundColor: color.value }"
                    @click="applyHighlight(color.value)"
                  />
                </div>
                <UButton
                  size="xs"
                  variant="ghost"
                  color="neutral"
                  @click="applyHighlight()"
                  >Remove highlight</UButton
                >
              </div>
            </template>
          </UPopover>
          <label
            v-show="!compactToolbar || moreFormatting"
            class="relative grid size-8 cursor-pointer place-items-center rounded-md text-muted hover:bg-elevated hover:text-default focus-within:outline-2 focus-within:outline-primary"
            title="Text color"
          >
            <span
              aria-hidden="true"
              class="border-b-2 leading-4 font-semibold text-default"
              :style="{
                borderColor:
                  editor.getAttributes('textStyle').color || 'currentColor',
              }"
              >A</span
            >
            <input
              aria-label="Text color"
              type="color"
              class="absolute inset-0 size-full cursor-pointer opacity-0"
              :value="editor.getAttributes('textStyle').color || '#000000'"
              @change="
                editor
                  .chain()
                  .focus()
                  .setColor(($event.target as HTMLInputElement).value)
                  .run()
              "
            />
          </label>
        </div>
        <div
          v-show="!compactToolbar || moreFormatting"
          class="flex max-w-full flex-wrap items-center gap-0.5 rounded-lg bg-muted p-0.5"
          role="group"
          aria-label="Layout and inserts"
        >
          <select
            aria-label="Text alignment"
            class="h-8 max-w-28 rounded-md bg-transparent px-2 text-xs font-medium text-default hover:bg-elevated focus-visible:outline-primary"
            :value="
              alignments.find(({ value }) =>
                editor?.isActive({ textAlign: value }),
              )?.value ?? 'left'
            "
            @change="
              editor
                .chain()
                .focus()
                .setTextAlign(($event.target as HTMLSelectElement).value)
                .run()
            "
          >
            <option
              v-for="alignment in alignments"
              :key="alignment.value"
              :value="alignment.value"
            >
              {{ alignment.label }}
            </option>
          </select>
          <select
            aria-label="Insert block"
            class="h-8 max-w-24 rounded-md bg-transparent px-2 text-xs font-medium text-default hover:bg-elevated focus-visible:outline-primary"
            @change="chooseBlock"
          >
            <option value="">Insert</option>
            <option v-for="block in blocks" :key="block">{{ block }}</option>
          </select>
          <UTooltip text="Link">
            <UButton
              square
              size="sm"
              color="neutral"
              variant="ghost"
              icon="i-lucide-link"
              aria-label="Link"
              @mousedown.prevent
              @click="externalLink"
            />
          </UTooltip>
          <UTooltip text="Insert image">
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              aria-label="Insert image"
              @mousedown.prevent
              @click="picker?.click()"
              >Image</UButton
            >
          </UTooltip>
        </div>
        <div
          v-show="!compactToolbar || moreFormatting"
          class="flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
          role="group"
          aria-label="Edit history"
        >
          <UTooltip text="Undo">
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              aria-label="Undo"
              :disabled="!editor.can().undo()"
              @mousedown.prevent
              @click="editor.chain().focus().undo().run()"
              >Undo</UButton
            >
          </UTooltip>
          <UTooltip text="Redo">
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              aria-label="Redo"
              :disabled="!editor.can().redo()"
              @mousedown.prevent
              @click="editor.chain().focus().redo().run()"
              >Redo</UButton
            >
          </UTooltip>
        </div>
        <UButton
          size="sm"
          color="neutral"
          :variant="findOpen ? 'soft' : 'ghost'"
          icon="i-lucide-search"
          :aria-expanded="findOpen"
          aria-label="Find in note"
          @click="showFind"
          >Find</UButton
        >
        <UButton
          v-if="compactToolbar"
          size="sm"
          color="neutral"
          :variant="moreFormatting ? 'soft' : 'ghost'"
          :aria-expanded="moreFormatting"
          aria-label="More formatting"
          @click="moreFormatting = !moreFormatting"
          >More</UButton
        >
      </div>
      <div
        v-if="findOpen"
        role="search"
        aria-label="Find in note"
        class="flex flex-wrap items-center gap-2 rounded-lg border border-default bg-muted p-2"
        @keydown.esc.stop.prevent="closeFind"
      >
        <input
          ref="find-input"
          v-model="findQuery"
          aria-label="Find text in note"
          placeholder="Find text…"
          class="min-w-0 flex-1 basis-36 rounded-md border border-default bg-default px-3 py-1.5 text-sm"
          @keydown.enter.prevent="
            updateFind({ step: $event.shiftKey ? -1 : 1 })
          "
        />
        <span role="status" class="text-xs text-muted">
          {{
            !findQuery
              ? ''
              : findCount
                ? (findState?.index ?? 0) + 1 + ' of ' + findCount
                : 'No matches'
          }}
        </span>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="!findCount"
          @click="updateFind({ step: -1 })"
          >Previous</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :disabled="!findCount"
          @click="updateFind({ step: 1 })"
          >Next</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          :variant="matchCase ? 'soft' : 'ghost'"
          :aria-pressed="matchCase"
          @click="matchCase = !matchCase"
          >Match case</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          :variant="replaceOpen ? 'soft' : 'ghost'"
          :aria-expanded="replaceOpen"
          @click="replaceOpen = !replaceOpen"
          >Replace options</UButton
        >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Close find"
          @click="closeFind"
          >Close</UButton
        >
        <form
          v-if="replaceOpen"
          class="flex w-full flex-wrap items-center gap-2 border-t border-default pt-2"
          @submit.prevent="replaceMatches(false)"
        >
          <input
            v-model="replacement"
            aria-label="Replace with"
            placeholder="Replace with…"
            class="min-w-0 flex-1 basis-36 rounded-md border border-default bg-default px-3 py-1.5 text-sm"
          />
          <UButton type="submit" size="xs" :disabled="!findCount"
            >Replace</UButton
          >
          <UButton
            type="button"
            size="xs"
            color="neutral"
            variant="outline"
            :disabled="!findCount"
            @click="replaceMatches(true)"
            >Replace all</UButton
          >
          <span
            v-if="replacementStatus"
            role="status"
            class="text-xs text-muted"
            >{{ replacementStatus }}</span
          >
        </form>
      </div>
    </div>
    <UModal
      v-model:open="linkOpen"
      :title="editingLink ? 'Edit link' : 'Insert link'"
      description="Use an HTTP or HTTPS address."
    >
      <template #body>
        <form class="space-y-4" @submit.prevent="saveLink">
          <UFormField label="Link URL" :error="linkError">
            <UInput
              v-model="linkUrl"
              inputmode="url"
              placeholder="https://example.com"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="insertingLink"
            label="Display text"
            help="Leave blank to display the address."
          >
            <UInput v-model="linkLabel" class="w-full" />
          </UFormField>
          <div class="flex flex-wrap justify-end gap-2">
            <UButton
              v-if="editingLink"
              color="error"
              variant="ghost"
              @click="removeLink"
              >Remove link</UButton
            >
            <UButton color="neutral" variant="ghost" @click="closeLink"
              >Cancel</UButton
            >
            <UButton type="submit">{{
              editingLink ? 'Save link' : 'Insert link'
            }}</UButton>
          </div>
        </form>
      </template>
    </UModal>
    <input
      ref="picker"
      type="file"
      class="hidden"
      multiple
      :accept="imageTypes.join(',')"
      @change="chooseImages"
    />
    <BubbleMenu v-if="editor" :editor="editor"
      ><div class="flex rounded border border-default bg-elevated p-1 shadow">
        <UButton
          size="xs"
          variant="ghost"
          @click="editor.chain().focus().toggleBold().run()"
          >Bold</UButton
        ><UButton
          size="xs"
          variant="ghost"
          @click="editor.chain().focus().toggleItalic().run()"
          >Italic</UButton
        ><UButton size="xs" variant="ghost" @click="externalLink"
          >Link</UButton
        >
      </div></BubbleMenu
    >
    <div v-if="editor?.isActive('table')" class="flex flex-wrap gap-1">
      <UButton
        v-for="(action, label) in tableActions"
        :key="label"
        size="xs"
        variant="outline"
        @click="action"
        >{{ label }}</UButton
      >
    </div>
    <div v-if="editor?.isActive('codeBlock')" class="flex gap-2">
      <label class="text-sm"
        >Language
        <select
          v-model="language"
          class="bg-default"
          @change="
            editor
              .chain()
              .focus()
              .updateAttributes('codeBlock', { language })
              .run()
          "
        >
          <option v-for="option in languages" :key="option">
            {{ option }}
          </option>
        </select></label
      ><UButton size="xs" variant="outline" @click="copyCode"
        >Copy code</UButton
      >
    </div>
    <div
      v-if="slash"
      class="flex flex-wrap gap-1 rounded border border-default p-2"
      aria-label="Slash commands"
    >
      <UButton
        v-for="(block, index) in blocks"
        :key="block"
        size="xs"
        :variant="suggestionIndex === index ? 'soft' : 'outline'"
        @mousedown.prevent
        @click="insertBlock(block, true)"
        >{{ block }}</UButton
      >
    </div>
    <div
      v-if="linkQuery !== null && links.length"
      class="flex flex-wrap gap-1 rounded border border-default p-2"
      aria-label="Link suggestions"
    >
      <UButton
        v-for="(note, index) in links"
        :key="note.id"
        size="xs"
        :variant="suggestionIndex === index ? 'soft' : 'outline'"
        @mousedown.prevent
        @click="addLink(note)"
        >{{ note.title }}</UButton
      >
    </div>
    <p v-if="error" class="text-error text-sm" role="alert">{{ error }}</p>
    <details
      v-if="headings.length"
      class="rounded-lg border border-default bg-muted/40 px-3 py-2.5 text-sm"
    >
      <summary
        class="cursor-pointer font-medium text-muted hover:text-default"
      >
        Outline
      </summary>
      <nav aria-label="Note outline" class="mt-2 max-h-56 overflow-auto">
        <ul>
          <li v-for="heading in headings" :key="heading.position">
            <button
              type="button"
              class="w-full rounded-md py-1 pr-2 text-left break-words text-muted hover:bg-elevated hover:text-default"
              :style="{
                paddingInlineStart: 8 + (heading.level - 1) * 10 + 'px',
              }"
              @click="jumpToHeading(heading.position)"
            >
              {{ heading.title }}
            </button>
          </li>
        </ul>
      </nav>
    </details>
    <div class="notes-writing-surface rounded-[0.9rem] border border-default">
      <EditorContent
        :editor="editor"
        class="mx-auto min-w-0"
        :style="{
          fontSize: prefs.fontSize + 'px',
          maxWidth: prefs.width + 'px',
        }"
        @click="clickLink"
      />
    </div>
    <footer
      class="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted"
    >
      <span
        >{{ words }} words · {{ characters }} characters ·
        {{ Math.ceil(words / 220) }} min read</span
      >
      <details class="max-w-full">
        <summary class="cursor-pointer font-medium hover:text-default">
          Editor preferences
        </summary>
        <div class="flex flex-wrap gap-3 py-2">
          <label
            ><input v-model="prefs.spellcheck" type="checkbox" />
            Spellcheck</label
          ><label
            >Font size
            <input
              v-model.number="prefs.fontSize"
              type="range"
              min="12"
              max="28" /></label
          ><label
            >Line width
            <input
              v-model.number="prefs.width"
              type="range"
              min="320"
              max="1200" /></label
          ><label
            >Image max dimension
            <input
              v-model.number="images.maxDimension"
              type="number"
              min="256"
              max="8192"
              class="w-20 bg-default" /></label
          ><label
            >Image quality
            <input
              v-model.number="images.quality"
              type="range"
              min=".1"
              max="1"
              step=".05"
          /></label>
        </div>
      </details>
    </footer>
  </div>
</template>
<style>
.notes-format-bar {
  box-shadow: 0 6px 18px -14px rgb(0 0 0 / 35%);
}
.notes-writing-surface {
  background: color-mix(in srgb, var(--ui-bg) 92%, var(--ui-bg-muted));
}
.notes-writing-surface:focus-within {
  border-color: color-mix(in srgb, var(--ui-primary) 32%, var(--ui-border));
}
.note-content {
  min-height: clamp(20rem, 46vh, 34rem);
  padding: clamp(0.875rem, 2.5vw, 2rem);
  overflow-wrap: anywhere;
  line-height: 1.75;
}
.note-content
  > p:only-child:has(> br.ProseMirror-trailingBreak):not(
    :has(> :not(br))
  )::before {
  content: 'Start writing…';
  float: inline-start;
  height: 0;
  color: var(--ui-text-muted);
  pointer-events: none;
}
.note-content p {
  margin-block: 0.35em;
}
.note-content h1,
.note-content h2,
.note-content h3,
.note-content h4,
.note-content h5,
.note-content h6 {
  scroll-margin-top: calc(var(--workspace-header-height) + 5rem);
  font-weight: 700;
  margin-top: 0.65em;
}
.note-content h1 {
  font-size: 1.9em;
}
.note-content h2 {
  font-size: 1.55em;
}
.note-content h3 {
  font-size: 1.25em;
}
.note-content ul {
  list-style: disc;
  padding-left: 1.5em;
}
.note-content ol {
  list-style: decimal;
  padding-left: 1.5em;
}
.note-content ul[data-type='taskList'] {
  list-style: none;
}
.note-content li[data-type='taskItem'] {
  display: flex;
  gap: 0.5em;
}
.note-content a {
  text-decoration: underline;
  color: var(--ui-primary);
}
.note-content mark {
  color: #172033;
  border-radius: 0.15em;
}
.note-content .note-find-match {
  background: color-mix(in srgb, var(--ui-primary) 24%, transparent);
  border-radius: 0.15em;
}
.note-content .note-find-current {
  outline: 2px solid var(--ui-primary);
  outline-offset: 1px;
}
.note-content pre,
.note-content blockquote,
.note-content aside,
.note-content div[data-type='details'] {
  background: var(--ui-bg-elevated);
  padding: 0.65em;
  border-radius: 0.4em;
  margin-block: 0.5em;
}
.note-content aside {
  border-left: 0.3em solid var(--ui-info);
}
.note-content aside[kind='warning'] {
  border-left-color: var(--ui-warning);
}
.note-content aside[kind='tip'] {
  border-left-color: var(--ui-success);
}
.note-content .tableWrapper,
.note-content pre {
  overflow-x: auto;
}
.note-content td,
.note-content th {
  border: 1px solid var(--ui-border);
  min-width: 2em;
  padding: 0.35em;
  position: relative;
}
.note-content .column-resize-handle {
  position: absolute;
  right: -2px;
  top: 0;
  bottom: 0;
  width: 4px;
  background: var(--ui-primary);
}
.note-content .selectedCell {
  background: var(--ui-bg-accented);
}
.note-content code {
  background: var(--ui-bg-elevated);
  border-radius: 0.2em;
}
.note-content .hljs-keyword,
.note-content .hljs-selector-tag {
  color: var(--ui-primary);
}
.note-content .hljs-string,
.note-content .hljs-attr {
  color: var(--ui-success);
}
.note-content .hljs-comment {
  color: var(--ui-text-muted);
}
.note-content .hljs-number,
.note-content .hljs-literal {
  color: var(--ui-warning);
}
.note-content [data-type='details'] > button::before {
  content: '▸';
}
.note-content [data-type='details'].is-open > button::before {
  content: '▾';
}
.note-content [data-type='details'] > button {
  float: left;
  margin-right: 0.5em;
}
.note-content [data-type='details'] > div {
  overflow: hidden;
}
</style>
