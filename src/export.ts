import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'
import caveat from '@fontsource/caveat/files/caveat-latin-600-normal.woff2?url'
import interLicense from '@fontsource-variable/inter/LICENSE?raw'
import caveatLicense from '@fontsource/caveat/LICENSE?raw'

export function download(blob: Blob, name: string): void {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name.replace(/[\\/:*?"<>|]/g, '-')
  document.body.append(link)
  link.click()
  link.remove()
  // Give the browser time to start reading the download.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

const ns = 'http://www.w3.org/2000/svg'

async function fontData(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Could not load the export font. Please try again.')
  const file = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

async function embedFonts(root: SVGSVGElement) {
  const fonts = [
    { family: 'Inter Variable', weight: '100 900', url: inter, license: interLicense },
    { family: 'Caveat', weight: '600', url: caveat, license: caveatLicense },
  ].filter(({ family }) => root.querySelector(`text[font-family^="${family}"]`))
  if (!fonts.length) return

  const style = document.createElementNS(ns, 'style')
  const metadata = document.createElementNS(ns, 'metadata')
  const rules = await Promise.all(
    fonts.map(
      async ({ family, weight, url }) =>
        `@font-face{font-family:"${family}";font-weight:${weight};src:url("${await fontData(url)}") format("woff2")}`,
    ),
  )
  style.textContent = rules.join('\n')
  metadata.textContent = fonts.map((font) => font.license).join('\n')
  root.prepend(metadata, style)
}

async function renderPng(blob: Blob, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not create a PNG. Try exporting as SVG.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (png) => (png ? resolve(png) : reject(new Error('Could not encode PNG. Try exporting as SVG.'))),
        'image/png',
      )
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function boardImage(svg: SVGSVGElement, format: 'png' | 'svg'): Promise<Blob> {
  await document.fonts.ready
  const art = svg.querySelector<SVGGElement>('g[data-art]')
  if (!art?.childElementCount) throw new Error('Add something to the canvas before exporting.')

  // getBBox uses the artwork's local coordinates, independent of the viewport's pan and zoom.
  const box = art.getBBox()
  const padding = 32
  const x = Math.floor(box.x) - padding
  const y = Math.floor(box.y) - padding
  const w = Math.ceil(box.x + box.width) - x + padding
  const h = Math.ceil(box.y + box.height) - y + padding
  if (!Number.isFinite(w + h)) throw new Error('This board extends beyond the supported export area.')

  // Limit bitmap memory on mobile. The SVG viewBox always preserves the full drawing.
  const scale = format === 'png' ? Math.min(2, 4096 / Math.max(w, h)) : Math.min(1, 8192 / Math.max(w, h))
  const width = Math.max(1, Math.round(w * scale))
  const height = Math.max(1, Math.round(h * scale))
  const root = document.createElementNS(ns, 'svg')
  root.setAttribute('viewBox', [x, y, w, h].join(' '))
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  const background = document.createElementNS(ns, 'rect')
  background.setAttribute('x', String(x))
  background.setAttribute('y', String(y))
  background.setAttribute('width', String(w))
  background.setAttribute('height', String(h))
  background.setAttribute('fill', 'white')
  const copy = art.cloneNode(true) as SVGGElement
  copy.removeAttribute('transform')
  copy
    .querySelectorAll('path[stroke="transparent"], rect[fill="transparent"][stroke="none"]')
    .forEach((element) => element.remove())
  root.append(background, copy)
  await embedFonts(root)
  const blob = new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' })
  return format === 'svg' ? blob : renderPng(blob, width, height)
}
