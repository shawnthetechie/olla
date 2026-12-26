import type { Board, Box, Item, Point, Side } from './model'

export const uid = () => crypto.randomUUID()
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max))
export const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
export const isLink = (b: Item) => b.kind === 'arrow' || b.kind === 'line'
export const isShape = (b: Item) => !isLink(b) && b.kind !== 'pen' && b.kind !== 'text'
export const sides: Side[] = ['left', 'top', 'right', 'bottom']
export const vector: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
}
export const anchor = (b: Box, s: Side): Point => ({
  x: b.x + (b.w * (1 + vector[s].x)) / 2,
  y: b.y + (b.h * (1 + vector[s].y)) / 2,
})
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export function snap(board: Board, p: Point, r = 16, skip?: string) {
  for (let i = board.length - 1; i >= 0; i--) {
    const b = board[i]
    if (b.id === skip || !isShape(b)) continue
    const side = sides.reduce((a, s) => (dist(p, anchor(b, a)) < dist(p, anchor(b, s)) ? a : s))
    const target = anchor(b, side)
    if (dist(target, p) <= r || contains(b, p)) return { point: target, binding: { id: b.id, side } }
  }
  return { point: p, binding: undefined }
}
export function resolve(b: Item, byId: Map<string, Item>): Item {
  if (!b.start && !b.end) return b
  const from = b.start && byId.get(b.start.id)
  const to = b.end && byId.get(b.end.id)
  const { x, y } = from && b.start ? anchor(from, b.start.side) : b
  const end = to && b.end ? anchor(to, b.end.side) : { x: b.x + b.w, y: b.y + b.h }
  return { ...b, x, y, w: end.x - x, h: end.y - y }
}
export function resolveBoard(board: Board) {
  const map = new Map(board.map((b) => [b.id, b]))
  return board.map((b) => resolve(b, map))
}
export const normalize = ({ x, y, w, h }: Box) => ({
  x: Math.min(x, x + w),
  y: Math.min(y, y + h),
  w: Math.abs(w),
  h: Math.abs(h),
})
export const contains = (b: Box, p: Point) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h
export const overlaps = (a: Box, b: Box) =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y
export function bounds(boxes: Box[]): Box {
  if (!boxes.length) return { x: 0, y: 0, w: 0, h: 0 }
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const b of boxes) {
    x = Math.min(x, b.x, b.x + b.w)
    y = Math.min(y, b.y, b.y + b.h)
    right = Math.max(right, b.x, b.x + b.w)
    bottom = Math.max(bottom, b.y, b.y + b.h)
  }
  return { x, y, w: right - x, h: bottom - y }
}
export function pen(points: Point[]): Box & Pick<Item, 'points'> {
  const box = bounds(points.map((p) => ({ ...p, w: 0, h: 0 })))
  return { ...box, points: points.map((p) => [p.x - box.x, p.y - box.y]) }
}
export function pathRounded(points: Point[], radius = 12, closed = false) {
  const cmd = (a: Point) => a.x + ' ' + a.y
  const toward = (a: Point, b: Point) => {
    const t = Math.min(0.5, radius / (dist(a, b) || 1))
    return cmd({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  }
  if (closed)
    points = [
      center({
        x: points[0].x,
        y: points[0].y,
        w: points.at(-1)!.x - points[0].x,
        h: points.at(-1)!.y - points[0].y,
      }),
      ...points,
    ]
  if (closed) points.push(points[0])
  return (
    points
      .map((p, i) =>
        i === 0
          ? 'M' + cmd(p)
          : i === points.length - 1
            ? 'L' + cmd(p)
            : 'L' + toward(p, points[i - 1]) + ' Q' + cmd(p) + ' ' + toward(p, points[i + 1]),
      )
      .join(' ') + (closed ? 'Z' : '')
  )
}
export function route(b: Item) {
  const a = { x: b.x, y: b.y },
    z = { x: a.x + b.w, y: a.y + b.h },
    m = center(b)
  const horizontal = (s?: Side) => s === 'left' || s === 'right'
  const points = [a]
  if (b.route === 'elbow' && Math.abs(b.w) > 1 && Math.abs(b.h) > 1) {
    const first = b.start ? horizontal(b.start.side) : Math.abs(b.w) >= Math.abs(b.h)
    const last = b.end ? horizontal(b.end.side) : first
    if (first !== last) points.push(first ? { x: z.x, y: a.y } : { x: a.x, y: z.y })
    else if (first) points.push({ x: m.x, y: a.y }, { x: m.x, y: z.y })
    else points.push({ x: a.x, y: m.y }, { x: z.x, y: m.y })
  }
  points.push(z)
  const curve = b.route === 'curve'
  const c = { x: m.x + b.h * 0.26, y: m.y - b.w * 0.26 }
  const prev = curve ? c : points[points.length - 2]
  const angle = (Math.atan2(z.y - prev.y, z.x - prev.x) * 180) / Math.PI
  const d = curve
    ? 'M' + a.x + ' ' + a.y + ' Q' + c.x + ' ' + c.y + ' ' + z.x + ' ' + z.y
    : pathRounded(points)
  const label = points.length === 3 ? points[1] : curve ? { x: (m.x + c.x) / 2, y: (m.y + c.y) / 2 } : m
  return { d, angle, z, label }
}
export function move(board: Board, ids: Set<string>, dx: number, dy: number): Board {
  return board.map((b) => {
    if (!ids.has(b.id)) return b
    if (isLink(b) && (b.start || b.end)) {
      const moveStart = !b.start || ids.has(b.start.id)
      const moveEnd = !b.end || ids.has(b.end.id)
      if (!moveStart && !moveEnd) return b
      const delta = Number(moveEnd) - Number(moveStart)
      return {
        ...b,
        x: b.x + (moveStart ? dx : 0),
        y: b.y + (moveStart ? dy : 0),
        w: b.w + dx * delta,
        h: b.h + dy * delta,
      }
    }
    return { ...b, x: b.x + dx, y: b.y + dy }
  })
}
export function remove(board: Board, ids: Set<string>) {
  return board.filter(
    (b) => !ids.has(b.id) && !(b.start && ids.has(b.start.id)) && !(b.end && ids.has(b.end.id)),
  )
}
export function copyItems(board: Board, ids: Set<string>) {
  return resolveBoard(board).filter(
    (b) => ids.has(b.id) || (b.start && b.end && ids.has(b.start.id) && ids.has(b.end.id)),
  )
}
export function duplicate(items: Board, dx = 24, dy = 24): Board {
  const keys = new Map<string, string>()
  for (const b of items) {
    keys.set(b.id, uid())
    if (b.group) keys.set(b.group, uid())
  }
  const link = (ref: Item['start']) =>
    ref && keys.has(ref.id) ? { id: keys.get(ref.id)!, side: ref.side } : undefined
  return items.map((b) => ({
    ...b,
    x: b.x + dx,
    y: b.y + dy,
    id: keys.get(b.id)!,
    group: b.group && keys.get(b.group),
    start: link(b.start),
    end: link(b.end),
  }))
}
