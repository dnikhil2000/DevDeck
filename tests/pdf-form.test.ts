import { PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  addField,
  moveTabOrder,
  openForm,
  pageWidgets,
  removeFormField,
} from '../app/modules/toolbox/pdf/form'
import {
  readProperties,
  writeProperties,
} from '../app/modules/toolbox/pdf/properties'

describe('PDF form editing', () => {
  it('preserves edited properties and page tab order in the exported AcroForm', async () => {
    const source = await PDFDocument.create()
    const page = source.addPage()
    const text = source.getForm().createTextField('oldName')
    text.addToPage(page, { x: 20, y: 40, width: 100, height: 30 })
    text.acroField.dict.set(PDFName.of('TU'), PDFString.of('Original tooltip'))
    const pdf = await openForm(await source.save())
    const existing = pageWidgets(pdf, 0)[0]!
    const original = readProperties(existing.field, existing.widget)
    expect(original.tooltip).toBe('Original tooltip')
    writeProperties(
      pdf,
      existing.field,
      existing.widget,
      {
        ...original,
        name: 'customerName',
        tooltip: 'Full name',
        required: true,
        width: 200,
        defaultText: 'Jane Doe',
      },
      original,
    )

    const choice = addField(pdf, 0, 'dropdown', {
      x: 20,
      y: 80,
      width: 100,
      height: 25,
    })
    const widget = choice.acroField.getWidgets()[0]!
    const initial = readProperties(choice, widget)
    writeProperties(
      pdf,
      choice,
      widget,
      { ...initial, options: 'California\nOregon', choiceDefaults: 'Oregon' },
      initial,
    )
    moveTabOrder(pdf, 0, widget.dict, existing.widget.dict)

    const reopened = await openForm(await pdf.save())
    expect(
      pageWidgets(reopened, 0).map(({ field }) => field.getName()),
    ).toEqual(['Dropdown', 'customerName'])
    const saved = reopened.getForm().getTextField('customerName')
    expect(saved.isRequired()).toBe(true)
    expect(saved.getText()).toBe('Jane Doe')
    expect(
      readProperties(saved, saved.acroField.getWidgets()[0]!),
    ).toMatchObject({
      tooltip: 'Full name',
      width: 200,
      defaultText: 'Jane Doe',
    })
    expect(reopened.getForm().getDropdown('Dropdown').getSelected()).toEqual([
      'Oregon',
    ])
  })

  it('removes the annotations of a repeated field from every page', async () => {
    const pdf = await PDFDocument.create()
    const first = pdf.addPage()
    const second = pdf.addPage()
    const field = pdf.getForm().createCheckBox('Repeated')
    field.addToPage(first, { x: 10, y: 10 })
    field.addToPage(second, { x: 10, y: 10 })
    removeFormField(pdf, field)
    const reopened = await openForm(await pdf.save())
    expect(reopened.getForm().getFields()).toHaveLength(0)
    expect(
      reopened.getPages().map((page) => page.node.Annots()?.size()),
    ).toEqual([0, 0])
  })
})
