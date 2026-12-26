import type { Board } from '../model'
import { createSignal } from 'solid-js'

export function makeHistory(initial: Board, onChange: (board: Board) => void) {
  const [items, setItems] = createSignal(initial)
  const [canUndo, setCanUndo] = createSignal(false)
  const [canRedo, setCanRedo] = createSignal(false)
  const past: Board[] = [],
    future: Board[] = []
  let saved = initial
  function finish(next: Board) {
    setItems(next)
    saved = next
    setCanUndo(past.length > 0)
    setCanRedo(future.length > 0)
    onChange(next)
  }
  function commit(next: Board = items()) {
    if (saved === next) return
    past.push(saved)
    if (past.length > 100) past.shift()
    future.length = 0
    finish(next)
  }
  function step(back: boolean) {
    const next = (back ? past : future).pop()
    if (!next) return
    ;(back ? future : past).push(saved)
    finish(next)
  }
  return {
    items,
    preview: setItems,
    commit,
    revert: () => setItems(saved),
    canUndo,
    canRedo,
    undo: () => step(true),
    redo: () => step(false),
  }
}
export type History = ReturnType<typeof makeHistory>
