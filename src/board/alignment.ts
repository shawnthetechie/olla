import { bounds, isLink } from '../geometry'
import type { Board, Box, Point } from '../model'

export type Axis = 'x' | 'y'
export type Position = 'start' | 'center' | 'end' | 'distribute'
type Unit = { box: Box; ids: string[] }
const length = (axis: Axis) => (axis === 'x' ? 'w' : 'h')

// A selected group is a single unit. Bound arrows follow their shapes through
// the regular connector resolver and don't distort the selection's bounds.
export function units(items: Board): Unit[] {
  const groups = new Map<string, Board>()
  for (const b of items) {
    if (isLink(b) && (b.start || b.end)) continue
    const key = b.group ? 'group:' + b.group : 'item:' + b.id
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(b)
  }
  return Array.from(groups.values(), (members) => ({ box: bounds(members), ids: members.map((b) => b.id) }))
}

export function arrange(board: Board, selection: Unit[], axis: Axis, position: Position): Board {
  const count = selection.length
  if (count < (position === 'distribute' ? 3 : 2)) return board
  const all = bounds(selection.map((item) => item.box)),
    size = length(axis)
  const shifts = new Map<string, number>()
  if (position === 'distribute') {
    const sorted = [...selection].sort((a, b) => a.box[axis] - b.box[axis])
    const first = sorted[0].box,
      last = sorted[count - 1].box
    const total = sorted.reduce((n, b) => n + b.box[size], 0)
    const gap = (last[axis] + last[size] - first[axis] - total) / (count - 1)
    let cursor = first[axis]
    for (const { box, ids } of sorted) {
      // Preserve order even when the outside items are too close to fit all of the others.
      const delta = cursor - box[axis]
      for (const id of ids) shifts.set(id, delta)
      cursor += box[size] + Math.max(0, gap)
    }
  } else {
    const factor = position === 'start' ? 0 : position === 'end' ? 1 : 0.5
    for (const { box, ids } of selection) {
      const delta = all[axis] - box[axis] + factor * (all[size] - box[size])
      for (const id of ids) shifts.set(id, delta)
    }
  }
  let changed = false
  const result = board.map((b) => {
    const shift = shifts.get(b.id)
    if (!shift || Math.abs(shift) < 1e-7) return b
    changed = true
    return { ...b, [axis]: b[axis] + shift }
  })
  return changed ? result : board
}

type Anchor = { at: number; from: number; to: number }
export type Guide = Anchor & { axis: Axis }
function anchors(b: Box, axis: Axis) {
  const other = axis === 'x' ? 'y' : 'x'
  return [0, 0.5, 1].map((factor) => ({
    at: b[axis] + factor * b[length(axis)],
    from: b[other],
    to: b[other] + b[length(other)],
  }))
}

// Build sorted alignment stops once per drag. Each pointer event needs at
// most six binary searches, independent of the number of ink samples.
function index(items: Board, axis: Axis) {
  return items.flatMap((item) => anchors(item, axis)).sort((a, b) => a.at - b.at)
}
function closest(stops: Anchor[], moving: Box, axis: Axis, threshold: number) {
  let best: Anchor | undefined,
    delta = Infinity
  for (const p of anchors(moving, axis)) {
    let left = 0,
      right = stops.length
    while (left < right) {
      const mid = (left + right) >>> 1
      if (stops[mid].at < p.at) left = mid + 1
      else right = mid
    }
    for (const i of [left - 1, left]) {
      const target = stops[i]
      if (!target) continue
      const offset = target.at - p.at
      if (Math.abs(offset) <= threshold && Math.abs(offset) < Math.abs(delta)) {
        best = target
        delta = offset
      }
    }
  }
  return { best, delta: best ? delta : 0 }
}
export function prepareGuides(board: Board, ids: Set<string>) {
  const mobile = board.filter((b) => ids.has(b.id) && !isLink(b))
  if (!mobile.length || mobile.every((b) => b.kind === 'pen')) return
  const original = bounds(mobile)
  const fixed = board.filter((b) => !ids.has(b.id) && !isLink(b) && b.kind !== 'pen')
  if (!fixed.length) return
  const x = index(fixed, 'x'),
    y = index(fixed, 'y')
  return (offset: Point, threshold: number) => {
    const moving = { ...original, x: original.x + offset.x, y: original.y + offset.y }
    const horizontal = closest(x, moving, 'x', threshold),
      vertical = closest(y, moving, 'y', threshold)
    const guides: Guide[] = []
    const dx = offset.x + horizontal.delta,
      dy = offset.y + vertical.delta
    const add = (best: Anchor | undefined, axis: Axis, from: number, len: number) => {
      if (best)
        guides.push({ axis, at: best.at, from: Math.min(from, best.from), to: Math.max(from + len, best.to) })
    }
    add(horizontal.best, 'x', original.y + dy, original.h)
    add(vertical.best, 'y', original.x + dx, original.w)
    return { dx, dy, guides }
  }
}
