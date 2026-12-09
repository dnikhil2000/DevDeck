import {
  AnnotationFlags,
  PDFButton,
  PDFCheckBox,
  PDFDropdown,
  PDFDict,
  PDFArray,
  PDFHexString,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFString,
  PDFTextField,
  type PDFDocument,
  type PDFField,
  type PDFWidgetAnnotation,
} from 'pdf-lib'

const visibility = {
  visible: [false, false, true],
  hidden: [true, false, false],
  screen: [false, false, false],
  print: [false, true, true],
} as const

function asHex(color?: number[]) {
  if (!color) return ''
  const channels = color.length === 1 ? Array<number>(3).fill(color[0]!) : color
  if (channels.length !== 3) return ''
  return (
    '#' +
    channels
      .map((channel) =>
        Math.round(channel * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

function asRgb(color: string) {
  if (!/^#[a-f\d]{6}$/i.test(color))
    throw new Error('Enter colors in #RRGGBB format or leave them blank.')
  return [1, 3, 5].map(
    (offset) => Number.parseInt(color.slice(offset, offset + 2), 16) / 255,
  )
}

function textValue(field: PDFField, key: string) {
  return (
    field.acroField.dict
      .lookupMaybe(PDFName.of(key), PDFString, PDFHexString)
      ?.decodeText() ?? ''
  )
}

export function readProperties(field: PDFField, widget: PDFWidgetAnnotation) {
  const mk = widget.getAppearanceCharacteristics()
  const da =
    widget.getDefaultAppearance() ??
    field.acroField.getDefaultAppearance() ??
    ''
  const defaultChoice = field.acroField.dict.lookup(PDFName.of('DV'))
  const choiceValues =
    defaultChoice instanceof PDFArray
      ? defaultChoice.asArray().map((value) => field.doc.context.lookup(value))
      : [defaultChoice]
  const action = widget.dict.lookupMaybe(PDFName.of('A'), PDFDict)
  return {
    action:
      action?.get(PDFName.of('S')) === PDFName.of('ResetForm') &&
      !action.has(PDFName.of('Fields'))
        ? 'reset'
        : action
          ? 'existing'
          : 'none',
    choiceDefaults: choiceValues
      .flatMap((value) =>
        value instanceof PDFString || value instanceof PDFHexString
          ? [value.decodeText()]
          : [],
      )
      .join('\n'),
    name: field.acroField.getPartialName() ?? '',
    tooltip: textValue(field, 'TU'),
    required: field.isRequired(),
    readOnly: field.isReadOnly(),
    visibility: widget.hasFlag(AnnotationFlags.Hidden)
      ? ('hidden' as const)
      : widget.hasFlag(AnnotationFlags.NoView)
        ? ('print' as const)
        : widget.hasFlag(AnnotationFlags.Print)
          ? ('visible' as const)
          : ('screen' as const),
    background: asHex(mk?.getBackgroundColor()),
    border: asHex(mk?.getBorderColor()),
    borderWidth: widget.getBorderStyle()?.getWidth() ?? 0,
    fontSize: Number(/([\d.]+)\s+Tf\b/.exec(da)?.[1] ?? 0),
    caption: mk?.getCaptions().normal ?? '',
    multiline: field instanceof PDFTextField && field.isMultiline(),
    password: field instanceof PDFTextField && field.isPassword(),
    scroll: field instanceof PDFTextField && field.isScrollable(),
    spellcheck: field instanceof PDFTextField && field.isSpellChecked(),
    alignment: field instanceof PDFTextField ? field.getAlignment() : 0,
    maxLength: field instanceof PDFTextField ? (field.getMaxLength() ?? 0) : 0,
    defaultText: field instanceof PDFTextField ? textValue(field, 'DV') : '',
    checked:
      field instanceof PDFCheckBox &&
      defaultChoice instanceof PDFName &&
      defaultChoice !== PDFName.of('Off'),
    radioDefault:
      field instanceof PDFRadioGroup
        ? (field.acroField
            .getExportValues()
            ?.[
              field.acroField
                .getWidgets()
                .findIndex((entry) => entry.getOnValue() === defaultChoice)
            ]?.decodeText() ??
          (defaultChoice instanceof PDFName &&
          defaultChoice !== PDFName.of('Off')
            ? defaultChoice.decodeText()
            : ''))
        : '',
    options:
      field instanceof PDFDropdown || field instanceof PDFOptionList
        ? field.getOptions().join('\n')
        : '',
    editable: field instanceof PDFDropdown && field.isEditable(),
    multiselect: field instanceof PDFOptionList && field.isMultiselect(),
    ...widget.getRectangle(),
  }
}

export type FieldProperties = ReturnType<typeof readProperties>

export function writeProperties(
  doc: PDFDocument,
  field: PDFField,
  widget: PDFWidgetAnnotation,
  draft: FieldProperties,
  original: FieldProperties,
) {
  const changed = (key: keyof FieldProperties) => draft[key] !== original[key]
  const name = draft.name.trim()
  const oldName = field.getName()
  const newName = oldName.slice(0, oldName.lastIndexOf('.') + 1) + name
  if (
    changed('name') &&
    (!name ||
      name.includes('.') ||
      doc
        .getForm()
        .getFields()
        .some(
          (other) =>
            other.ref !== field.ref &&
            (other.getName() === newName ||
              other.getName().startsWith(newName + '.') ||
              newName.startsWith(other.getName() + '.')),
        ))
  )
    throw new Error('Use a unique field name without periods.')

  const positionChanged = (['x', 'y', 'width', 'height'] as const).some(changed)
  if (
    positionChanged &&
    (![draft.x, draft.y, draft.width, draft.height].every(Number.isFinite) ||
      draft.width <= 0 ||
      draft.height <= 0)
  )
    throw new Error('Enter a valid position and positive width and height.')

  const background =
    changed('background') && draft.background
      ? asRgb(draft.background)
      : undefined
  const border =
    changed('border') && draft.border ? asRgb(draft.border) : undefined
  if (
    [draft.borderWidth, draft.fontSize].some(
      (value) => !Number.isFinite(value) || value < 0,
    )
  )
    throw new Error('Font size and border width must be zero or greater.')

  const choices = [
    ...new Set(
      draft.options
        .split('\n')
        .map((option) => option.trim())
        .filter(Boolean),
    ),
  ]
  const choiceDefaults = [
    ...new Set(
      draft.choiceDefaults
        .split('\n')
        .map((option) => option.trim())
        .filter(Boolean),
    ),
  ]
  if (
    changed('choiceDefaults') ||
    changed('options') ||
    changed('editable') ||
    changed('multiselect')
  ) {
    if (
      !draft.editable &&
      choiceDefaults.some((value) => !choices.includes(value))
    )
      throw new Error('Each default selection must match one of the choices.')
    if (choiceDefaults.length > 1 && !draft.multiselect)
      throw new Error(
        'Enable multiple selections before setting multiple default choices.',
      )
  }
  if (changed('options') && !choices.length)
    throw new Error('Enter at least one choice.')
  if (
    field instanceof PDFTextField &&
    (changed('maxLength') || changed('defaultText'))
  ) {
    if (!Number.isInteger(draft.maxLength) || draft.maxLength < 0)
      throw new Error('The character limit must be a nonnegative whole number.')
    if (
      draft.maxLength &&
      Math.max(
        draft.defaultText.length,
        changed('defaultText') ? 0 : (field.getText()?.length ?? 0),
      ) > draft.maxLength
    )
      throw new Error('The value exceeds the character limit.')
  }

  if (changed('name')) field.acroField.setPartialName(name)
  if (changed('tooltip')) {
    if (draft.tooltip)
      field.acroField.dict.set(
        PDFName.of('TU'),
        PDFHexString.fromText(draft.tooltip),
      )
    else field.acroField.dict.delete(PDFName.of('TU'))
  }
  if (changed('required'))
    field[draft.required ? 'enableRequired' : 'disableRequired']()
  if (changed('readOnly'))
    field[draft.readOnly ? 'enableReadOnly' : 'disableReadOnly']()
  if (changed('visibility')) {
    const [hidden, noView, print] = visibility[draft.visibility]
    widget.setFlagTo(AnnotationFlags.Hidden, hidden)
    widget.setFlagTo(AnnotationFlags.NoView, noView)
    widget.setFlagTo(AnnotationFlags.Print, print)
  }
  if (positionChanged) {
    const { x, y, width, height } = draft
    widget.setRectangle({ x, y, width, height })
  }
  if (changed('background') || changed('border') || changed('caption')) {
    const mk = widget.getOrCreateAppearanceCharacteristics()
    if (background) mk.setBackgroundColor(background)
    else if (changed('background')) mk.dict.delete(PDFName.of('BG'))
    if (border) mk.setBorderColor(border)
    else if (changed('border')) mk.dict.delete(PDFName.of('BC'))
    if (changed('caption') && field instanceof PDFButton)
      mk.setCaptions({ ...mk.getCaptions(), normal: draft.caption })
  }
  if (changed('borderWidth'))
    widget.getOrCreateBorderStyle().setWidth(draft.borderWidth)
  if (changed('fontSize')) {
    const da =
      widget.getDefaultAppearance() ??
      field.acroField.getDefaultAppearance() ??
      '/Helvetica 0 Tf 0 g'
    widget.setDefaultAppearance(
      da.replace(/([\d.]+)(\s+Tf\b)/, draft.fontSize + '$2'),
    )
  }
  if (field instanceof PDFTextField) {
    if (changed('multiline'))
      field[draft.multiline ? 'enableMultiline' : 'disableMultiline']()
    if (changed('password'))
      field[draft.password ? 'enablePassword' : 'disablePassword']()
    if (changed('scroll'))
      field[draft.scroll ? 'enableScrolling' : 'disableScrolling']()
    if (changed('spellcheck'))
      field[draft.spellcheck ? 'enableSpellChecking' : 'disableSpellChecking']()
    if (changed('alignment')) field.setAlignment(draft.alignment)
    if (changed('defaultText')) {
      if (changed('maxLength')) field.removeMaxLength()
      field.setText(draft.defaultText || undefined)
      if (draft.defaultText)
        field.acroField.dict.set(
          PDFName.of('DV'),
          PDFHexString.fromText(draft.defaultText),
        )
      else field.acroField.dict.delete(PDFName.of('DV'))
    }
    if (changed('maxLength')) field.setMaxLength(draft.maxLength || undefined)
  }
  if (field instanceof PDFDropdown && changed('editable'))
    field[draft.editable ? 'enableEditing' : 'disableEditing']()
  if (field instanceof PDFOptionList && changed('multiselect'))
    field[draft.multiselect ? 'enableMultiselect' : 'disableMultiselect']()
  if (
    changed('options') &&
    (field instanceof PDFDropdown || field instanceof PDFOptionList)
  ) {
    const retained = field
      .getSelected()
      .filter((value) => choices.includes(value))
    field.setOptions(choices)
    if (retained.length) field.select(retained)
    else field.clear()
  }
  if (
    changed('choiceDefaults') &&
    (field instanceof PDFDropdown || field instanceof PDFOptionList)
  ) {
    if (!choiceDefaults.length) {
      field.clear()
      field.acroField.dict.delete(PDFName.of('DV'))
    } else {
      field.select(choiceDefaults)
      field.acroField.dict.set(
        PDFName.of('DV'),
        field.acroField.dict.get(PDFName.of('V'))!,
      )
    }
  }
  if (changed('action') && field instanceof PDFButton) {
    if (draft.action === 'reset')
      widget.dict.set(PDFName.of('A'), doc.context.obj({ S: 'ResetForm' }))
    else if (draft.action === 'none') widget.dict.delete(PDFName.of('A'))
  }
  if (field instanceof PDFCheckBox && changed('checked')) {
    if (draft.checked) field.check()
    else field.uncheck()
    field.acroField.dict.set(PDFName.of('DV'), field.acroField.getValue())
  }
  if (field instanceof PDFRadioGroup && changed('radioDefault')) {
    if (draft.radioDefault) field.select(draft.radioDefault)
    else field.clear()
    field.acroField.dict.set(PDFName.of('DV'), field.acroField.getValue())
  }
  if (
    (
      [
        'background',
        'border',
        'borderWidth',
        'caption',
        'fontSize',
        'multiline',
      ] as const
    ).some(changed)
  )
    doc.getForm().markFieldAsDirty(field.ref)
}
