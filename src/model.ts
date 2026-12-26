export type Mode = 'notes' | 'sketch' | 'diagram'
export type Point = { x: number; y: number }
export type Box = Point & { w: number; h: number }
export type Color =
  'ink' | 'blue' | 'violet' | 'green' | 'orange' | 'red' | 'yellow' | 'gray' | 'pink' | 'white'
export type Kind =
  'rect' | 'ellipse' | 'diamond' | 'pill' | 'text' | 'sticky' | 'pen' | 'arrow' | 'line' | 'database'
export type Side = 'left' | 'right' | 'top' | 'bottom'
export type Item = Box & {
  id: string
  kind: Kind
  color: Color
  text?: string
  size?: number
  stroke?: number
  fill?: boolean
  dashed?: boolean
  angle?: number
  group?: string
  icon?:
    | 'sparkles'
    | 'mail'
    | 'user'
    | 'home'
    | 'check'
    | 'rocket'
    | 'layout'
    | 'users'
    | 'flag'
    | 'play'
    | 'lock'
    | 'globe'
    | 'login'
    | 'file'
    | 'wand'
    | 'send'
    | 'heart'
  hand?: boolean
  align?: 'left' | 'center'
  // Pen coordinates relative to x,y. Lines/arrows run from (x,y) to (x+w,y+h).
  points?: [number, number][]
  start?: { id: string; side: Side }
  end?: { id: string; side: Side }
  route?: 'straight' | 'elbow' | 'curve'
  labelAt?: number
}
export type Board = Item[]
export type Page = {
  id: string
  title: string
  icon: 'flow' | 'note' | 'sketch' | 'map' | 'rocket' | 'book' | 'idea' | 'flag' | 'layout' | 'users'
  folder?: string
  favorite?: boolean
  trash?: number
  updated: number
  notes: string
  sketch: Board
  diagram: Board
}
export type Folder = { id: string; title: string }
export type Workspace = { schema: 1; name: string; pages: Page[]; folders: Folder[] }
