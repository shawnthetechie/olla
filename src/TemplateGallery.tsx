import { ArrowRight } from 'lucide-solid'
import { For } from 'solid-js'
import Art from './board/Art'
import { bounds, resolveBoard } from './geometry'
import type { Mode, Page } from './model'
import { templates } from './templates'
import './templates.css'

export default function TemplateGallery(props: { onPick: (page: Page, mode: Mode) => void }) {
  return (
    <div class="template-gallery">
      <p>Choose a page with editable notes, a sketch and a diagram.</p>
      <div class="template-grid">
        <For each={templates}>
          {(template) => {
            const page = template.create()
            const items = page[template.mode]
            const { x, y, w, h } = bounds(resolveBoard(items))
            const pad = 38
            return (
              <button
                type="button"
                aria-label={template.title}
                class="template-card"
                onClick={() => props.onPick(page, template.mode)}
              >
                <svg
                  class="template-preview"
                  viewBox={[x - pad, y - pad, w + 2 * pad, h + 2 * pad].join(' ')}
                  aria-hidden="true"
                >
                  <Art items={items} />
                </svg>
                <span class="template-detail">
                  <span>
                    <strong>{template.title}</strong>
                    <small>{template.description}</small>
                  </span>
                  <ArrowRight size={17} aria-hidden="true" />
                </span>
              </button>
            )
          }}
        </For>
      </div>
    </div>
  )
}
