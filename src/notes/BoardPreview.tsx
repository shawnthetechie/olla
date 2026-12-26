import { Node } from '@tiptap/core'
import { ArrowUpRight, PencilLine, Workflow } from 'lucide-solid'
import { createMemo, Show } from 'solid-js'
import { render } from 'solid-js/web'
import Art from '../board/Art'
import { bounds, resolveBoard } from '../geometry'
import type { Board } from '../model'

type View = 'diagram' | 'sketch'
export type BoardProps = {
  diagram?: Board
  sketch?: Board
  onMode: (mode: View) => void
}

function Preview(props: BoardProps & { mode: View }) {
  const empty: Board = []
  // A page title or note edit can update props without changing this board.
  const board = createMemo(() => props[props.mode] ?? empty)
  const viewBox = createMemo(() => {
    const { x, y, w, h } = bounds(resolveBoard(board()))
    const pad = Math.max(24, Math.max(w, h) * 0.05)
    const width = Math.max(360, w + pad * 2)
    const height = Math.max(140, h + pad * 2)
    return [x + (w - width) / 2, y + (h - height) / 2, width, height].join(' ')
  })
  return (
    <button type="button" aria-label={'Open ' + props.mode} onClick={() => props.onMode(props.mode)}>
      <span class="notes-preview-title">
        {props.mode === 'diagram' ? <Workflow size={16} /> : <PencilLine size={16} />}
        {props.mode === 'diagram' ? 'Diagram' : 'Sketch'}
        <span>
          Open <ArrowUpRight size={15} />
        </span>
      </span>
      <Show when={board().length}>
        <svg viewBox={viewBox()} aria-hidden="true">
          <Art items={board()} />
        </svg>
      </Show>
    </button>
  )
}

// Store only the view name. The editor owns the node's lifetime and the
// current page owns the drawing, including any changes made in another tab.
export function boardPreview(props: BoardProps) {
  return Node.create({
    name: 'boardPreview',
    group: 'block',
    atom: true,
    addAttributes() {
      return { mode: { default: 'diagram', parseHTML: (el) => el.dataset.ollaBoard } }
    },
    parseHTML() {
      return [{ tag: 'div[data-olla-board="diagram"]' }, { tag: 'div[data-olla-board="sketch"]' }]
    },
    renderHTML({ node }) {
      return ['div', { 'data-olla-board': node.attrs.mode }]
    },
    addNodeView() {
      return ({ node }) => {
        const mode: View = node.attrs.mode
        const dom = document.createElement('div')
        dom.contentEditable = 'false'
        dom.dataset.ollaBoard = mode
        dom.className = 'notes-preview'
        const dispose = render(
          () => <Preview mode={mode} diagram={props.diagram} sketch={props.sketch} onMode={props.onMode} />,
          dom,
        )
        return { dom, destroy: dispose, stopEvent: () => true, ignoreMutation: () => true }
      }
    },
  })
}
