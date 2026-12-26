import type { Page } from './model'
import { uid } from './geometry'
import { parseWorkspace } from './validation'
import { noteTemplate } from './notes/html'

// Internal links refer to unrelated workspace IDs. Keep the words and this
// page's live previews, but never resolve a foreign ID in the recipient's workspace.
function portableNotes(html: string) {
  const note = noteTemplate(html)
  for (const a of note.content.querySelectorAll('a[href^="#page/"]')) a.replaceWith(...a.childNodes)
  return note.innerHTML
}

export function exportPage(page: Page) {
  const { title, icon, sketch, diagram, notes } = page
  const data = {
    kind: 'olla-page',
    schema: 1,
    page: { title, icon, notes: portableNotes(notes), sketch, diagram },
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export function importPage(raw: unknown, parent?: string): Page {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('kind' in raw) ||
    raw.kind !== 'olla-page' ||
    !('schema' in raw) ||
    raw.schema !== 1 ||
    !('page' in raw) ||
    !raw.page ||
    typeof raw.page !== 'object'
  )
    throw Error('Choose an editable Olla page file ending in .olla-page.json.')
  const { title, icon, notes, sketch, diagram } = raw.page as Partial<Page>
  const imported = parseWorkspace({
    schema: 1,
    name: '',
    folders: [],
    pages: [{ id: uid(), title, icon, notes, diagram, sketch, updated: Date.now() }],
  }).pages[0]
  return { ...imported, notes: portableNotes(imported.notes), folder: parent }
}
