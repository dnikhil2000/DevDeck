<script setup lang="ts">
import type { EditorView } from 'codemirror'
import type { Extension } from '@codemirror/state'

const props = defineProps<{
  modelValue: string
  label: string
  language?: 'json' | 'yaml' | 'regex' | 'diff' | 'html' | 'css' | 'javascript'
  readonly?: boolean
  highlights?: { start: number; end: number }[]
  id?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const host = useTemplateRef<HTMLDivElement>('host')
const plain = useTemplateRef<HTMLTextAreaElement>('plain')
const fallback = ref(true)
const keyboardHint = useId()
const position = shallowRef({ line: 1, column: 1 })
const wrapping = ref(false)
const languageLabel = computed(() =>
  props.language === 'regex'
    ? 'Regex'
    : props.language?.toUpperCase() || 'Plain text',
)
let editor: EditorView | undefined
let updateHighlights: (() => void) | undefined
let findInEditor: (() => void) | undefined
let toggleWrap: (() => void) | undefined
let disposed = false

onMounted(async () => {
  if (!import.meta.client) return
  try {
    const { readSettings, getTemporarySettings } =
      await import('~/utils/database')
    const [
      { EditorView, basicSetup },
      { Decoration, keymap },
      { Compartment, EditorState },
      { syntaxHighlighting, HighlightStyle, StreamLanguage, indentUnit },
      { tags },
      { indentWithTab },
      { openSearchPanel },
      settings,
    ] = await Promise.all([
      import('codemirror'),
      import('@codemirror/view'),
      import('@codemirror/state'),
      import('@codemirror/language'),
      import('@lezer/highlight'),
      import('@codemirror/commands'),
      import('@codemirror/search'),
      readSettings().catch(getTemporarySettings),
    ])
    let language: Extension = []
    if (props.language === 'json')
      language = (await import('@codemirror/lang-json')).json()
    if (props.language === 'yaml')
      language = (await import('@codemirror/lang-yaml')).yaml()
    if (props.language === 'html')
      language = (await import('@codemirror/lang-html')).html()
    if (props.language === 'css')
      language = (await import('@codemirror/lang-css')).css()
    if (props.language === 'javascript')
      language = (await import('@codemirror/lang-javascript')).javascript()
    if (props.language === 'diff') {
      language = StreamLanguage.define({
        token(stream) {
          const added = stream.peek() === '+'
          const removed = stream.peek() === '-'
          stream.skipToEnd()
          return added ? 'inserted' : removed ? 'deleted' : null
        },
      })
    }
    if (props.language === 'regex') {
      language = StreamLanguage.define({
        token(stream) {
          if (stream.match(/\\./)) return 'string'
          if (stream.match(/[+*?^$|()[\]{}]/)) return 'operator'
          stream.next()
          return null
        },
      })
    }
    if (disposed || !host.value) return
    const tabIndents =
      !props.readonly && !host.value.closest('.tool-editor-short')
    const marks = Decoration.mark({ class: 'tool-regex-match' })
    const highlightCompartment = new Compartment()
    const wrappingCompartment = new Compartment()
    wrapping.value = settings.wordWrap
    const wrapExtension = () => (wrapping.value ? EditorView.lineWrapping : [])
    const decorations = () =>
      EditorView.decorations.of(
        Decoration.set(
          (props.highlights ?? [])
            .filter(
              (mark) =>
                mark.start < mark.end && mark.end <= props.modelValue.length,
            )
            .map((mark) => marks.range(mark.start, mark.end)),
          true,
        ),
      )
    const highlightTheme = syntaxHighlighting(
      HighlightStyle.define([
        { tag: tags.inserted, color: 'var(--tool-added)' },
        { tag: tags.deleted, color: 'var(--tool-removed)' },
        { tag: tags.propertyName, color: 'var(--tool-property)' },
        { tag: tags.string, color: 'var(--tool-string)' },
        {
          tag: [tags.number, tags.bool, tags.null],
          color: 'var(--tool-literal)',
        },
        { tag: [tags.keyword, tags.operator], color: 'var(--tool-property)' },
        { tag: tags.comment, color: 'var(--ui-text-muted)' },
      ]),
    )
    editor = new EditorView({
      parent: host.value,
      doc: props.modelValue,
      extensions: [
        basicSetup,
        language,
        ...(tabIndents ? [keymap.of([indentWithTab])] : []),
        highlightTheme,
        highlightCompartment.of(decorations()),
        EditorState.readOnly.of(!!props.readonly),
        EditorState.tabSize.of(settings.tabSize),
        indentUnit.of(' '.repeat(settings.tabSize)),
        EditorView.editable.of(!props.readonly),
        EditorView.contentAttributes.of({
          'aria-label': props.label,
          spellcheck: 'false',
          autocapitalize: 'off',
          ...(tabIndents ? { 'aria-describedby': keyboardHint } : {}),
          ...(props.id ? { id: props.id } : {}),
          ...(props.readonly ? { 'aria-readonly': 'true', tabindex: '0' } : {}),
        }),
        wrappingCompartment.of(wrapExtension()),
        EditorView.theme({
          '&': { height: '100%', fontSize: settings.fontSize + 'px' },
          '.cm-content': {
            tabSize: String(settings.tabSize),
            padding: '0.65rem 0',
          },
          '.cm-line': { padding: '0 0.65rem' },
          '.cm-scroller': {
            overflow: 'auto',
            lineHeight: '1.65',
            fontFamily: 'var(--font-mono)',
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head
            const line = update.state.doc.lineAt(head)
            position.value = { line: line.number, column: head - line.from + 1 }
          }
          if (update.docChanged && !props.readonly) {
            const value = update.state.doc.toString()
            if (value !== props.modelValue) emit('update:modelValue', value)
          }
        }),
      ],
    })
    findInEditor = () => {
      if (editor) openSearchPanel(editor)
    }
    toggleWrap = () => {
      if (!editor) return
      wrapping.value = !wrapping.value
      editor.dispatch({
        effects: wrappingCompartment.reconfigure(wrapExtension()),
      })
    }
    updateHighlights = () => {
      if (!editor) return
      editor.dispatch({
        effects: highlightCompartment.reconfigure(decorations()),
      })
    }
    fallback.value = false
  } catch {
    fallback.value = true
  }
})
watch(
  () => props.modelValue,
  (value) => {
    if (!editor) return
    const previous = editor.state.doc.toString()
    if (previous === value) return
    let from = 0
    let to = previous.length
    let end = value.length
    while (from < to && from < end && previous[from] === value[from]) from++
    while (to > from && end > from && previous[to - 1] === value[end - 1]) {
      to--
      end--
    }
    editor.dispatch({
      changes: { from, to, insert: value.slice(from, end) },
    })
  },
)
watch(
  () => props.highlights,
  () => updateHighlights?.(),
)
onBeforeUnmount(() => {
  disposed = true
  editor?.destroy()
})
function goToLine(lineNumber: number, column: number) {
  if (editor) {
    const line = editor.state.doc.line(
      Math.min(lineNumber, editor.state.doc.lines),
    )
    editor.dispatch({
      selection: { anchor: Math.min(line.from + column - 1, line.to) },
      scrollIntoView: true,
    })
    editor.focus()
  } else if (plain.value) {
    const lines = plain.value.value.split('\n')
    const index = Math.min(lineNumber, lines.length) - 1
    const offset = lines.slice(0, index).join('\n').length + (index ? 1 : 0)
    const position = offset + Math.min(column - 1, lines[index]?.length ?? 0)
    plain.value.focus()
    plain.value.setSelectionRange(position, position)
  }
}
defineExpose({ goToLine })
</script>

<template>
  <div
    class="tool-editor flex min-w-0 flex-col overflow-hidden rounded-lg border border-default"
  >
    <textarea
      v-if="fallback"
      :id="id"
      ref="plain"
      :value="modelValue"
      :aria-label="label"
      :readonly="readonly"
      spellcheck="false"
      class="h-full w-full resize-none bg-transparent p-3 font-mono text-sm"
      @input="
        emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)
      "
    />
    <div ref="host" :class="fallback ? 'hidden' : 'min-h-0 flex-1'" />
    <span v-if="!readonly" :id="keyboardHint" class="sr-only"
      >Press Escape, then Tab, to leave the editor.</span
    >
    <div v-if="!fallback" class="tool-editor-status">
      <span class="mr-auto truncate"
        >{{ languageLabel
        }}<template v-if="readonly"> · Read only</template></span
      >
      <span
        v-if="!readonly"
        class="hidden whitespace-nowrap sm:inline"
        title="Press Escape, then Tab to leave the editor"
        >Ln {{ position.line }}, Col {{ position.column }}</span
      >
      <button
        type="button"
        class="tool-editor-action"
        :aria-pressed="wrapping"
        aria-label="Wrap lines"
        @click="toggleWrap?.()"
      >
        <UIcon name="i-lucide-wrap-text" class="size-3.5" />
        <span class="sr-only sm:not-sr-only">Wrap</span>
      </button>
      <button
        type="button"
        class="tool-editor-action"
        aria-label="Find in editor"
        @click="findInEditor?.()"
      >
        <UIcon name="i-lucide-search" class="size-3.5" />
        <span class="sr-only sm:not-sr-only">Find</span>
      </button>
    </div>
  </div>
</template>
