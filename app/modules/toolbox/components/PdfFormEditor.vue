<script setup lang="ts">
import {
  PDFButton,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
} from 'pdf-lib'
import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask,
} from 'pdfjs-dist'
import {
  readProperties,
  writeProperties,
  type FieldProperties,
} from '../pdf/properties'
import { replacePageArtwork } from '../pdf/page-text'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  addField,
  fieldLabel,
  fieldTypes,
  openForm,
  moveTabOrder,
  pageWidgets,
  removeFormField,
  type FieldType,
} from '../pdf/form'

GlobalWorkerOptions.workerSrc = workerUrl

type Widget = ReturnType<typeof pageWidgets>[number]
type Box = { x: number; y: number; width: number; height: number }
type Viewport = ReturnType<PDFPageProxy['getViewport']>
type Overlay = Widget & { box: Box }
const fieldIcons: Record<FieldType, string> = {
  text: 'i-lucide-type',
  checkbox: 'i-lucide-square-check',
  radio: 'i-lucide-circle-dot',
  dropdown: 'i-lucide-chevrons-up-down',
  list: 'i-lucide-list',
  button: 'i-lucide-square-mouse-pointer',
}
const zoom = ref(100)
const draggingFile = ref(false)
const textRegion = ref<Box>()
const replacement = ref('')
const replacementBackground = ref('#ffffff')
const replacementColor = ref('#111827')

function dropFile(event: DragEvent) {
  draggingFile.value = false
  const file = event.dataTransfer?.files[0]
  if (file) void open(file)
}

const source = useTemplateRef<HTMLInputElement>('source')
const sheet = useTemplateRef<HTMLDivElement>('sheet')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const pdf = shallowRef<PDFDocument>()
const viewport = shallowRef<Viewport>()
const overlays = shallowRef<Overlay[]>([])
const selected = shallowRef<Widget>()
const page = ref(0)
const filename = ref('')
const busy = ref(false)
const rendering = ref(false)
const error = ref('')
const status = ref('')
const tool = ref<FieldType | 'select' | 'radio-option' | 'replace-text'>(
  'select',
)
type HistoryEntry = {
  bytes: Uint8Array
  revision: number
  label: string
  artwork: boolean
}
const undoStack = shallowRef<HistoryEntry[]>([])
const redoStack = shallowRef<HistoryEntry[]>([])
const revision = ref(0)
const savedRevision = ref(0)
const review = ref<string[]>([])
const changes = computed(() => revision.value !== savedRevision.value)
let nextRevision = 0
const searchFields = ref('')
const marked = ref(new Set<string>())
const bulkRequired = ref('')
const bulkReadonly = ref('')
const bulkFontSize = ref('')
const directory = shallowRef<
  {
    key: string
    name: string
    type: string
    pages: number[]
    editable: boolean
  }[]
>([])
const fieldResults = computed(() => {
  const query = searchFields.value.trim().toLowerCase()
  return directory.value.filter(({ name, type }) =>
    (name + ' ' + type).toLowerCase().includes(query),
  )
})

function updateDirectory() {
  const doc = pdf.value
  if (!doc) return
  const entries = new Map<string, (typeof directory.value)[number]>()
  for (const field of doc.getForm().getFields()) {
    const key = field.ref.toString()
    entries.set(key, {
      key,
      name: field.getName(),
      type: fieldLabel(field),
      pages: [],
      editable: !(field instanceof PDFSignature),
    })
  }
  for (let index = 0; index < doc.getPageCount(); index++) {
    for (const { field } of pageWidgets(doc, index)) {
      const pages = entries.get(field.ref.toString())?.pages
      if (pages && pages.at(-1) !== index) pages.push(index)
    }
  }
  directory.value = [...entries.values()]
  marked.value = new Set([...marked.value].filter((key) => entries.has(key)))
}

async function revealField(entry: (typeof directory.value)[number]) {
  if (busy.value || !entry.pages.length) return
  if (page.value !== entry.pages[0]) await changePage(entry.pages[0]!)
  const item = overlays.value.find(
    ({ field }) => field.ref.toString() === entry.key,
  )
  if (item) selectFromList(item)
}

async function edit(
  run: () => string | undefined | Promise<string | undefined>,
  artwork = false,
) {
  const doc = pdf.value
  if (!doc || busy.value) return
  busy.value = true
  error.value = ''
  let bytes: Uint8Array | undefined
  let started = false
  const previous = selected.value
  const fieldRef = previous?.field.ref.toString()
  const widgetIndex = previous?.field.acroField
    .getWidgets()
    .findIndex((widget) => widget.dict === previous.widget.dict)
  const previousDraft = draft.value && { ...draft.value }
  try {
    bytes = await doc.save()
    if (disposed) return
    started = true
    const label = await run()
    if (!label || disposed) return
    if (artwork) await reloadArtwork(doc)
    undoStack.value = [
      ...undoStack.value.slice(-19),
      { bytes, label, revision: revision.value, artwork },
    ]
    redoStack.value = []
    revision.value = ++nextRevision
    review.value = [...review.value, label]
    status.value = label
    refresh()
    updateDirectory()
  } catch (cause) {
    if (started && bytes && !disposed) {
      pdf.value = await openForm(bytes)
      select()
      refresh()
      if (fieldRef && widgetIndex !== undefined) {
        const field = pdf.value
          .getForm()
          .getFields()
          .find((candidate) => candidate.ref.toString() === fieldRef)
        const widget = field?.acroField.getWidgets()[widgetIndex]
        if (field && widget) {
          select({ field, widget })
          draft.value = previousDraft
        }
      }
      updateDirectory()
    }
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

async function history(direction: 'undo' | 'redo') {
  const doc = pdf.value
  const [from, to] =
    direction === 'undo' ? [undoStack, redoStack] : [redoStack, undoStack]
  const entry = from.value.at(-1)
  if (!doc || !entry || busy.value || rendering.value) return
  busy.value = true
  error.value = ''
  try {
    const bytes = await doc.save()
    const restored = await openForm(entry.bytes)
    if (disposed) return
    if (entry.artwork) await reloadArtwork(restored)
    pdf.value = restored
    from.value = from.value.slice(0, -1)
    to.value = [
      ...to.value,
      {
        bytes,
        label: entry.label,
        revision: revision.value,
        artwork: entry.artwork,
      },
    ]
    revision.value = entry.revision
    review.value =
      direction === 'undo'
        ? review.value.slice(0, -1)
        : [...review.value, entry.label]
    select()
    tool.value = 'select'
    textRegion.value = undefined
    refresh()
    updateDirectory()
    status.value = direction === 'undo' ? 'Edit undone.' : 'Edit restored.'
  } catch (cause) {
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

function applyBulk() {
  const doc = pdf.value
  if (!doc || !marked.value.size) return
  const fontSize =
    bulkFontSize.value === '' ? undefined : Number(bulkFontSize.value)
  if (fontSize !== undefined && (!Number.isFinite(fontSize) || fontSize < 0)) {
    error.value = 'Enter a font size of zero or greater.'
    return
  }
  void edit(() => {
    const changed: string[] = []
    for (const field of doc.getForm().getFields()) {
      if (
        !marked.value.has(field.ref.toString()) ||
        field instanceof PDFSignature
      )
        continue
      const widgets = field.acroField.getWidgets()
      let applied = false
      for (const widget of widgets) {
        const before = readProperties(field, widget)
        const after = { ...before }
        if (bulkRequired.value) after.required = bulkRequired.value === 'yes'
        if (bulkReadonly.value) after.readOnly = bulkReadonly.value === 'yes'
        if (
          fontSize !== undefined &&
          (field instanceof PDFTextField ||
            field instanceof PDFDropdown ||
            field instanceof PDFOptionList ||
            field instanceof PDFButton)
        )
          after.fontSize = fontSize
        if (
          before.required !== after.required ||
          before.readOnly !== after.readOnly ||
          before.fontSize !== after.fontSize
        ) {
          writeProperties(doc, field, widget, after, before)
          applied = true
        }
      }
      if (applied) changed.push(field.getName())
    }
    if (!changed.length) {
      status.value = 'No matching properties changed.'
      return
    }
    select()
    return 'Bulk edit: ' + changed.join(', ')
  })
}
const preview = ref('')
const draft = ref<FieldProperties>()
const propertiesTab = ref<'General' | 'Appearance' | 'Position' | 'Options'>(
  'General',
)
const gesture = shallowRef<{
  start: { x: number; y: number }
  original?: Box
  box: Box
  resize: boolean
}>()
let viewer: PDFDocumentProxy | undefined
let renderTask: RenderTask | undefined
let disposed = false
let renderVersion = 0

async function reloadArtwork(doc: PDFDocument) {
  const bytes = await doc.save()
  const task = getDocument({ data: bytes })
  try {
    const nextViewer = await task.promise
    if (disposed) {
      await nextViewer.destroy()
      return
    }
    void viewer?.destroy()
    viewer = nextViewer
    await render()
  } catch (cause) {
    await task.destroy()
    throw cause
  }
}

function toggleTextReplacement() {
  tool.value = tool.value === 'replace-text' ? 'select' : 'replace-text'
  textRegion.value = undefined
  replacement.value = ''
  select()
}

function applyTextReplacement() {
  const doc = pdf.value
  const source = viewer
  const view = viewport.value
  const region = textRegion.value
  const text = replacement.value.trim()
  if (!doc || !source || !view || !region || !text) return
  const index = page.value
  const bounds = pdfBounds({
    x: 0,
    y: 0,
    width: view.width,
    height: view.height,
  })
  const background = replacementBackground.value
  const ink = replacementColor.value
  void edit(async () => {
    const pdfPage = await source.getPage(index + 1)
    const factor = Math.min(3, 4200 / Math.max(view.width, view.height))
    const rasterView = pdfPage.getViewport({
      scale: view.scale * factor,
      rotation: view.rotation,
    })
    const surface = document.createElement('canvas')
    surface.width = Math.ceil(rasterView.width)
    surface.height = Math.ceil(rasterView.height)
    const context = surface.getContext('2d')
    if (!context)
      throw new Error('Could not create the replacement page image.')
    await pdfPage.render({
      canvas: surface,
      viewport: rasterView,
      annotationMode: AnnotationMode.DISABLE,
    }).promise
    context.scale(factor, factor)
    context.fillStyle = background
    context.fillRect(region.x, region.y, region.width, region.height)
    context.save()
    context.beginPath()
    context.rect(region.x, region.y, region.width, region.height)
    context.clip()
    context.fillStyle = ink
    const lines = text.split('\n')
    const lineHeight = region.height / lines.length
    context.font = `${Math.max(1, Math.min(lineHeight * 0.76, 72))}px sans-serif`
    context.textBaseline = 'middle'
    lines.forEach((line, index) => {
      context.fillText(
        line,
        region.x + 1,
        region.y + (index + 0.5) * lineHeight,
        region.width - 2,
      )
    })
    context.restore()
    const png = await new Promise<Blob>((resolve, reject) =>
      surface.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(new Error('Could not encode the replacement page.')),
        'image/png',
      ),
    )
    await replacePageArtwork(
      doc,
      index,
      new Uint8Array(await png.arrayBuffer()),
      bounds,
    )
    textRegion.value = undefined
    replacement.value = ''
    tool.value = 'select'
    return `Page ${index + 1} text region replaced`
  }, true)
}

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause)
}

function select(item?: Widget) {
  if (selected.value?.widget.dict === item?.widget.dict && draft.value && item)
    return
  selected.value = item
  draft.value = item ? readProperties(item.field, item.widget) : undefined
}

function refresh() {
  const view = viewport.value
  if (!pdf.value || !view) return
  overlays.value = pageWidgets(pdf.value, page.value).map((item) => {
    const { x, y, width, height } = item.widget.getRectangle()
    const [left, top, right, bottom] = view.convertToViewportRectangle([
      x,
      y,
      x + width,
      y + height,
    ]) as [number, number, number, number]
    return {
      ...item,
      box: {
        x: Math.min(left, right),
        y: Math.min(top, bottom),
        width: Math.abs(right - left),
        height: Math.abs(bottom - top),
      },
    }
  })
}

async function render() {
  if (!viewer) return
  const version = ++renderVersion
  renderTask?.cancel()
  rendering.value = true
  overlays.value = []
  try {
    const pdfPage = await viewer.getPage(page.value + 1)
    if (disposed || version !== renderVersion) return
    const naturalView = pdfPage.getViewport({ scale: 1 })
    const view = pdfPage.getViewport({ scale: 800 / naturalView.width })
    viewport.value = view
    await nextTick()
    if (disposed || version !== renderVersion || !canvas.value) return
    const target = canvas.value
    const density = Math.min(
      window.devicePixelRatio || 1,
      2,
      4096 / Math.max(view.width, view.height),
    )
    target.width = Math.max(1, Math.ceil(view.width * density))
    target.height = Math.max(1, Math.ceil(view.height * density))
    renderTask = pdfPage.render({
      canvas: target,
      viewport: view,
      transform: [density, 0, 0, density, 0, 0],
      annotationMode: AnnotationMode.ENABLE_FORMS,
    })
    await renderTask.promise
    if (version === renderVersion) refresh()
  } catch (cause) {
    if (version === renderVersion && !disposed) error.value = message(cause)
  } finally {
    if (version === renderVersion) rendering.value = false
  }
}

async function open(file?: File) {
  if (
    busy.value ||
    (changes.value &&
      !window.confirm(
        'Replace the current document and discard its unsaved changes?',
      ))
  )
    return
  busy.value = true
  error.value = ''
  status.value = ''
  const loading = {
    task: undefined as ReturnType<typeof getDocument> | undefined,
  }
  try {
    let bytes: Uint8Array
    if (file) {
      const input = new Uint8Array(await file.arrayBuffer())
      if (file.type === 'image/png' || file.type === 'image/jpeg') {
        const imageDoc = await PDFDocument.create()
        const image =
          file.type === 'image/png'
            ? await imageDoc.embedPng(input)
            : await imageDoc.embedJpg(input)
        const size = image.scaleToFit(612, 792)
        imageDoc
          .addPage([size.width, size.height])
          .drawImage(image, { x: 0, y: 0, ...size })
        bytes = await imageDoc.save()
      } else {
        bytes = input
      }
    } else {
      const blank = await PDFDocument.create()
      blank.addPage([612, 792])
      bytes = await blank.save()
    }
    const doc = await openForm(bytes)
    if (!doc.getPageCount()) throw new Error('This PDF has no pages.')
    loading.task = getDocument({ data: bytes.slice() })
    const nextViewer = await loading.task.promise
    if (disposed) {
      await nextViewer.destroy()
      return
    }
    renderTask?.cancel()
    void viewer?.destroy()
    viewer = nextViewer
    closePreview()
    pdf.value = doc
    page.value = 0
    zoom.value = 100
    textRegion.value = undefined
    filename.value = file?.name ?? 'Untitled.pdf'
    savedRevision.value = revision.value = 0
    undoStack.value = redoStack.value = []
    review.value = []
    marked.value = new Set()
    searchFields.value = ''
    updateDirectory()
    tool.value = 'select'
    select()
    await render()
  } catch (cause) {
    void loading.task?.destroy()
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

async function changePage(index: number) {
  textRegion.value = undefined
  page.value = index
  select()
  tool.value = 'select'
  error.value = ''
  await render()
}

function chooseFile(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  target.value = ''
  if (file) void open(file)
}

function boxStyle(box: Box) {
  const view = viewport.value
  if (!view) return
  return {
    left: (box.x / view.width) * 100 + '%',
    top: (box.y / view.height) * 100 + '%',
    width: (box.width / view.width) * 100 + '%',
    height: (box.height / view.height) * 100 + '%',
  }
}

function point(event: PointerEvent) {
  const bounds = sheet.value!.getBoundingClientRect()
  const view = viewport.value!
  return {
    x: Math.max(
      0,
      Math.min(
        view.width,
        ((event.clientX - bounds.left) / bounds.width) * view.width,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        view.height,
        ((event.clientY - bounds.top) / bounds.height) * view.height,
      ),
    ),
  }
}

function selectFromList(item: Widget) {
  if (busy.value) return
  tool.value = 'select'
  select(item)
}

function begin(event: PointerEvent, item?: Overlay, resize = false) {
  if (
    event.button !== 0 ||
    busy.value ||
    rendering.value ||
    !viewport.value ||
    gesture.value
  )
    return
  if (item) {
    tool.value = 'select'
    select(item)
    if (item.field instanceof PDFSignature) return
    const target = event.target as HTMLElement
    target.focus()
  } else if (tool.value === 'select') {
    select()
    return
  }
  const start = point(event)
  sheet.value!.setPointerCapture(event.pointerId)
  gesture.value = {
    start,
    original: item?.box,
    box: item?.box ?? { ...start, width: 0, height: 0 },
    resize,
  }
}

function move(event: PointerEvent) {
  const current = gesture.value
  const view = viewport.value
  if (!current || !view || !sheet.value?.hasPointerCapture(event.pointerId))
    return
  const end = point(event)
  const { original, start, resize } = current
  const dx = end.x - start.x
  const dy = end.y - start.y
  let box: Box
  if (!original) {
    box = {
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      width: Math.abs(dx),
      height: Math.abs(dy),
    }
  } else if (resize) {
    box = {
      ...original,
      width: Math.min(
        view.width - original.x,
        Math.max(8, original.width + dx),
      ),
      height: Math.min(
        view.height - original.y,
        Math.max(8, original.height + dy),
      ),
    }
  } else {
    box = {
      ...original,
      x: Math.max(0, Math.min(view.width - original.width, original.x + dx)),
      y: Math.max(0, Math.min(view.height - original.height, original.y + dy)),
    }
  }
  gesture.value = { ...current, box }
}

function pdfBounds(box: Box): Box {
  const view = viewport.value!
  const [x1, y1] = view.convertToPdfPoint(box.x, box.y) as [number, number]
  const [x2, y2] = view.convertToPdfPoint(
    box.x + box.width,
    box.y + box.height,
  ) as [number, number]
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

function finish(event: PointerEvent) {
  if (!sheet.value?.hasPointerCapture(event.pointerId)) return
  move(event)
  const current = gesture.value
  gesture.value = undefined
  if (!current || !pdf.value || !viewport.value) return
  if (tool.value === 'replace-text') {
    if (current.box.width >= 8 && current.box.height >= 8)
      textRegion.value = current.box
    return
  }
  const { original, box } = current
  if (
    original &&
    box.x === original.x &&
    box.y === original.y &&
    box.width === original.width &&
    box.height === original.height
  )
    return
  void edit(() => {
    const doc = pdf.value!
    const view = viewport.value!
    if (current.original && selected.value) {
      const bounds = pdfBounds(current.box)
      selected.value.widget.setRectangle(bounds)
      if (draft.value) Object.assign(draft.value, bounds)
      return `Position updated: ${selected.value.field.getName()}`
    } else if (tool.value !== 'select' && tool.value !== 'replace-text') {
      const radio =
        tool.value === 'radio-option' &&
        selected.value?.field instanceof PDFRadioGroup
          ? selected.value.field
          : undefined
      const type = tool.value === 'radio-option' ? 'radio' : tool.value
      const small = type === 'checkbox' || type === 'radio'
      const box =
        current.box.width < 8 || current.box.height < 8
          ? {
              x: Math.max(
                0,
                Math.min(view.width - (small ? 22 : 150), current.start.x),
              ),
              y: Math.max(0, Math.min(view.height - 22, current.start.y)),
              width: Math.min(view.width, small ? 22 : 150),
              height: Math.min(view.height, 22),
            }
          : current.box
      const field = addField(
        doc,
        page.value,
        type,
        pdfBounds(box),
        undefined,
        radio,
      )
      const widget = field.acroField.getWidgets().at(-1)!
      select({ field, widget })
      tool.value = 'select'
      return `Field placed: ${field.getName()}`
    }
  })
}

function applyProperties() {
  const item = selected.value
  const doc = pdf.value
  const values = draft.value && { ...draft.value }
  if (!item || !doc || !values || item.field instanceof PDFSignature) return
  const before = readProperties(item.field, item.widget)
  const keys = (Object.keys(before) as (keyof FieldProperties)[]).filter(
    (key) => before[key] !== values[key],
  )
  if (!keys.length) return
  void edit(() => {
    const name = item.field.getName()
    writeProperties(doc, item.field, item.widget, values, before)
    draft.value = readProperties(item.field, item.widget)
    const after = item.field.getName()
    return `${name === after ? name : name + ' → ' + after}: ${keys.join(', ')} updated`
  })
}

function removeField() {
  const field = selected.value?.field
  if (!field || !pdf.value || field instanceof PDFSignature) return
  if (
    field.acroField.getWidgets().length > 1 &&
    !window.confirm(
      'Remove this field from every page, including all of its options?',
    )
  )
    return
  const doc = pdf.value
  void edit(() => {
    const name = field.getName()
    removeFormField(doc, field)
    select()
    tool.value = 'select'
    return `Field removed: ${name}`
  })
}

function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  )
}

async function detect() {
  if (!viewer || !pdf.value || !viewport.value || busy.value) return
  const doc = pdf.value
  const view = viewport.value
  const boxes = overlays.value.map((item) => item.box)
  busy.value = true
  status.value = ''
  error.value = ''
  try {
    const pdfPage = await viewer.getPage(page.value + 1)
    const { items } = await pdfPage.getTextContent()
    if (disposed) return
    const text = items
      .filter((item) => 'str' in item)
      .filter((item) => item.str.trim())
      .map((item) => {
        const [x, y] = view.convertToViewportPoint(
          item.transform[4]!,
          item.transform[5]!,
        ) as [number, number]
        return {
          x,
          y,
          text: item.str.trim(),
          width: item.width * view.scale,
          height: item.height * view.scale,
          transform: item.transform,
        }
      })
    busy.value = false
    await edit(() => {
      const names: string[] = []
      for (const item of text) {
        if (
          Math.abs(
            view.transform[1]! * item.transform[0]! +
              view.transform[3]! * item.transform[1]!,
          ) > 0.01
        )
          continue
        const line = /^(.*?)_{3,}$/.exec(item.text)
        const label = line?.[1]?.trim() || item.text.replace(/:$/, '')
        if (!line && (!item.text.endsWith(':') || label.length > 48)) continue
        const start = line
          ? item.x + item.width * (line[1]!.length / item.text.length)
          : item.x + item.width + 6
        const next = text.filter(
          (other) => Math.abs(other.y - item.y) < 4 && other.x > start,
        )
        const end = line
          ? item.x + item.width
          : Math.min(
              start + 180,
              view.width - 16,
              ...next.map((other) => other.x - 5),
            )
        const box = {
          x: start,
          y: Math.max(0, item.y - Math.max(13, item.height)),
          width: end - start,
          height: Math.min(Math.max(17, item.height + 4), view.height - item.y),
        }
        if (
          box.width < 26 ||
          box.height < 8 ||
          boxes.some((other) => overlaps(box, other))
        )
          continue
        const field = addField(
          doc,
          page.value,
          'text',
          pdfBounds(box),
          (line && !line[1]?.trim() ? 'Text field' : label)
            .replace(/[.:]/g, '')
            .slice(0, 60) || 'Text field',
        )
        boxes.push(box)
        names.push(field.getName())
      }
      if (names.length) return 'Suggested fields added: ' + names.join(', ')
      status.value =
        'No blank text fields found on this page. You can place fields manually.'
    })
  } catch (cause) {
    error.value = message(cause)
  } finally {
    refresh()
    busy.value = false
  }
}

function closePreview() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
}

async function exportPdf(mode: 'download' | 'preview') {
  if (!pdf.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const bytes = await pdf.value.save()
    if (disposed) return
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    )
    if (mode === 'preview') {
      closePreview()
      preview.value = url
    } else {
      const link = document.createElement('a')
      link.href = url
      link.download = filename.value.replace(/\.[^.]+$/, '') + '-fillable.pdf'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      savedRevision.value = revision.value
      status.value = 'Fillable PDF downloaded.'
    }
  } catch (cause) {
    error.value = message(cause)
  } finally {
    busy.value = false
  }
}

const choiceField = computed(
  () =>
    selected.value?.field instanceof PDFDropdown ||
    selected.value?.field instanceof PDFOptionList,
)
const selectedIndex = computed(() =>
  overlays.value.findIndex(
    (item) => item.widget.dict === selected.value?.widget.dict,
  ),
)

function changeTabOrder(offset: number) {
  const active = selected.value
  const neighbor = overlays.value[selectedIndex.value + offset]
  if (!pdf.value || !active || !neighbor || selectedIndex.value < 0) return
  const doc = pdf.value
  void edit(() => {
    moveTabOrder(doc, page.value, active.widget.dict, neighbor.widget.dict)
    return `Tab order updated: ${active.field.getName()} and ${neighbor.field.getName()}`
  })
}

useEventListener('beforeunload', (event) => {
  if (changes.value) event.preventDefault()
})

const fieldCount = computed(
  () => new Set(overlays.value.map((item) => item.field.ref)).size,
)
onBeforeUnmount(() => {
  disposed = true
  renderTask?.cancel()
  void viewer?.destroy()
  closePreview()
})
</script>

<template>
  <section class="pdf-workspace space-y-4" aria-label="PDF form workspace">
    <div
      class="workspace-panel file-bar flex flex-wrap items-center gap-2 rounded-2xl border p-3 sm:p-4"
    >
      <input
        ref="source"
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
        hidden
        @change="chooseFile"
      />
      <UButton
        icon="i-lucide-folder-open"
        :color="pdf ? 'neutral' : 'primary'"
        :variant="pdf ? 'outline' : 'solid'"
        :disabled="busy"
        @click="source?.click()"
        >Open file</UButton
      >
      <UButton
        icon="i-lucide-file-plus"
        color="neutral"
        variant="ghost"
        :disabled="busy"
        @click="open()"
        >Blank PDF</UButton
      >
      <template v-if="pdf">
        <UButton
          icon="i-lucide-undo-2"
          color="neutral"
          variant="ghost"
          aria-label="Undo"
          title="Undo"
          :disabled="busy || rendering || !undoStack.length"
          @click="history('undo')"
        />
        <UButton
          icon="i-lucide-redo-2"
          color="neutral"
          variant="ghost"
          aria-label="Redo"
          title="Redo"
          :disabled="busy || rendering || !redoStack.length"
          @click="history('redo')"
        />
        <div
          class="order-last flex min-w-0 basis-full items-center gap-2 px-1 text-sm sm:order-none sm:flex-1 sm:basis-auto"
          :title="filename"
        >
          <UIcon
            name="i-lucide-file-text"
            class="size-4 shrink-0 text-primary"
          />
          <span class="truncate font-medium">{{ filename }}</span>
          <span
            v-if="changes"
            class="shrink-0 rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning"
            >Unsaved</span
          >
        </div>
        <UButton
          icon="i-lucide-eye"
          color="neutral"
          variant="outline"
          :disabled="busy"
          @click="preview ? closePreview() : exportPdf('preview')"
          >{{ preview ? 'Back to editor' : 'Preview form' }}</UButton
        >
        <UButton
          icon="i-lucide-download"
          :disabled="busy"
          @click="exportPdf('download')"
          >Download PDF</UButton
        >
      </template>
    </div>
    <p
      v-if="error"
      role="alert"
      class="rounded-lg bg-error/10 p-3 text-sm text-error"
    >
      {{ error }}
    </p>
    <p v-if="status" role="status" class="text-sm text-muted">{{ status }}</p>
    <button
      v-if="!pdf"
      type="button"
      class="drop-zone group grid min-h-[24rem] w-full place-content-center justify-items-center rounded-2xl border border-dashed px-6 py-12 text-center"
      :class="{ 'is-dragging': draggingFile }"
      :disabled="busy"
      @click="source?.click()"
      @dragover.prevent="draggingFile = true"
      @dragleave="draggingFile = false"
      @drop.prevent="dropFile"
    >
      <span
        class="drop-icon pointer-events-none mb-6 grid size-20 place-items-center rounded-[1.5rem]"
      >
        <UIcon
          :name="busy ? 'i-lucide-loader-circle' : 'i-lucide-file-up'"
          class="size-9"
          :class="{ 'animate-spin': busy }"
        />
      </span>
      <span
        class="pointer-events-none text-xl font-semibold tracking-tight sm:text-2xl"
        >{{ busy ? 'Opening document…' : 'Drop a document here' }}</span
      >
      <span v-if="!busy" class="pointer-events-none mt-2 text-sm text-muted"
        >or click to browse for a PDF, PNG, or JPEG</span
      >
      <span
        class="pointer-events-none mt-6 inline-flex items-center gap-1.5 text-xs text-muted"
      >
        <UIcon name="i-lucide-lock-keyhole" class="size-3.5" /> Files stay in
        your browser
      </span>
    </button>
    <details v-if="pdf" class="workspace-panel rounded-2xl border px-4 py-3">
      <summary class="cursor-pointer text-sm font-semibold">
        Review changes ({{ review.length }})
      </summary>
      <ol
        v-if="review.length"
        class="mt-3 max-h-52 list-decimal space-y-1 overflow-auto pl-5 text-sm wrap-anywhere"
      >
        <li v-for="(entry, index) in review" :key="index">{{ entry }}</li>
      </ol>
      <p v-else class="mt-2 text-sm text-muted">No edits to review.</p>
    </details>
    <iframe
      v-if="preview"
      :src="preview"
      title="Interactive PDF form preview"
      class="h-[72vh] w-full rounded-xl border border-default"
    />
    <div
      v-if="pdf"
      v-show="!preview"
      class="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_19rem]"
    >
      <div
        class="min-w-0 overflow-hidden rounded-2xl border border-default bg-elevated"
      >
        <div
          class="flex flex-wrap items-center gap-1.5 border-b border-default bg-default p-3"
          aria-label="Place form fields"
        >
          <UButton
            size="xs"
            icon="i-lucide-mouse-pointer-2"
            :variant="tool === 'select' ? 'soft' : 'ghost'"
            :aria-pressed="tool === 'select'"
            @click="tool = 'select'"
            >Select</UButton
          >
          <UButton
            v-for="(label, type) in fieldTypes"
            :key="type"
            :icon="fieldIcons[type]"
            size="sm"
            :variant="tool === type ? 'soft' : 'ghost'"
            :aria-pressed="tool === type"
            @click="tool = tool === type ? 'select' : type"
            >{{ label }}</UButton
          >
          <UButton
            size="sm"
            icon="i-lucide-pencil-line"
            :variant="tool === 'replace-text' ? 'soft' : 'outline'"
            :aria-pressed="tool === 'replace-text'"
            :disabled="busy || rendering"
            @click="toggleTextReplacement"
            >Replace page text</UButton
          >
          <UButton
            size="xs"
            icon="i-lucide-scan-text"
            color="neutral"
            variant="outline"
            :disabled="busy || rendering || !viewport"
            @click="detect"
            >Suggest fields</UButton
          >
        </div>
        <div
          class="flex flex-wrap items-center justify-between gap-2 border-b border-default bg-muted/50 px-3 py-2"
        >
          <div class="flex shrink-0 items-center gap-1">
            <UButton
              size="xs"
              icon="i-lucide-chevron-left"
              color="neutral"
              variant="ghost"
              aria-label="Previous page"
              :disabled="busy || rendering || page === 0"
              @click="changePage(page - 1)"
            />
            <span class="text-xs tabular-nums text-muted"
              >{{ page + 1 }} / {{ pdf.getPageCount() }}</span
            >
            <UButton
              size="xs"
              icon="i-lucide-chevron-right"
              color="neutral"
              variant="ghost"
              aria-label="Next page"
              :disabled="busy || rendering || page + 1 >= pdf.getPageCount()"
              @click="changePage(page + 1)"
            />
          </div>
          <div
            class="inline-flex items-center gap-1 rounded-lg border border-default bg-default px-1"
            aria-label="Page zoom"
            role="group"
          >
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-minus"
              aria-label="Zoom out"
              :disabled="zoom <= 50"
              @click="zoom -= 25"
            />
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              class="min-w-12 justify-center tabular-nums"
              aria-label="Reset zoom"
              @click="zoom = 100"
              >{{ zoom }}%</UButton
            >
            <UButton
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-plus"
              aria-label="Zoom in"
              :disabled="zoom >= 200"
              @click="zoom += 25"
            />
          </div>
          <span
            class="basis-full text-xs text-muted lg:basis-auto"
            role="status"
            >{{
              rendering
                ? 'Rendering page…'
                : tool === 'select'
                  ? 'Select a field to move or resize it.'
                  : tool === 'replace-text'
                    ? 'Drag a box over the text you want to replace.'
                    : 'Click to place a field, or drag to set its size.'
            }}</span
          >
        </div>
        <form
          v-if="tool === 'replace-text' && textRegion"
          class="space-y-2 border-b border-default bg-default p-3"
          @submit.prevent="applyTextReplacement"
        >
          <p class="text-xs text-muted">
            The edited page becomes an image. Form fields stay interactive.
          </p>
          <label class="block text-xs font-medium">
            Replacement text
            <textarea
              v-model="replacement"
              rows="2"
              class="mt-1 block w-full rounded-md border border-default bg-default p-2 text-sm"
            />
          </label>
          <div class="flex flex-wrap items-center gap-3 text-xs">
            <label class="inline-flex items-center gap-1"
              >Background <input v-model="replacementBackground" type="color"
            /></label>
            <label class="inline-flex items-center gap-1"
              >Text color <input v-model="replacementColor" type="color"
            /></label>
            <UButton
              type="submit"
              size="sm"
              :disabled="busy || !replacement.trim()"
              >Apply text replacement</UButton
            >
            <UButton
              type="button"
              size="sm"
              color="neutral"
              variant="ghost"
              :disabled="busy"
              @click="toggleTextReplacement"
              >Cancel</UButton
            >
          </div>
        </form>
        <div class="page-stage max-h-[74vh] overflow-auto p-4 sm:p-6">
          <div
            v-if="viewport"
            ref="sheet"
            class="relative mx-auto select-none bg-white shadow-md"
            :class="tool !== 'select' ? 'cursor-crosshair touch-none' : ''"
            :style="{
              aspectRatio: viewport.width + ' / ' + viewport.height,
              width: zoom + '%',
              maxWidth: (viewport.width * zoom) / 100 + 'px',
            }"
            @pointerdown="begin($event)"
            @pointermove="move"
            @pointerup="finish"
            @pointercancel="gesture = undefined"
            @lostpointercapture="gesture = undefined"
          >
            <canvas
              ref="canvas"
              aria-label="PDF page"
              class="block size-full"
            />
            <div
              v-for="(item, index) in tool === 'replace-text' ? [] : overlays"
              :key="index"
              class="pointer-events-none absolute"
              :style="
                boxStyle(
                  gesture?.original === item.box ? gesture.box : item.box,
                )
              "
            >
              <button
                type="button"
                :aria-pressed="selected?.widget.dict === item.widget.dict"
                class="pointer-events-auto absolute inset-0 touch-none overflow-hidden border border-blue-600 bg-blue-200/55 px-0.5 text-left text-[10px] leading-tight text-blue-950 hover:bg-blue-200/85 aria-pressed:border-blue-800 aria-pressed:bg-blue-300/75"
                :title="item.field.getName()"
                @pointerdown.stop="begin($event, item)"
                @click.stop="selectFromList(item)"
              >
                {{ item.field.getName() }}
              </button>
              <span
                v-if="selected?.widget.dict === item.widget.dict"
                class="pointer-events-auto absolute right-0 bottom-0 size-3 cursor-nwse-resize touch-none border border-white bg-blue-700"
                @pointerdown.stop="begin($event, item, true)"
              />
            </div>
            <div
              v-if="tool === 'replace-text' && textRegion"
              class="pointer-events-none absolute border-2 border-blue-600 bg-blue-100/50"
              :style="boxStyle(textRegion)"
            />
            <div
              v-if="gesture && !gesture.original"
              class="pointer-events-none absolute border-2 border-dashed border-blue-600 bg-blue-100/50"
              :style="boxStyle(gesture.box)"
            />
          </div>
        </div>
      </div>
      <aside
        class="workspace-panel min-w-0 space-y-4 self-start rounded-2xl border p-4"
      >
        <details class="rounded-xl border border-default px-3 py-2.5">
          <summary class="cursor-pointer text-sm font-semibold">
            Find and bulk edit fields
          </summary>
          <div class="property-grid mt-3">
            <label
              >Find fields across all pages<input
                v-model="searchFields"
                type="search"
                placeholder="Search field names or types"
            /></label>
            <p role="status" class="text-muted">
              {{ fieldResults.length }} results · {{ marked.size }} selected
            </p>
            <ul class="max-h-48 space-y-1 overflow-auto">
              <li
                v-for="entry in fieldResults"
                :key="entry.key"
                class="flex items-start gap-2 rounded-md bg-elevated p-2"
              >
                <input
                  v-model="marked"
                  :value="entry.key"
                  type="checkbox"
                  :disabled="!entry.editable || busy"
                  :aria-label="'Select ' + entry.name"
                />
                <button
                  type="button"
                  :disabled="busy || rendering || !entry.pages.length"
                  class="min-w-0 text-left hover:underline"
                  @click="revealField(entry)"
                >
                  <span class="block truncate" :title="entry.name">{{
                    entry.name
                  }}</span>
                  <span class="text-muted"
                    >{{ entry.type
                    }}<template v-if="entry.pages.length">
                      · {{ entry.pages.length === 1 ? 'Page' : 'Pages' }}
                      {{
                        entry.pages.map((index) => index + 1).join(', ')
                      }}</template
                    ></span
                  >
                </button>
              </li>
            </ul>
            <form
              v-if="marked.size"
              class="property-grid border-t border-default pt-3"
              @submit.prevent="applyBulk"
            >
              <label
                >Required<select v-model="bulkRequired">
                  <option value="">Keep current</option>
                  <option value="yes">Required</option>
                  <option value="no">Optional</option>
                </select></label
              >
              <label
                >Read-only<select v-model="bulkReadonly">
                  <option value="">Keep current</option>
                  <option value="yes">Read-only</option>
                  <option value="no">Editable</option>
                </select></label
              >
              <label
                >Font size (text, choices and buttons)<input
                  v-model="bulkFontSize"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Keep current"
              /></label>
              <div class="flex flex-wrap gap-1.5">
                <UButton
                  type="submit"
                  size="xs"
                  :disabled="
                    busy ||
                    (!bulkRequired && !bulkReadonly && bulkFontSize === '')
                  "
                  >Apply to {{ marked.size }} selected</UButton
                >
                <UButton
                  type="button"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  :disabled="busy"
                  @click="marked = new Set()"
                  >Clear selection</UButton
                >
              </div>
            </form>
          </div>
        </details>
        <div class="space-y-2">
          <h2 class="text-sm font-semibold">
            Page fields
            <span class="font-normal text-muted">({{ fieldCount }})</span>
          </h2>
          <ul
            v-if="overlays.length"
            class="max-h-44 space-y-1 overflow-auto rounded-xl bg-elevated/65 p-1.5"
          >
            <li v-for="(item, index) in overlays" :key="index">
              <UButton
                color="neutral"
                :variant="
                  selected?.widget.dict === item.widget.dict ? 'soft' : 'ghost'
                "
                size="xs"
                block
                class="justify-start rounded-lg px-2.5 py-2"
                :aria-pressed="selected?.widget.dict === item.widget.dict"
                @click="selectFromList(item)"
              >
                <span class="min-w-0 flex-1 truncate text-left">{{
                  item.field.getName()
                }}</span>
                <span class="shrink-0 text-[10px] text-muted">{{
                  fieldLabel(item.field)
                }}</span>
              </UButton>
            </li>
          </ul>
          <div
            v-if="selectedIndex >= 0 && overlays.length > 1"
            class="flex flex-wrap gap-1"
          >
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-up"
              :disabled="selectedIndex === 0 || busy"
              @click="changeTabOrder(-1)"
              >Tab earlier</UButton
            >
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-down"
              :disabled="selectedIndex === overlays.length - 1 || busy"
              @click="changeTabOrder(1)"
              >Tab later</UButton
            >
          </div>
          <p v-if="!overlays.length" class="text-xs text-muted">
            This page has no fields yet.
          </p>
        </div>
        <form
          v-if="selected && draft && !(selected.field instanceof PDFSignature)"
          class="space-y-3 border-t border-default pt-3"
          @submit.prevent="applyProperties"
        >
          <h2 class="text-sm font-semibold">
            {{ fieldLabel(selected.field) }} properties
          </h2>
          <div
            class="grid grid-cols-2 gap-1 rounded-lg bg-elevated p-1"
            aria-label="Property categories"
            role="group"
          >
            <UButton
              v-for="tab in [
                'General',
                'Appearance',
                'Position',
                'Options',
              ] as const"
              :key="tab"
              type="button"
              size="xs"
              :variant="propertiesTab === tab ? 'soft' : 'ghost'"
              :aria-pressed="propertiesTab === tab"
              @click="propertiesTab = tab"
              >{{ tab }}</UButton
            >
          </div>
          <div v-if="propertiesTab === 'General'" class="property-grid">
            <label>Name<input v-model="draft.name" type="text" /></label>
            <label>Tooltip<input v-model="draft.tooltip" type="text" /></label>
            <label
              >Visibility<select v-model="draft.visibility">
                <option value="visible">Visible and printable</option>
                <option value="hidden">Hidden</option>
                <option value="screen">Screen only</option>
                <option value="print">Print only</option>
              </select></label
            >
            <label class="check"
              ><input v-model="draft.required" type="checkbox" />Required</label
            >
            <label class="check"
              ><input
                v-model="draft.readOnly"
                type="checkbox"
              />Read-only</label
            >
          </div>
          <div v-else-if="propertiesTab === 'Appearance'" class="property-grid">
            <label
              >Fill color<input
                v-model.trim="draft.background"
                type="text"
                placeholder="#FFFFFF"
            /></label>
            <label
              >Border color<input
                v-model.trim="draft.border"
                type="text"
                placeholder="#000000"
            /></label>
            <label
              >Border width (pt)<input
                v-model.number="draft.borderWidth"
                type="number"
                min="0"
                step="any"
            /></label>
            <label
              v-if="
                choiceField ||
                selected.field instanceof PDFTextField ||
                selected.field instanceof PDFButton
              "
              >Font size (0 = auto)<input
                v-model.number="draft.fontSize"
                type="number"
                min="0"
                step="any"
            /></label>
          </div>
          <div v-else-if="propertiesTab === 'Position'" class="property-grid">
            <label
              >X from PDF origin (pt)<input
                v-model.number="draft.x"
                type="number"
                step="any"
            /></label>
            <label
              >Y from PDF origin (pt)<input
                v-model.number="draft.y"
                type="number"
                step="any"
            /></label>
            <label
              >Width (pt)<input
                v-model.number="draft.width"
                type="number"
                step="any"
            /></label>
            <label
              >Height (pt)<input
                v-model.number="draft.height"
                type="number"
                step="any"
            /></label>
          </div>
          <div v-else class="property-grid">
            <template v-if="selected.field instanceof PDFTextField">
              <label
                >Default value<textarea v-model="draft.defaultText" rows="2" />
              </label>
              <label
                >Alignment<select v-model.number="draft.alignment">
                  <option :value="0">Left</option>
                  <option :value="1">Center</option>
                  <option :value="2">Right</option>
                </select></label
              >
              <label
                >Character limit (0 = unlimited)<input
                  v-model.number="draft.maxLength"
                  type="number"
                  min="0"
              /></label>
              <label class="check"
                ><input
                  v-model="draft.multiline"
                  type="checkbox"
                />Multiline</label
              >
              <label class="check"
                ><input
                  v-model="draft.password"
                  type="checkbox"
                />Password</label
              >
              <label class="check"
                ><input v-model="draft.scroll" type="checkbox" />Scroll long
                text</label
              >
              <label class="check"
                ><input v-model="draft.spellcheck" type="checkbox" />Spell
                check</label
              >
            </template>
            <label v-if="selected.field instanceof PDFCheckBox" class="check"
              ><input v-model="draft.checked" type="checkbox" />Checked by
              default</label
            >
            <template v-if="selected.field instanceof PDFRadioGroup">
              <label
                >Default option<select v-model="draft.radioDefault">
                  <option value="">None</option>
                  <option
                    v-for="option in selected.field.getOptions()"
                    :key="option"
                  >
                    {{ option }}
                  </option>
                </select></label
              >
              <UButton
                type="button"
                size="xs"
                color="neutral"
                variant="outline"
                @click="tool = 'radio-option'"
                >Add radio option</UButton
              >
            </template>
            <template v-if="selected.field instanceof PDFButton">
              <label
                >Button caption<input v-model="draft.caption" type="text"
              /></label>
              <label
                >Button action<select v-model="draft.action">
                  <option
                    value="existing"
                    :disabled="draft.action !== 'existing'"
                  >
                    Existing PDF action
                  </option>
                  <option value="none">None</option>
                  <option value="reset">Reset form</option>
                </select></label
              >
            </template>
            <template v-if="choiceField">
              <label
                >Choices (one per line)<textarea
                  v-model="draft.options"
                  rows="4"
                />
              </label>
              <label
                >Default selections (one per line)<textarea
                  v-model="draft.choiceDefaults"
                  rows="2"
                />
              </label>
            </template>
            <label v-if="selected.field instanceof PDFDropdown" class="check"
              ><input v-model="draft.editable" type="checkbox" />Allow custom
              values</label
            >
            <label v-if="selected.field instanceof PDFOptionList" class="check"
              ><input v-model="draft.multiselect" type="checkbox" />Allow
              multiple selections</label
            >
          </div>
          <div class="flex flex-wrap gap-1.5">
            <UButton type="submit" size="xs" :disabled="busy"
              >Apply properties</UButton
            >
            <UButton
              type="button"
              size="xs"
              variant="ghost"
              color="error"
              :disabled="busy"
              @click="removeField"
              >Remove field</UButton
            >
          </div>
        </form>
        <p v-else-if="selected" class="text-xs text-muted">
          Existing digital signature field
        </p>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.file-bar {
  box-shadow: 0 8px 26px -22px
    color-mix(in srgb, var(--ui-primary) 60%, transparent);
}
.drop-zone {
  border-color: color-mix(in srgb, var(--ui-primary) 35%, var(--ui-border));
  background:
    radial-gradient(
      ellipse at 50% 28%,
      color-mix(in srgb, var(--ui-primary) 12%, transparent),
      transparent 55%
    ),
    radial-gradient(
        circle,
        color-mix(in srgb, var(--ui-text-muted) 17%, transparent) 1px,
        transparent 1px
      )
      center / 20px 20px,
    var(--ui-bg-elevated);
  transition:
    border-color 160ms,
    box-shadow 160ms;
}
.drop-zone:hover:not(:disabled),
.drop-zone.is-dragging,
.drop-zone:focus-visible {
  border-color: var(--ui-primary);
  box-shadow: inset 0 0 0 1px var(--ui-primary);
}
.drop-icon {
  color: var(--ui-primary);
  background: var(--ui-bg);
  border: 1px solid var(--ui-border);
  box-shadow: 0 10px 30px -16px var(--ui-primary);
}
.page-stage {
  background-color: var(--ui-bg-elevated);
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--ui-text-muted) 18%, transparent) 1px,
    transparent 1px
  );
  background-size: 16px 16px;
}

.property-grid {
  display: grid;
  gap: 0.65rem;
  font-size: 0.75rem;
}
.property-grid label {
  display: grid;
  gap: 0.25rem;
}
.property-grid .check {
  display: flex;
  align-items: center;
  gap: 0.4rem;
}
.property-grid :is(input:not([type='checkbox']), textarea, select) {
  width: 100%;
  border: 1px solid var(--ui-border);
  border-radius: 0.375rem;
  background: var(--ui-bg);
  padding: 0.35rem 0.5rem;
  font-size: 0.875rem;
}
</style>
