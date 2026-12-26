// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Board, Item } from '../src/model'
import {
  anchor,
  bounds,
  contains,
  copyItems,
  duplicate,
  move,
  normalize,
  overlaps,
  pathRounded,
  pen,
  remove,
  resolveBoard,
  route,
  snap,
} from '../src/geometry'

const left: Item = { id: 'left', kind: 'rect', color: 'blue', x: -40, y: 10, w: 60, h: 40 }
const right: Item = { ...left, id: 'right', kind: 'ellipse', x: 120, y: 70 }
const edge: Item = {
  id: 'edge',
  kind: 'arrow',
  color: 'ink',
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  route: 'elbow',
  start: { id: left.id, side: 'right' },
  end: { id: right.id, side: 'left' },
}
const board: Board = [edge, left, right]

describe('selection geometry', () => {
  it('normalizes reverse drags and includes touching edges in the selection', () => {
    const box = normalize({ x: 20, y: 50, w: -60, h: -40 })
    expect(box).toEqual({ x: -40, y: 10, w: 60, h: 40 })
    expect(contains(box, { x: 20, y: 50 })).toBe(true)
    expect(overlaps(box, { x: 20, y: 50, w: 0, h: 12 })).toBe(true)
    expect(overlaps(box, right)).toBe(false)
  })
  it('includes negative connector extents and handles empty boards', () => {
    expect(bounds([])).toEqual({ x: 0, y: 0, w: 0, h: 0 })
    expect(bounds([left, { x: 150, y: 40, w: -210, h: -60 }])).toEqual({ x: -60, y: -20, w: 210, h: 70 })
  })
  it('stores freehand points relative to their bounding box without changing stroke order', () => {
    expect(
      pen([
        { x: 8, y: 10 },
        { x: -4, y: 5 },
        { x: 3, y: -9 },
      ]),
    ).toEqual({
      x: -4,
      y: -9,
      w: 12,
      h: 19,
      points: [
        [12, 19],
        [0, 14],
        [7, 0],
      ],
    })
    expect(pen([{ x: 9, y: 8 }])).toEqual({ x: 9, y: 8, w: 0, h: 0, points: [[0, 0]] })
  })
})

describe('connector geometry', () => {
  it('snaps to the topmost eligible shape, skips the other endpoint and ignores text', () => {
    const upper = { ...left, id: 'upper' }
    const items: Board = [left, upper, { ...left, id: 'title', kind: 'text' }]
    const at = { x: 23, y: 30 }
    expect(snap(items, at, 3)).toEqual({ point: { x: 20, y: 30 }, binding: { id: 'upper', side: 'right' } })
    expect(snap(items, at, 3, 'upper').binding?.id).toBe(left.id)
    expect(snap(items, at, 2).binding).toBeUndefined()
    expect(snap(items, { x: -10, y: 18 }, 1).point).toEqual(anchor(upper, 'top'))
  })
  it('resolves bindings regardless of draw order and follows independently moving shapes', () => {
    expect(resolveBoard(board)[0]).toMatchObject({ x: 20, y: 30, w: 100, h: 60 })
    const moved = move(board, new Set([left.id]), -10, 25)
    expect(resolveBoard(moved)[0]).toMatchObject({ x: 10, y: 55, w: 110, h: 35 })
    expect(moved[2]).toBe(right)
    expect(left.x).toBe(-40)
  })
  it('moves only the free endpoint of a partially bound connector', () => {
    const half = { ...edge, x: 20, y: 30, w: 100, h: 60, end: undefined }
    const moved = move([half, left], new Set([edge.id]), 5, -8)
    expect(resolveBoard(moved)[0]).toMatchObject({ x: 20, y: 30, w: 105, h: 52 })
    expect(move(board, new Set([edge.id]), 10, 10)[0]).toBe(edge)
  })
  it('orients the arrowhead and label using the last segment or curve tangent', () => {
    const elbow = route({ ...edge, x: 0, y: 0, w: 80, h: 60, end: { id: right.id, side: 'top' } })
    expect(elbow).toMatchObject({ angle: 90, label: { x: 80, y: 0 }, z: { x: 80, y: 60 } })
    const curve = route({ ...edge, route: 'curve', w: 100 })
    expect(curve.label).toEqual({ x: 50, y: -13 })
    expect(curve.angle).toBeGreaterThan(0)
    expect(curve.angle).toBeLessThan(90)
  })
  it('avoids invalid SVG coordinates on short or coincident segments', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]
    expect(pathRounded(points, 12, true)).not.toMatch(/NaN|Infinity/)
    expect(route(edge).d).not.toMatch(/NaN|Infinity/)
    expect(points).toHaveLength(3)
  })
})

describe('editing connected shapes', () => {
  it('copies internal connectors automatically and remaps group and binding IDs on paste', () => {
    const grouped = board.map((b) => ({ ...b, group: 'g' }))
    const selection = copyItems(grouped, new Set([left.id, right.id]))
    const [copy, a, b] = duplicate(selection, 10, 12)
    expect(copy.start?.id).toBe(a.id)
    expect(copy.end?.id).toBe(b.id)
    expect(a.id).not.toBe(left.id)
    expect(a.group).toBe(b.group)
    expect(a.group).not.toBe('g')
    expect(resolveBoard([copy, a, b])[0]).toMatchObject({ x: 30, y: 42, w: 100, h: 60 })
  })
  it('detaches omitted shapes while preserving resolved endpoints when a connector is copied alone', () => {
    const [copy] = duplicate(copyItems(board, new Set([edge.id])), 0, 0)
    expect(copy).toMatchObject({ start: undefined, end: undefined, x: 20, y: 30, w: 100, h: 60 })
    expect(copyItems(board, new Set([left.id]))).toEqual([left])
  })
  it('deletes incident connectors without removing unrelated shapes', () => {
    expect(remove(board, new Set([left.id]))).toEqual([right])
    expect(remove(board, new Set([right.id]))).toEqual([left])
    expect(remove(board, new Set([edge.id]))).toEqual([left, right])
  })
})
