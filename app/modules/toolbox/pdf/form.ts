import {
  degrees,
  PDFButton,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFSignature,
  PDFTextField,
  type PDFField,
} from 'pdf-lib'

export const fieldTypes = {
  text: 'Text field',
  checkbox: 'Checkbox',
  radio: 'Radio button',
  dropdown: 'Dropdown',
  list: 'List box',
  button: 'Button',
} as const

export type FieldType = keyof typeof fieldTypes

export function fieldLabel(field: PDFField) {
  if (field instanceof PDFTextField) return fieldTypes.text
  if (field instanceof PDFCheckBox) return fieldTypes.checkbox
  if (field instanceof PDFRadioGroup) return fieldTypes.radio
  if (field instanceof PDFDropdown) return fieldTypes.dropdown
  if (field instanceof PDFOptionList) return fieldTypes.list
  if (field instanceof PDFButton) return fieldTypes.button
  if (field instanceof PDFSignature) return 'Digital signature'
  return 'Form field'
}

export async function openForm(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const acroForm = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict)
  if (acroForm?.has(PDFName.of('XFA')))
    throw new Error('This PDF uses XFA forms. Open a standard PDF or AcroForm.')
  if (
    doc
      .getForm()
      .getFields()
      .some(
        (field) =>
          field instanceof PDFSignature &&
          field.acroField.dict.lookupMaybe(PDFName.of('V'), PDFDict),
      )
  )
    throw new Error(
      'This PDF contains a digital signature that editing would invalidate.',
    )
  return doc
}

export function nextName(doc: PDFDocument, label: string) {
  const names = doc
    .getForm()
    .getFields()
    .map((field) => field.getName())
  const conflicts = (name: string) =>
    names.some(
      (existing) => existing === name || existing.startsWith(name + '.'),
    )
  let number = 1
  let name = label
  while (conflicts(name)) name = label + ' ' + ++number
  return name
}

export function pageWidgets(doc: PDFDocument, index: number) {
  const page = doc.getPage(index)
  const annotations = page.node.Annots()?.asArray() ?? []
  const widgets = new Map(
    doc
      .getForm()
      .getFields()
      .flatMap((field) =>
        field.acroField
          .getWidgets()
          .map((widget) => [widget.dict, { field, widget }] as const),
      ),
  )
  return annotations.flatMap((annotation) => {
    const dict = doc.context.lookup(annotation)
    const widget = dict instanceof PDFDict ? widgets.get(dict) : undefined
    return widget ? [widget] : []
  })
}

export function moveTabOrder(
  doc: PDFDocument,
  pageIndex: number,
  active: PDFDict,
  neighbor: PDFDict,
) {
  const page = doc.getPage(pageIndex)
  const annotations = page.node.Annots()
  if (!annotations) return
  const refs = annotations.asArray()
  const from = refs.findIndex((ref) => doc.context.lookup(ref) === active)
  const to = refs.findIndex((ref) => doc.context.lookup(ref) === neighbor)
  if (from < 0 || to < 0) return
  annotations.set(from, refs[to]!)
  annotations.set(to, refs[from]!)
  // With no structural ordering specified, readers use annotation order.
  page.node.delete(PDFName.of('Tabs'))
}

export function addField(
  doc: PDFDocument,
  index: number,
  type: FieldType,
  bounds: { x: number; y: number; width: number; height: number },
  label: string = fieldTypes[type],
  radioGroup?: PDFRadioGroup,
) {
  const form = doc.getForm()
  const page = doc.getPage(index)
  const name = nextName(doc, label)
  const rotation = ((page.getRotation().angle % 360) + 360) % 360
  const { x, y, width, height } = bounds
  const options = {
    x: x + ([90, 180].includes(rotation) ? width : 0),
    y: y + ([180, 270].includes(rotation) ? height : 0),
    width: rotation % 180 ? height : width,
    height: rotation % 180 ? width : height,
    rotate: degrees(rotation),
    borderWidth: 0,
  }
  switch (type) {
    case 'text': {
      const field = form.createTextField(name)
      field.addToPage(page, options)
      return field
    }
    case 'checkbox': {
      const field = form.createCheckBox(name)
      field.addToPage(page, options)
      return field
    }
    case 'radio': {
      const field = radioGroup ?? form.createRadioGroup(name)
      field.addOptionToPage(
        'Option ' + (field.getOptions().length + 1),
        page,
        options,
      )
      return field
    }
    case 'dropdown': {
      const field = form.createDropdown(name)
      field.addOptions(['Option 1', 'Option 2'])
      field.addToPage(page, options)
      return field
    }
    case 'list': {
      const field = form.createOptionList(name)
      field.addOptions(['Option 1', 'Option 2'])
      field.addToPage(page, options)
      return field
    }
    case 'button': {
      const field = form.createButton(name)
      field.addToPage('Button', page, options)
      return field
    }
  }
}

export function removeFormField(doc: PDFDocument, field: PDFField) {
  const widgets = new Set(
    field.acroField.getWidgets().map((widget) => widget.dict),
  )
  doc.getForm().acroForm.removeField(field.acroField)
  for (const page of doc.getPages()) {
    const annotations = page.node.Annots()
    if (!annotations) continue
    for (let index = annotations.size() - 1; index >= 0; index--) {
      if (widgets.has(annotations.lookup(index, PDFDict)))
        annotations.remove(index)
    }
  }
}
