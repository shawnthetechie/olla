import { describe, it, expect } from 'vitest'
import { prepareGuides, units, arrange } from '../src/board/alignment'
import { resolveBoard } from '../src/geometry'
import type { Item } from '../src/model'

function item(id: string, x: number, y: number, w = 40): Item {
  return { id, kind: 'rect', color: 'ink', w, h: 36, x, y }
}
describe('snap guides', () => {
  it('matches different edges and centres while allowing precision outside the threshold', () => {
    const selected = item('a', 0, 5)
    const next = item('b', 140, 65)
    const snap = prepareGuides([selected, next], new Set(['a']))!
    const near = snap({ x: 97, y: 63 }, 5)
    expect([near.dx, near.dy]).toEqual([100, 60])
    expect(near.guides).toEqual([
      { axis: 'x', at: 140, from: 65, to: 101 },
      { axis: 'y', at: 65, from: 100, to: 180 },
    ])
    expect(snap({ x: 94, y: 50 }, 5)).toEqual({ dx: 94, dy: 50, guides: [] })
    expect(snap({ x: 97, y: 63 }, 2).guides).toHaveLength(0)
  })
  it('ignores strokes and selected objects as targets', () => {
    const shape = item('a', 0, 0)
    expect(prepareGuides([shape, { ...item('b', 5, 5), kind: 'pen' }], new Set(['a']))).toBeUndefined()
    expect(prepareGuides([shape, item('b', 10, 14)], new Set(['a', 'b']))).toBeUndefined()
  })
})

describe('arranging selections', () => {
  it('moves groups intact and leaves connector geometry bound', () => {
    const a = { ...item('a', 0, 20), group: 'one' }
    const b = { ...item('b', 20, 30), group: 'one' }
    const link: Item = {
      ...item('link', 99, 150),
      kind: 'arrow',
      start: { id: 'b', side: 'right' },
      end: { id: 'c', side: 'left' },
    }
    const board = [a, b, item('c', 204, -40), link, item('untouched', 75, -13)]
    const selected = units(board.slice(0, 4))
    expect(selected).toHaveLength(2)
    const moved = arrange(board, selected, 'y', 'start')
    expect(moved.map((b) => b.y)).toEqual([-40, -30, -40, 150, -13])
    expect(moved[3]).toBe(link)
    expect(moved[4]).toBe(board[4])
    expect(resolveBoard(moved)[3]).toMatchObject({ x: 60, y: -12, w: 144, h: -10 })
  })
  it('uses equal gaps for different widths without reordering the layers', () => {
    const board = [item('left', 0, 0, 20), item('right', 200, -10, 20), item('middle', 50, 5, 60)]
    const after = arrange(board, units(board), 'x', 'distribute')
    expect(after.map((b) => b.x)).toEqual([0, 200, 80])
    expect(arrange(after, units(after), 'x', 'distribute')).toBe(after)
  })
  it('spaces overlapping objects, respects reverse lines and no-ops on one group', () => {
    const board = [item('one', 10, 20), item('two', 18, 20), item('three', 25, 20)]
    expect(arrange(board, units(board), 'x', 'distribute').map((b) => b.x)).toEqual([10, 50, 90])
    const reversed: Item = { ...item('line', 200, 0), kind: 'line', w: -20 }
    expect(arrange([board[0], reversed], units([board[0], reversed]), 'x', 'start')[1].x).toEqual(30)
    expect(arrange(board, units(board.slice(0, 1)), 'y', 'end')).toBe(board)
  })
})
