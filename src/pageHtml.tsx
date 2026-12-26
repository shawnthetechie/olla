import { render } from 'solid-js/web'
import logo from '/olla.svg?raw'
import Art from './board/Art'
import { boardImage } from './export'
import type { Board, Page } from './model'
import { noteTemplate } from './notes/html'
import styles from './pageHtml.css?raw'

const icon = 'data:image/svg+xml,' + encodeURIComponent(logo)
const names = { notes: 'Notes', diagram: 'Diagram', sketch: 'Sketch' }
const drawings = ['diagram', 'sketch'] as const

// Each board is rendered from page data, independent of which tabs have been
// opened and of the active canvas's zoom, selection and pan. Keep the SVG in
// layout for getBBox(), then release it before reading the encoded image.
async function drawingImage(items: Board) {
  // Art wraps labels using canvas measurements during mount.
  if (items.some((item) => item.text)) {
    await Promise.all([
      document.fonts.load('550 16px "Inter Variable"', 'Olla'),
      document.fonts.load('600 18px Caveat'),
    ])
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none'
  svg.setAttribute('aria-hidden', 'true')
  document.body.append(svg)
  let dispose: (() => void) | undefined
  let file: Blob
  try {
    dispose = render(() => <Art items={items} />, svg)
    file = await boardImage(svg, 'svg')
  } finally {
    dispose?.()
    svg.remove()
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not embed the drawing.'))
    reader.readAsDataURL(file)
  })
}

function readonlyNotes(page: Page) {
  const fragment = noteTemplate(page.notes).content
  const doc = fragment.ownerDocument
  for (const link of fragment.querySelectorAll('a')) {
    const href = link.getAttribute('href')
    const view = drawings.find((mode) => href === '#view/' + mode)
    if (view && page[view].length) link.setAttribute('href', '#' + view)
    else if (!href || href.startsWith('#')) link.replaceWith(...link.childNodes)
    else {
      link.target = '_blank'
      link.rel = 'noreferrer noopener nofollow'
    }
  }
  for (const preview of fragment.querySelectorAll('[data-olla-board]')) {
    const view = drawings.find((mode) => mode === preview.getAttribute('data-olla-board'))
    if (!view || !page[view].length) {
      preview.remove()
      continue
    }
    const jump = doc.createElement('a')
    jump.setAttribute('href', '#' + view)
    jump.className = 'jump'
    jump.textContent = 'View ' + view + ' ↓'
    preview.replaceWith(jump)
  }
  for (const item of fragment.querySelectorAll('li[data-type="taskItem"]')) {
    const box = doc.createElement('input')
    box.type = 'checkbox'
    box.disabled = true
    box.defaultChecked = item.getAttribute('data-checked') === 'true'
    box.setAttribute('aria-label', box.defaultChecked ? 'Completed' : 'To do')
    item.prepend(box)
  }
  return fragment
}

export async function pageHtml(page: Page): Promise<Blob> {
  const title = page.title.trim() || 'Untitled'
  // Construct the file in a detached document. No user-provided text is
  // interpolated into markup, styles or SVG source.
  const doc = document.implementation.createHTMLDocument()
  doc.documentElement.lang = 'en'
  doc.head.innerHTML = `<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<meta http-equiv="x-dns-prefetch-control" content="off">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">`
  doc.title = title + ' · Olla'
  const favicon = doc.createElement('link')
  favicon.rel = 'icon'
  favicon.href = icon
  const style = doc.createElement('style')
  style.textContent = styles + '\n.brand::before { background-image: url("' + icon + '") }'
  doc.head.append(favicon, style)

  const header = doc.createElement('header')
  header.id = 'top'
  const brand = doc.createElement('span')
  brand.className = 'brand'
  brand.textContent = 'olla'
  const nav = doc.createElement('nav')
  nav.setAttribute('aria-label', 'Sections')
  header.append(brand)
  const main = doc.createElement('main')
  const heading = doc.createElement('h1')
  heading.textContent = title
  heading.dir = 'auto'
  main.append(heading)
  doc.body.append(header, main)

  function section(view: keyof typeof names) {
    const anchor = doc.createElement('a')
    anchor.setAttribute('href', '#' + view)
    anchor.textContent = names[view]
    nav.append(anchor)
    const block = doc.createElement(view === 'notes' ? 'article' : 'section')
    block.id = view
    block.setAttribute('aria-label', names[view])
    main.append(block)
    return block
  }

  const notes = readonlyNotes(page)
  if (notes.textContent?.trim() || notes.querySelector('hr,input')) section('notes').append(notes)

  for (const view of drawings) {
    const board = page[view]
    if (!board.length) continue
    const block = section(view)
    const caption = doc.createElement('div')
    caption.className = 'caption'
    const label = doc.createElement('h2')
    label.textContent = names[view]
    const top = doc.createElement('a')
    top.setAttribute('href', '#top')
    top.textContent = 'Back to top ↑'
    caption.append(label, top)
    const image = doc.createElement('img')
    image.alt = names[view] + ' — ' + title
    image.src = await drawingImage(board)
    block.append(caption, image)
  }
  if (nav.childElementCount > 1) header.append(nav)
  return new Blob(['<!doctype html>\n', doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' })
}
