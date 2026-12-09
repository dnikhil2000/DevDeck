export const toolCatalog = [
  {
    slug: 'pdf-form-editor',
    title: 'PDF Form Editor',
    icon: 'i-lucide-file-pen-line',
    description:
      'Turn a PDF into a fillable form and edit its interactive fields in your browser.',
    input: 'Prepare a fillable PDF form',
    sample: '',
    question: 'Where are my documents processed?',
    answer: 'DevDeck opens, edits, and exports your PDF in your browser.',
  },
  {
    slug: 'web-code-runner',
    title: 'HTML, CSS & JavaScript runner',
    icon: 'i-lucide-code-xml',
    description:
      'Write HTML, CSS, and JavaScript and run them together in a browser preview.',
    input: 'HTML CSS JavaScript compiler',
    sample: '',
    question: 'Can I load libraries or call an API from the preview?',
    answer:
      'The preview runs browser-native code in a sandbox that blocks external scripts and API calls.',
  },
  {
    slug: 'json-formatter',
    title: 'JSON formatter',
    icon: 'i-lucide-braces',
    description: 'Format, minify, validate, and convert JSON locally.',
    input: 'JSON input',
    sample: '{"name":"DevDeck","modules":["Toolbox","Notes"]}',
    question: 'What can I convert JSON to?',
    answer:
      'You can convert JSON to YAML or convert an array of objects to CSV.',
  },
  {
    slug: 'jwt-decoder',
    title: 'JWT encoder & decoder',
    icon: 'i-lucide-key-round',
    description:
      'Encode and sign JWTs with HS256, inspect claims, and verify signatures in your browser.',
    input: 'JWT',
    sample: '',
    question: 'How do I create or verify a signed JWT?',
    answer:
      'Choose Encode with HS256, enter a JSON claims object and a signing secret, then select Encode. Choose Verify with HS256 to check a token’s signature.',
  },
  {
    slug: 'base64',
    title: 'Base64',
    icon: 'i-lucide-binary',
    description:
      'Encode or decode text and files using standard or URL-safe Base64.',
    input: 'Text or Base64',
    sample: 'Hello, DevDeck!',
    question: 'What is URL-safe Base64?',
    answer:
      'It uses hyphens and underscores in place of plus and slash. DevDeck also omits padding when encoding in URL-safe mode.',
  },
  {
    slug: 'regex-tester',
    title: 'Regex tester',
    icon: 'i-lucide-scan-text',
    description:
      'Test JavaScript regular expressions with live matching, capture groups, and replacements.',
    input: 'Test text',
    sample: 'DevDeck 123',
    question: 'Which regex syntax is supported?',
    answer:
      'Patterns use the JavaScript RegExp syntax supported by your browser.',
  },
  {
    slug: 'cron-explainer',
    title: 'Cron explainer',
    icon: 'i-lucide-calendar-clock',
    description:
      'Explain five- and six-field cron schedules and preview upcoming run times.',
    input: 'Cron expression',
    sample: '*/15 * * * *',
    question: 'What does the sixth field mean?',
    answer:
      'A six-field expression starts with seconds. A five-field expression runs at second zero.',
  },
  {
    slug: 'timestamp-converter',
    title: 'Timestamp converter',
    icon: 'i-lucide-clock',
    description:
      'Convert Unix seconds, milliseconds, or ISO dates across time zones.',
    input: 'Timestamp or ISO date',
    sample: '1700000000',
    question: 'How are Unix timestamps interpreted?',
    answer:
      'Unix timestamps are measured from January 1, 1970 UTC. Choose seconds or milliseconds to override automatic detection.',
  },
  {
    slug: 'url-encoder',
    title: 'URL encoder',
    icon: 'i-lucide-link',
    description:
      'Encode or decode URL components without sending the text anywhere.',
    input: 'URL component',
    sample: 'hello world & more',
    question: 'When should I encode a URL component?',
    answer:
      'Encode an individual query parameter or path segment when it contains spaces or reserved characters.',
  },
  {
    slug: 'uuid-generator',
    title: 'UUID generator',
    icon: 'i-lucide-fingerprint',
    description: 'Generate batches of random UUID v4 values using Web Crypto.',
    input: 'Number of UUIDs',
    sample: '5',
    question: 'Which UUID version is generated?',
    answer: 'DevDeck uses browser-generated random version 4 UUIDs.',
  },
  {
    slug: 'hash-generator',
    title: 'Hash generator',
    icon: 'i-lucide-hash',
    description: 'Compute SHA-1, SHA-256, and SHA-512 hashes using Web Crypto.',
    input: 'Text to hash',
    sample: 'DevDeck',
    question: 'Can you recover text from a hash?',
    answer:
      'Hashing produces a one-way digest. The same input and algorithm always produce the same digest.',
  },
  {
    slug: 'text-diff',
    title: 'Text diff',
    icon: 'i-lucide-diff',
    description:
      'Compare two versions of text and see changes in a unified diff.',
    input: 'Original text',
    sample: 'DevDeck\nToolbox',
    question: 'What do the plus and minus lines show?',
    answer:
      'Lines beginning with a plus were added. Lines beginning with a minus were removed.',
  },
] as const

export type ToolSlug = (typeof toolCatalog)[number]['slug']
export type WorkspaceToolSlug = Exclude<
  ToolSlug,
  'web-code-runner' | 'pdf-form-editor'
>
export function findTool(slug: string) {
  return toolCatalog.find((tool) => tool.slug === slug)
}
