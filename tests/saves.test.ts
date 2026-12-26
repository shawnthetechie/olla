import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { repository, autosave, type Repository, type Snapshot } from '../src/storage'
import { makeHistory } from '../src/board/history'
import type { Item, Workspace } from '../src/model'

const workspace = (name: string): Workspace => ({ schema: 1, name, pages: [], folders: [] })
function repo(save: Repository['save']): Repository {
  return { mode: 'local', email: undefined, list: vi.fn(), load: vi.fn(), save }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
it('coalesces edits during writes and advances the revision exactly once per acknowledgement', async () => {
  let resolve: (rev: number) => void = () => {}
  const save = vi.fn(
    (_: Snapshot) =>
      new Promise<number>((accept) => {
        resolve = accept
      }),
  )
  const queue = autosave(repo(save), 3)
  queue.queue(workspace('A'))
  const flushed = queue.flush()
  queue.queue(workspace('B'))
  queue.queue(workspace('C'))
  await vi.advanceTimersByTimeAsync(500)
  expect(save).toHaveBeenCalledTimes(1)
  resolve(4)
  await vi.advanceTimersByTimeAsync(1)
  expect(save).toHaveBeenLastCalledWith({ revision: 4, workspace: workspace('C') })
  resolve(5)
  await flushed
  expect(queue.status()).toBe('saved')
  expect(queue.revision()).toBe(5)
})
it('retries the newest version after a failed save and preserves the last known revision', async () => {
  const save = vi
    .fn<Repository['save']>()
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(9)
  const queue = autosave(repo(save), 8)
  queue.queue(workspace('first edit'))
  await queue.flush()
  expect(queue.status()).toBe('error')
  queue.queue(workspace('next edit'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(save).toHaveBeenCalledTimes(1)
  await queue.flush()
  expect(save).toHaveBeenLastCalledWith({ revision: 8, workspace: workspace('next edit') })
  expect(queue.status()).toBe('saved')
})
it('keeps pointer previews transient and cuts off redo when a user branches', () => {
  const onChange = vi.fn()
  const h = makeHistory([], onChange)
  const shape: Item = { kind: 'rect', color: 'blue', id: 'unique', x: 30, y: 40, w: 50, h: 60 }
  h.preview([shape])
  h.revert()
  expect(onChange).not.toHaveBeenCalled()
  expect(h.items()).toEqual([])
  h.preview([shape])
  h.commit()
  h.undo()
  expect(h.canRedo()).toBe(true)
  h.commit([{ ...shape, x: 500 }])
  expect(h.canRedo()).toBe(false)
  expect(h.items()[0].x).toBe(500)
})

it('refuses to overwrite a replacement with the same revision in tab storage', async () => {
  let raw = JSON.stringify({ revision: 3, workspace: workspace('First') })
  vi.stubGlobal('sessionStorage', {
    getItem: () => raw,
    setItem: (_key: string, value: string) => {
      raw = value
    },
  })
  const tab = repository({ mode: 'temporary', user: null, guests: 'off' })
  await tab.load()
  expect(await tab.save({ revision: 3, workspace: workspace('Second') })).toBe(4)
  raw = JSON.stringify({ revision: 4, workspace: workspace('Other') })
  await expect(tab.save({ revision: 4, workspace: workspace('Stale') })).rejects.toMatchObject({
    status: 409,
  })
  expect(JSON.parse(raw).workspace.name).toBe('Other')
  expect((await tab.load()).revision).toBe(4)
  expect(await tab.save({ revision: 4, workspace: workspace('Updated') })).toBe(5)
})
