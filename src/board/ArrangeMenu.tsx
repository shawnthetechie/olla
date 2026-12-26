import { For } from 'solid-js'
import {
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
} from 'lucide-solid'
import type { Axis, Position } from './alignment'

const entries = [
  ['x', 'start', 'Align left', AlignStartVertical],
  ['x', 'center', 'Center horizontally', AlignCenterVertical],
  ['x', 'end', 'Align right', AlignEndVertical],
  ['x', 'distribute', 'Space horizontally', AlignHorizontalDistributeCenter],
  ['y', 'start', 'Align top', AlignStartHorizontal],
  ['y', 'center', 'Center vertically', AlignCenterHorizontal],
  ['y', 'end', 'Align bottom', AlignEndHorizontal],
  ['y', 'distribute', 'Space vertically', AlignVerticalDistributeCenter],
] as const

export default function ArrangeMenu(props: { count: number; apply: (axis: Axis, pos: Position) => void }) {
  return (
    <div class="popup arrange-menu" aria-label="Align and distribute">
      <For each={entries}>
        {([axis, pos, label, Icon]) => (
          <button
            title={label}
            aria-label={label}
            disabled={pos === 'distribute' && props.count < 3}
            onClick={() => props.apply(axis, pos)}
          >
            <Icon size={18} />
          </button>
        )}
      </For>
    </div>
  )
}
