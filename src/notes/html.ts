import { DOMSerializer, type Node as PMNode, type Schema } from '@tiptap/pm/model'

export const pageHref = (id: string) => '#page/' + encodeURIComponent(id)

export function allowedLink(value: string) {
  if (/^#(page\/[^\s#]+|view\/(diagram|sketch))$/.test(value)) return true
  if (!/^(https?:\/\/|mailto:)\S+$/i.test(value)) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password && ['http:', 'https:', 'mailto:'].includes(url.protocol)
  } catch {
    return false
  }
}

// The inert template lets us discard images, embeds and other active content
// before any HTML gets passed to the editor. Keep only the note schema.
const elements = new Set(
  'p h1 h2 h3 h4 h5 h6 ol ul li strong b em i u s del a br hr pre code blockquote div'.split(' '),
)

export function noteTemplate(html: string) {
  const inert = document.createElement('template')
  inert.innerHTML = html
  for (const el of inert.content.querySelectorAll('*')) {
    const name = el.localName
    if (
      el.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
      /^(script|style|template|iframe|object|noscript|label|head|title)$/.test(name)
    ) {
      el.remove()
    } else if (!elements.has(name)) {
      el.replaceWith(...el.childNodes)
    } else {
      for (const { name: key, value } of [...el.attributes]) {
        if (name === 'a' && key === 'href' && allowedLink(value)) continue
        if (name === 'div' && key === 'data-olla-board' && (value === 'diagram' || value === 'sketch'))
          continue
        if (name === 'ol' && key === 'start' && /^\d{1,9}$/.test(value)) continue
        if (name === 'ul' && key === 'data-type' && value === 'taskList') continue
        if (name === 'li' && key === 'data-type' && value === 'taskItem') continue
        if (name === 'li' && key === 'data-checked' && /^(true|false)$/.test(value)) continue
        if (name === 'code' && key === 'class' && /^language-[\w-]+$/.test(value)) continue
        el.removeAttribute(key)
      }
    }
  }
  const fragment = inert.content
  const doc = fragment.ownerDocument
  // Comments can carry private clipboard metadata. Export only visible content.
  const comments = doc.createNodeIterator(fragment, NodeFilter.SHOW_COMMENT)
  let comment
  while ((comment = comments.nextNode())) comment.parentNode?.removeChild(comment)
  return inert
}

export function cleanNote(html: string) {
  return noteTemplate(html).innerHTML
}

// ProseMirror reuses unchanged immutable blocks. Avoid rebuilding the whole
// document as DOM nodes every time a single paragraph changes.
export function serializeNotes(schema: Schema) {
  const blocks = new WeakMap<PMNode, string>()
  const serializer = DOMSerializer.fromSchema(schema)
  const holder = document.createElement('div')
  return (doc: PMNode) => {
    let html = ''
    doc.forEach((block) => {
      let part = blocks.get(block)
      if (part === undefined) {
        holder.replaceChildren(serializer.serializeNode(block))
        part = holder.innerHTML
        blocks.set(block, part)
      }
      html += part
    })
    return html
  }
}
