import { createSignal } from 'solid-js'
import type { Workspace } from './model'
import { parseWorkspace } from './validation'

export type Mode = 'local' | 'accounts' | 'browser' | 'temporary'
export type Session = {
  mode: Mode
  guests: 'off' | 'browser' | 'temporary'
  user: { email: string } | null
  accountStorage?: 'browser' | 'temporary'
  registration?: 'open' | 'invite' | 'closed'
}
export type Version = { revision: number; updatedAt: number }
export type Snapshot = { revision: number; workspace: Workspace | null }

export const storageDescription = {
  local: 'Saved to the local Olla database on this computer.',
  accounts: 'Saved to your account on this Olla server.',
  browser: 'Saved in this browser only. Clearing site data removes your work.',
  temporary: 'Saved in this tab only. Export your work before closing it.',
}
export const storageName = {
  local: 'Local workspace',
  accounts: 'My account',
  browser: 'This browser',
  temporary: 'Temporary session',
}
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}
export async function api<T>(path: string, body?: unknown, email?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (email) headers['X-Olla-User'] = email
  if (body) headers['Content-Type'] = 'application/json'
  const json = body ? JSON.stringify(body) : undefined
  const res = await fetch('/api/' + path, {
    method: !body ? 'GET' : path === 'workspace' ? 'PUT' : 'POST',
    headers,
    body: json,
    cache: 'no-store',
    keepalive: !!json && json.length < 15000,
  })
  if (!res.ok) {
    const info = await res.json().catch(() => ({}))
    const fallback =
      res.status === 409
        ? 'Workspace changed in another tab. Export your edits before reloading.'
        : res.status === 401
          ? 'Your session changed. Export your edits before signing in again.'
          : 'Olla could not reach your workspace.'
    throw new ApiError(
      path === 'workspace'
        ? [409, 401].includes(res.status)
          ? fallback
          : info.error || fallback
        : info.error || fallback,
      res.status,
    )
  }
  return res.status === 204 ? (undefined as T) : res.json()
}
const storageKey = 'olla.workspace.v1'
function snapshot(input: Snapshot) {
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) throw Error('Invalid workspace revision.')
  return {
    revision: input.revision,
    workspace: input.workspace === null ? null : parseWorkspace(input.workspace),
  }
}
export function repository(session: Session) {
  const email = session.user?.email
  const mode = email && session.accountStorage ? session.accountStorage : session.mode
  const key =
    storageKey +
    (import.meta.env.MODE === 'pages' ? '.' + location.pathname.replace(/index\.html$/, '') : '') +
    (email ? '.' + email : '')
  const storage = mode === 'browser' ? localStorage : mode === 'temporary' ? sessionStorage : null
  // Compare the exact value loaded or acknowledged by this tab. Checking for
  // conflicts no longer parses every pen sample on every autosave.
  let known: { raw: string | null; revision: number } | undefined
  function loadStored() {
    const raw = storage!.getItem(key)
    const value = snapshot(raw === null ? { revision: 0, workspace: null } : JSON.parse(raw))
    known = { raw, revision: value.revision }
    return value
  }
  return {
    mode,
    email,
    async load(revision?: number) {
      if (storage) return loadStored()
      return snapshot(
        await api<Snapshot>(revision === undefined ? 'workspace' : 'history/' + revision, undefined, email),
      )
    },
    async list() {
      return (await api<{ versions: Version[] }>('history', undefined, email)).versions
    },
    async save(data: Snapshot) {
      if (!storage) return (await api<{ revision: number }>('workspace', data, email)).revision
      function write() {
        if (!known) loadStored()
        if (known?.revision !== data.revision || known.raw !== storage!.getItem(key))
          throw new ApiError('Another tab has newer changes. Export your edits before reloading.', 409)
        const revision = data.revision + 1
        try {
          const raw = JSON.stringify({ ...data, revision })
          storage!.setItem(key, raw)
          known = { raw, revision }
        } catch {
          throw Error('Browser storage is full or unavailable. Export your edits before closing.')
        }
        return revision
      }
      return mode === 'browser' && navigator.locks ? navigator.locks.request(key, write) : write()
    },
  }
}
export type Repository = ReturnType<typeof repository>

// Only one write at a time. Edits made in flight coalesce into the next revision.
export function autosave(repo: Repository, revision: number) {
  const [status, setStatus] = createSignal<'saved' | 'saving' | 'error'>('saved')
  const [error, setError] = createSignal('')
  let next: Workspace | undefined, inflight: Promise<void> | undefined, timer: number | undefined
  async function drain() {
    while (next) {
      const workspace: Workspace = next
      next = undefined
      try {
        revision = await repo.save({ revision, workspace })
      } catch (e) {
        next ??= workspace
        setError(e instanceof Error ? e.message : 'Save failed. Export your work before closing.')
        setStatus('error')
        return
      }
    }
    setStatus('saved')
  }
  async function flush() {
    clearTimeout(timer)
    if (inflight) return inflight
    if (!next) return
    setStatus('saving')
    inflight = drain().finally(() => {
      inflight = undefined
    })
    return inflight
  }
  function queue(w: Workspace) {
    next = w
    clearTimeout(timer)
    if (status() === 'error') return
    setStatus('saving')
    timer = window.setTimeout(flush, repo.mode === 'temporary' || repo.mode === 'browser' ? 100 : 360)
  }
  return { queue, flush, status, error, revision: () => revision }
}
