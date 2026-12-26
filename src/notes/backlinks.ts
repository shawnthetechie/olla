import { noteTemplate, pageHref } from './html'

export type NotePage = { id: string; title: string; notes?: string }

// Match the last unclosed [[ on this line. Use UTF-16 offsets just like
// ProseMirror, including when a page title contains emoji.
export function linkQuery(before: string) {
  const start = before.lastIndexOf('[[')
  if (start < 0 || before[start - 1] === '\\') return
  const text = before.slice(start + 2)
  if (text.length > 180 || /\]\]|[\r\n]/.test(text)) return
  return text
}

export function matchingPages(pages: NotePage[], currentId: string, query: string) {
  const text = query.trim().toLowerCase().normalize()
  const first: NotePage[] = []
  const rest: NotePage[] = []
  for (const page of pages) {
    if (page.id === currentId) continue
    const index = (page.title || 'Untitled').toLowerCase().normalize().indexOf(text)
    if (index === 0) first.push(page)
    else if (index > 0 && rest.length < 30) rest.push(page)
    if (first.length === 30) break
  }
  return first.concat(rest).slice(0, 30)
}

export function contextLine(text: string, label: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= 112) return line
  const start = Math.max(0, Math.min(line.indexOf(label.replace(/\s+/g, ' ').trim()) - 32, line.length - 112))
  const clipped = line
    .slice(start, start + 112)
    .replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')
    .trim()
  return (start ? '…' : '') + clipped + (start + 112 < line.length ? '…' : '')
}

function readReferences(html: string) {
  const targets = new Map<string, string>()
  if (!/<a\s/i.test(html)) return targets
  const fragment = noteTemplate(html).content
  for (const br of fragment.querySelectorAll('br')) br.replaceWith(' ')
  for (const anchor of fragment.querySelectorAll('a[href^="#page/"]')) {
    const href = anchor.getAttribute('href')!
    if (targets.has(href) || anchor.closest('code,pre,[data-olla-board]')) continue
    const block = anchor.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,div') ?? anchor
    targets.set(href, contextLine(block.textContent ?? '', anchor.textContent ?? ''))
  }
  return targets
}

// Workspace updates replace only the edited page. Keeping the outgoing links
// on weak keys lets unmodified pages reuse their index across navigation.
export function createBacklinkIndex(read = readReferences) {
  const cache = new WeakMap<NotePage, Map<string, string>>()
  return (pages: NotePage[], currentId: string) => {
    const target = pageHref(currentId)
    const result: { page: NotePage; context: string }[] = []
    for (const page of pages) {
      if (page.id === currentId || !page.notes) continue
      let links = cache.get(page)
      if (!links) {
        links = read(page.notes)
        cache.set(page, links)
      }
      const context = links.get(target)
      if (context !== undefined) result.push({ page, context })
    }
    return result
  }
}

export const backlinks = createBacklinkIndex()
