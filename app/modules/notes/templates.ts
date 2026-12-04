import type { JSONContent } from '@tiptap/core'

export const noteTemplates = [
  {
    title: 'Meeting notes',
    sections: [
      ['Agenda', 'What do we need to discuss?'],
      ['Decisions', 'What did we agree on?'],
      [
        'Action items',
        'What needs to happen, who owns it, and when is it due?',
      ],
    ],
  },
  {
    title: 'Bug investigation',
    sections: [
      ['Summary', 'What happened, and where?'],
      ['Steps to reproduce', 'List the steps and include the environment.'],
      [
        'Expected and actual results',
        'Describe what should happen and what happened instead.',
      ],
      ['Findings and next steps', 'Record evidence and follow-up work.'],
    ],
  },
  {
    title: 'Daily log',
    sections: [
      ['Priorities', 'What matters most today?'],
      ['Progress', 'What did you complete?'],
      ['Blockers', 'What needs attention?'],
      ['Tomorrow', 'What will you pick up next?'],
    ],
  },
] as const

export type NoteTemplate = (typeof noteTemplates)[number]

export function templateDocument(template: NoteTemplate): JSONContent {
  return {
    type: 'doc',
    content: template.sections.flatMap(([heading, prompt]) => [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: heading }],
      },
      { type: 'paragraph', content: [{ type: 'text', text: prompt }] },
    ]),
  }
}
