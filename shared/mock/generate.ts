import {
  orderedResources,
  projectSchema,
  type Dataset,
  type Field,
  type Row,
  type Value,
} from './schema'

const loaders = {
  en: () => import('@faker-js/faker/locale/en').then((m) => m.faker),
  en_IN: () => import('@faker-js/faker/locale/en_IN').then((m) => m.faker),
  de: () => import('@faker-js/faker/locale/de').then((m) => m.faker),
  fr: () => import('@faker-js/faker/locale/fr').then((m) => m.faker),
  es: () => import('@faker-js/faker/locale/es').then((m) => m.faker),
  ja: () => import('@faker-js/faker/locale/ja').then((m) => m.faker),
}
export async function generate(input: unknown): Promise<Dataset> {
  const project = projectSchema.parse(input)
  const f = await loaders[project.locale]()
  f.seed(project.seed)
  const data: Dataset = {}
  function value(field: Field, id: number): Value {
    if (
      field.type !== 'id' &&
      field.nullable &&
      f.number.float({ min: 0, max: 100 }) < field.nullable
    )
      return null
    switch (field.type) {
      case 'id':
        return id
      case 'uuid':
        return f.string.uuid()
      case 'firstName':
        return f.person.firstName()
      case 'lastName':
        return f.person.lastName()
      case 'fullName':
        return f.person.fullName()
      case 'email':
        return f.internet.exampleEmail()
      case 'phone':
        return field.format
          ? f.helpers.replaceSymbols(field.format)
          : f.phone.number()
      case 'username':
        return f.internet.username()
      case 'password':
        return f.internet.password()
      case 'address':
        return f.location.streetAddress()
      case 'city':
        return f.location.city()
      case 'country':
        return f.location.country()
      case 'company':
        return f.company.name()
      case 'jobTitle':
        return f.person.jobTitle()
      case 'date':
        return f.date
          .between({ from: field.from, to: field.to })
          .toISOString()
          .slice(0, 10)
      case 'datetime':
        return f.date.between({ from: field.from, to: field.to }).toISOString()
      case 'number': {
        const scale = 10 ** field.decimals
        return (
          f.number.int({
            min: Math.ceil(field.min * scale),
            max: Math.floor(field.max * scale),
          }) / scale
        )
      }
      case 'boolean':
        return f.datatype.boolean({ probability: field.probability / 100 })
      case 'enum':
        return f.helpers.arrayElement(field.values)
      case 'lorem':
        return f.lorem[field.lorem]()
      case 'url':
        return 'https://example.com/' + f.string.alphanumeric(12)
      case 'imageUrl':
        return f.image.url()
      case 'color':
        return f.color.rgb()
      case 'reference':
        return f.helpers.arrayElement(data[field.target]!).id
    }
  }
  for (const resource of orderedResources(project.resources)) {
    const used = new Map(
      resource.fields.map((field) => [field.name, new Set<Value>()]),
    )
    data[resource.name] = Array.from({ length: resource.count }, (_, index) => {
      const row: Row = { id: index + 1 }
      for (const field of resource.fields) {
        const seen = used.get(field.name)!
        let candidate = value(field, row.id)
        for (
          let attempt = 0;
          field.unique &&
          candidate !== null &&
          seen.has(candidate) &&
          attempt < 200;
          attempt++
        )
          candidate = value(field, row.id)
        if (field.unique && candidate !== null && seen.has(candidate))
          throw new Error(
            'Cannot generate enough unique values for ' +
              resource.name +
              '.' +
              field.name,
          )
        if (field.unique) seen.add(candidate)
        row[field.name] = candidate
      }
      return row
    })
  }
  return data
}
