import { offlineStatus } from './offline'
import {
  For,
  Show,
  Suspense,
  batch,
  createEffect,
  createMemo,
  createSignal,
  lazy,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js'
import { Dynamic } from 'solid-js/web'
import {
  ArrowUpFromLine,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CloudCheck,
  AlertTriangle,
  Copy,
  Download,
  Ellipsis,
  FileCode,
  FileDown,
  FileInput,
  Globe,
  FileImage,
  FileText,
  Flag,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  History,
  Hourglass,
  Keyboard,
  LayoutGrid,
  Lightbulb,
  PanelsTopLeft,
  LockKeyhole,
  MonitorOff,
  LogOut,
  Map as MapIcon,
  Menu,
  PanelLeft,
  PenLine,
  Plus,
  Rocket,
  Search,
  Settings,
  SquarePen,
  Star,
  Trash2,
  Upload,
  Users,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-solid'
import { blank } from './examples'
import { Logo } from './Logo'
import { AccountAction } from './Account'
import {
  api,
  autosave,
  storageDescription,
  storageName,
  type Repository,
  type Snapshot,
  type Version,
} from './storage'
import { makeHistory, type History as BoardHistory } from './board/history'
import Canvas from './board/Canvas'
import { boardImage, download } from './export'
import { parseWorkspace } from './validation'
import { uid, duplicate as cloneBoard } from './geometry'
import type { Folder as FolderData, Page, Workspace, Mode } from './model'
const TemplateGallery = lazy(() => import('./TemplateGallery'))
const Notes = lazy(() => import('./Notes'))
const pageIcons: Record<Page['icon'], LucideIcon> = {
  flow: Workflow,
  note: FileText,
  sketch: PenLine,
  map: MapIcon,
  rocket: Rocket,
  book: BookOpen,
  idea: Lightbulb,
  flag: Flag,
  layout: LayoutGrid,
  users: Users,
}
const modes = [
  ['notes', FileText, 'Notes'],
  ['sketch', PenLine, 'Sketch'],
  ['diagram', Workflow, 'Diagram'],
] as const
const editable = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input,textarea,select,[contenteditable]')
function PageIcon(props: { icon: Page['icon'] }) {
  return <Dynamic component={pageIcons[props.icon]} class={'page-icon pi-' + props.icon} size={17} />
}
type Panel =
  | 'search'
  | 'new'
  | 'page'
  | 'history'
  | 'trash'
  | 'settings'
  | 'templates'
  | 'password'
  | 'sessions'
  | 'export'
  | 'help'
  | 'folder'
  | 'import'
  | 'restore'
  | 'delete'
function Modal(props: { wide?: boolean; title: string; onClose: () => void; children: JSX.Element }) {
  let el!: HTMLDialogElement
  onMount(() => {
    el.showModal()
    el.querySelector<HTMLInputElement>('input:not([type=file])')?.focus()
  })
  onCleanup(() => el.close())
  return (
    <dialog
      class="modal"
      classList={{ 'modal-wide': !!props.wide }}
      aria-label={props.title}
      ref={el}
      onCancel={props.onClose}
      onClick={(e) => {
        if (e.target === el) props.onClose()
      }}
    >
      <section>
        <div class="dialog-title">
          <h2>{props.title}</h2>
          <button class="icon" aria-label="Close" onClick={props.onClose}>
            <X size={18} />
          </button>
        </div>
        {props.children}
      </section>
    </dialog>
  )
}
function initialMode(p?: Page): Mode {
  return p?.icon === 'flow' ? 'diagram' : p?.icon === 'sketch' ? 'sketch' : 'notes'
}

export default function WorkspaceView(props: { repo: Repository; data: Snapshot; guest: boolean }) {
  const { repo } = props
  const save = autosave(repo, props.data.revision)
  const [ws, setWs] = createSignal<Workspace>(props.data.workspace!)
  const visible = createMemo(() => ws().pages.filter((p) => !p.trash))
  const activeById = createMemo(() => new Map(visible().map((p) => [p.id, p])))
  // Index the sidebar in one pass regardless of the number of folders.
  const filed = createMemo(() => {
    const index = new Map<string | undefined, string[]>()
    for (const page of visible()) {
      let group = index.get(page.folder)
      if (!group) index.set(page.folder, (group = []))
      group.push(page.id)
    }
    return index
  })
  const saveNotice = () =>
    save.status() === 'error'
      ? 'Unsaved changes. ' + save.error()
      : save.status() === 'saving'
        ? 'Saving…'
        : storageDescription[repo.mode]
  const trash = () => ws().pages.filter((p) => p.trash)
  const savedView = 'olla.view.' + repo.mode + '.' + (repo.email ?? 'guest')
  function lastView() {
    try {
      return JSON.parse(sessionStorage.getItem(savedView) || '{}')
    } catch {
      return {}
    }
  }
  const preferred = lastView()
  const first =
    visible().find((p) => p.id === preferred?.id) ??
    visible().find((p) => p.id === 'onboarding') ??
    visible()[0]
  const [active, setActive] = createSignal(first?.id ?? '')
  const [mode, setMode] = createSignal<Mode>(
    first?.id === preferred?.id && modes.some((m) => m[0] === preferred.mode)
      ? preferred.mode
      : initialMode(first),
  )
  const current = createMemo(() => activeById().get(active()))
  const folderName = (id?: string) => ws().folders.find((f) => f.id === id)?.title ?? ws().name
  const [collapsed, setCollapsed] = createSignal(['engineering'])
  const [mobile, setMobile] = createSignal(matchMedia('(max-width: 850px)').matches)
  const [sidebar, setSidebar] = createSignal(!mobile())
  const [menu, setMenu] = createSignal(false)
  const [panel, setPanel] = createSignal<Panel>()
  const [message, setMessage] = createSignal('')
  const [editingFolder, setEditingFolder] = createSignal<FolderData>()
  const [target, setTarget] = createSignal<Page>()
  const [name, setName] = createSignal('')
  const [folder, setFolder] = createSignal('')
  const [icon, setIcon] = createSignal<Page['icon']>('note')
  const [startMode, setStartMode] = createSignal<Mode>('notes')
  const [query, setQuery] = createSignal('')
  const [versions, setVersions] = createSignal<Version[]>([])
  const [pending, setPending] = createSignal<Workspace>()
  const [toast, setToast] = createSignal('')
  const [transferred, setTransferred] = createSignal<{ target: string; ids: string[] }>()
  const [generation, setGeneration] = createSignal(0)
  const [searchIndex, setSearchIndex] = createSignal(0)
  let toastTimer: number, upload!: HTMLInputElement, pageUpload!: HTMLInputElement
  const [exporting, setExporting] = createSignal(false)
  const histories = new Map<string, BoardHistory>()
  const cameras = new Map<string, { x: number; y: number; z: number }>()
  const viewModes = new Map<string, Mode>()
  const canHistory = repo.mode === 'local' || repo.mode === 'accounts'
  function inform(msg: string) {
    setToast(msg)
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => setToast(''), 3000)
  }
  function change(data: Workspace) {
    setWs(data)
    save.queue(data)
  }
  function patch(id: string, data: Partial<Page>) {
    change({
      ...ws(),
      pages: ws().pages.map((p) => (p.id === id ? { ...p, ...data, updated: Date.now() } : p)),
    })
  }
  function show(which?: Panel) {
    setMessage('')
    setMenu(false)
    setPanel(which)
    if (mobile() && which) setSidebar(false)
    if (which === 'settings') setName(ws().name)
    if (which === 'search') {
      setQuery('')
      setSearchIndex(0)
    }
    if (which === 'history') loadHistory()
  }
  function go(id: string, view?: Mode) {
    const page = activeById().get(id)
    if (!page) return
    viewModes.set(active(), mode())
    batch(() => {
      setActive(id)
      setMode(view ?? viewModes.get(id) ?? initialMode(page))
      if (page.folder) setCollapsed((prev) => prev.filter((x) => x !== page.folder))
      if (mobile()) setSidebar(false)
      show()
    })
  }
  createEffect(() => {
    document.title = (current()?.title || ws().name) + ' · Olla'
  })
  createEffect(() => {
    try {
      sessionStorage.setItem(savedView, JSON.stringify({ id: active(), mode: mode() }))
    } catch {
      /* Browser storage can be disabled for server workspaces. */
    }
  })
  function editPage(p?: Page, parent?: string) {
    setTarget(p)
    setName(p?.title ?? '')
    setFolder(p?.folder ?? parent ?? '')
    setIcon(p?.icon ?? 'note')
    setStartMode('notes')
    show(p ? 'page' : 'new')
  }
  function editFolder(f?: FolderData) {
    setEditingFolder(f)
    setName(f?.title ?? '')
    show('folder')
  }
  function fromTemplate(template: Page, view: Mode) {
    const page = { ...template, folder: folder() || undefined, title: name().trim() || template.title }
    change({ ...ws(), pages: [...ws().pages, page] })
    go(page.id, view)
    inform('Created ' + page.title)
  }
  function submitPage() {
    const data = { title: name().trim() || 'Untitled', icon: icon(), folder: folder() || undefined }
    const p = target()
    if (p) {
      patch(p.id, data)
      show()
    } else {
      const page = blank(data.title, data.icon, data.folder)
      change({ ...ws(), pages: [...ws().pages, page] })
      go(page.id, startMode())
    }
  }
  function submitFolder(remove = false) {
    const f = editingFolder()
    const title = name().trim() || 'New folder'
    const folders = f
      ? ws().folders.flatMap((entry) => (entry.id !== f.id ? [entry] : remove ? [] : [{ id: f.id, title }]))
      : [...ws().folders, { id: uid(), title }]
    const pages =
      f && remove ? ws().pages.map((p) => (p.folder === f.id ? { ...p, folder: undefined } : p)) : ws().pages
    change({ ...ws(), folders, pages })
    show()
  }
  function favorite(p: Page) {
    patch(p.id, { favorite: !p.favorite })
    setMenu(false)
  }
  function duplicate(p: Page) {
    const copy = {
      ...p,
      title: p.title.slice(0, 173) + ' copy',
      id: uid(),
      updated: Date.now(),
      favorite: false,
    }
    change({ ...ws(), pages: [...ws().pages, copy] })
    go(copy.id, mode())
  }
  function discard(p: Page) {
    batch(() => {
      patch(p.id, { trash: Date.now() })
      if (active() === p.id) {
        if (visible().length) go(visible()[0].id)
        else setActive('')
      }
      show()
    })
    inform('Moved to trash')
  }
  function clearPage(id: string) {
    for (const prefix of ['sketch', 'diagram']) {
      histories.delete(prefix + id)
      cameras.delete(prefix + id)
    }
    viewModes.delete(id)
  }
  function erase() {
    const id = target()!.id
    clearPage(id)
    change({ ...ws(), pages: ws().pages.filter((p) => p.id !== id) })
    show('trash')
  }
  function historyFor(p: Page, m: 'sketch' | 'diagram') {
    const key = m + p.id
    if (!histories.has(key))
      histories.set(
        key,
        makeHistory(p[m], (board) => patch(p.id, { [m]: board })),
      )
    return histories.get(key)!
  }
  function transfer(from: Page, view: 'diagram' | 'sketch', selection: Page['sketch']) {
    const target = view === 'diagram' ? 'sketch' : 'diagram'
    const history = historyFor(from, target)
    const existing = history.items()
    const copies = cloneBoard(selection, 0, 0)
    history.commit([...existing, ...copies])
    setTransferred({ target: target + from.id, ids: copies.map((b) => b.id) })
    setMode(target)
    inform('Copied to ' + target)
  }
  function report(e: unknown) {
    setMessage(e instanceof Error ? e.message : 'Couldn’t complete that. Please try again.')
  }
  async function loadHistory() {
    setVersions([])
    try {
      await save.flush()
      setVersions(await repo.list())
    } catch (e) {
      report(e)
    }
  }
  async function restore(revision: number) {
    try {
      const data = await repo.load(revision)
      if (data.workspace) {
        setPending(data.workspace)
        show('restore')
      }
    } catch (e) {
      report(e)
    }
  }
  function replace() {
    const data = pending()!
    batch(() => {
      histories.clear()
      viewModes.clear()
      cameras.clear()
      setGeneration((g) => g + 1)
      change(data)
      const page = visible().find((p) => p.id === active()) ?? visible()[0]
      setActive(page?.id ?? '')
      setMode(initialMode(page))
      setPending(undefined)
      show()
    })
    inform('Workspace restored')
  }
  async function importData(file?: File) {
    if (!file) return
    upload.value = ''
    try {
      if (file.size > 32 * 1024 * 1024) throw Error('Select a workspace backup up to 32 MiB.')
      const data = parseWorkspace(JSON.parse(await file.text()))
      setPending(data)
      show('import')
    } catch {
      setMessage('Choose a valid Olla workspace backup up to 32 MiB.')
    }
  }
  function backup() {
    download(new Blob([JSON.stringify(ws())], { type: 'application/json' }), ws().name + '.olla.json')
  }
  async function image(format: 'svg' | 'png') {
    try {
      const svg = document.querySelector<SVGSVGElement>('.stage:not([hidden]) .paper')!
      download(await boardImage(svg, format), current()!.title + '-' + mode() + '.' + format)
      show()
    } catch (e) {
      report(e)
    }
  }
  async function downloadPage(format: 'html' | 'json') {
    const p = current()
    if (!p || exporting()) return
    setExporting(true)
    setMessage('')
    try {
      if (format === 'html') {
        const { pageHtml } = await import('./pageHtml')
        download(await pageHtml(p), p.title + '.html')
      } else {
        const { exportPage } = await import('./pageFile')
        download(exportPage(p), p.title + '.olla-page.json')
      }
      if (panel() === 'export') show()
    } catch (e) {
      report(e)
    } finally {
      setExporting(false)
    }
  }
  async function addPage(file?: File) {
    if (!file) return
    pageUpload.value = ''
    const parent = panel() === 'new' ? folder() || undefined : undefined
    const title = panel() === 'new' ? name().trim() : ''
    try {
      if (file.size > 32 * 1024 * 1024) throw Error('Choose an Olla page up to 32 MiB.')
      const { importPage } = await import('./pageFile')
      const p = importPage(JSON.parse(await file.text()), parent)
      if (title) p.title = title
      change({ ...ws(), pages: [...ws().pages, p] })
      go(p.id)
      inform('Imported ' + p.title)
    } catch (e) {
      if (e instanceof SyntaxError) setMessage('This file is not valid JSON. Choose an editable Olla page.')
      else report(e)
    }
  }
  function exportNotes() {
    const template = document.createElement('template')
    template.innerHTML = current()!.notes
    template.content.querySelectorAll('p,h1,h2,h3,blockquote,pre').forEach((p) => p.append('\n'))
    template.content
      .querySelectorAll('li')
      .forEach((li) =>
        li.prepend(li.dataset.checked === 'true' ? '[x] ' : li.dataset.checked === 'false' ? '[ ] ' : '• '),
      )
    const text = current()!.title + '\n\n' + template.content.textContent
    download(new Blob([text], { type: 'text/plain' }), current()!.title + '.txt')
    show()
  }
  async function flushBeforeLogout() {
    await save.flush()
    if (save.status() !== 'saved') throw Error('Resolve unsaved changes before signing out.')
  }
  async function logout() {
    try {
      await flushBeforeLogout()
      if (repo.email) await api('logout', {}, repo.email)
      sessionStorage.removeItem('olla.guest')
      location.reload()
    } catch (e) {
      report(e)
    }
  }
  // Reuse plain text for unmodified pages as a query is typed. A template
  // decodes entities without loading pasted web resources into the document.
  const searchable = new WeakMap<Page, Record<Mode, string>>()
  function indexedText(page: Page) {
    const existing = searchable.get(page)
    if (existing) return existing
    const template = document.createElement('template')
    template.innerHTML = page.notes
    for (const block of template.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,br,pre')) block.after(' ')
    const labels = (mode: 'diagram' | 'sketch') =>
      page[mode]
        .map((b) => b.text)
        .filter(Boolean)
        .join('\n')
        .toLowerCase()
    const result = {
      notes: (template.content.textContent ?? '').replace(/\s+/g, ' ').toLowerCase(),
      diagram: labels('diagram'),
      sketch: labels('sketch'),
    }
    searchable.set(page, result)
    return result
  }
  const searchResults = createMemo(() => {
    if (panel() !== 'search') return []
    const q = query().toLowerCase().trim()
    return visible().flatMap((p) => {
      if (!q || p.title.toLowerCase().includes(q)) return [{ p, view: viewModes.get(p.id) ?? initialMode(p) }]
      const index = indexedText(p)
      return modes.filter(([key]) => index[key].includes(q)).map(([view]) => ({ p, view }))
    })
  })
  function searchKeys(e: KeyboardEvent) {
    const n = searchResults().length
    if (!n) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setSearchIndex((i) => (i + n + (e.key === 'ArrowDown' ? 1 : -1)) % n)
      document.querySelector('.search-list .chosen')?.scrollIntoView({ block: 'nearest' })
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const r = searchResults()[searchIndex()]
      if (r) go(r.p.id, r.view)
    }
  }
  function keys(e: KeyboardEvent) {
    if (e.key === 'Escape' && !panel()) {
      setMenu(false)
      if (mobile()) setSidebar(false)
    }
    if (editable(e.target) || panel()) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      show('search')
    } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
      e.preventDefault()
      setSidebar(!sidebar())
    } else if (e.altKey && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) {
      e.preventDefault()
      setMode(modes[Number(e.code.slice(-1)) - 1][0])
    } else if (e.key === '?') show('help')
  }
  onMount(() => {
    const media = matchMedia('(max-width: 850px)')
    const resize = () => {
      setMobile(media.matches)
      setSidebar(!media.matches)
    }
    const away = () => {
      if (document.hidden) save.flush()
    }
    const before = (e: BeforeUnloadEvent) => {
      if (save.status() !== 'saved') {
        save.flush()
        e.preventDefault()
        e.returnValue = true
      }
    }
    media.addEventListener('change', resize)
    window.addEventListener('keydown', keys)
    window.addEventListener('beforeunload', before)
    document.addEventListener('visibilitychange', away)
    const warm = window.setTimeout(() => Notes.preload().catch(() => {}), 450)
    onCleanup(() => {
      media.removeEventListener('change', resize)
      window.removeEventListener('keydown', keys)
      window.removeEventListener('beforeunload', before)
      document.removeEventListener('visibilitychange', away)
      clearTimeout(warm)
      clearTimeout(toastTimer)
    })
  })
  function PageRow(row: { id: string; indented?: boolean }) {
    const page = createMemo(() => activeById().get(row.id))
    return (
      <div class="side-row" classList={{ nested: row.indented, active: active() === row.id }}>
        <button class="side-main" title={page()?.title} onClick={() => go(row.id)}>
          <PageIcon icon={page()?.icon ?? 'note'} />
          <span>{page()?.title}</span>
        </button>
        <button class="row-action" aria-label={'Edit ' + page()?.title} onClick={() => editPage(page())}>
          <Ellipsis size={15} />
        </button>
      </div>
    )
  }
  function PageContent() {
    const p = current()!
    const [seen, setSeen] = createSignal<Mode[]>([mode()])
    createEffect(() => {
      const m = mode()
      setSeen((prev) => (prev.includes(m) ? prev : [...prev, m]))
    })
    return (
      <For each={seen()}>
        {(m) => (
          <div class="stage" classList={{ 'notes-stage': m === 'notes' }} hidden={mode() !== m}>
            {m === 'notes' ? (
              <Suspense fallback={<div class="loading">Opening notes…</div>}>
                <Notes
                  diagram={current()?.diagram}
                  sketch={current()?.sketch}
                  currentId={p.id}
                  initial={p.notes}
                  title={current()?.title ?? ''}
                  onMode={setMode}
                  onPage={(id) => go(id, 'notes')}
                  pages={visible()}
                  onTitle={(title) => patch(p.id, { title: title || 'Untitled' })}
                  onChange={(notes) => patch(p.id, { notes })}
                />
              </Suspense>
            ) : (
              <Canvas
                incoming={transferred()?.target === m + p.id ? transferred()?.ids : undefined}
                onReceived={() => setTransferred(undefined)}
                onTransfer={(items) => transfer(p, m, items)}
                sketch={m === 'sketch'}
                active={mode() === m}
                state={historyFor(p, m)}
                onHelp={() => show('help')}
                camera={cameras.get(m + p.id)}
                onCamera={(c) => cameras.set(m + p.id, c)}
              />
            )}
          </div>
        )}
      </For>
    )
  }
  return (
    <main
      class="app"
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('.page-menu')) setMenu(false)
      }}
    >
      <Show when={sidebar()}>
        <Show when={mobile()}>
          <button class="shade" aria-label="Close sidebar" onClick={() => setSidebar(false)} />
        </Show>
        <aside>
          <div class="brand-row">
            <Logo />
            <button
              class="icon"
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              onClick={() => setSidebar(false)}
            >
              <PanelLeft size={18} />
            </button>
          </div>
          <div class="quick">
            <button class="new-page" onClick={() => editPage()}>
              <Plus size={18} />
              New page
            </button>
            <button onClick={() => show('search')}>
              <Search size={17} />
              Search<kbd>{/Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
            </button>
            <button
              onPointerEnter={() => TemplateGallery.preload().catch(() => {})}
              onClick={() => {
                setName('')
                setFolder('')
                show('templates')
              }}
            >
              <PanelsTopLeft size={17} />
              Templates
            </button>
          </div>
          <nav aria-label="Pages">
            <Show when={visible().some((p) => p.favorite)}>
              <div class="section-name">Favorites</div>
              <For
                each={visible()
                  .filter((p) => p.favorite)
                  .map((p) => p.id)}
              >
                {(id) => <PageRow id={id} />}
              </For>
            </Show>
            <div class="section-name">
              Workspace
              <button class="icon" title="New folder" aria-label="New folder" onClick={() => editFolder()}>
                <FolderPlus size={16} />
              </button>
            </div>
            <For each={ws().folders}>
              {(f) => {
                const expanded = () => !collapsed().includes(f.id)
                return (
                  <>
                    <div class="side-row folder-row">
                      <button
                        class="side-main"
                        aria-expanded={expanded()}
                        onClick={() =>
                          setCollapsed((prev) =>
                            expanded() ? [...prev, f.id] : prev.filter((v) => v !== f.id),
                          )
                        }
                      >
                        <Dynamic component={expanded() ? ChevronDown : ChevronRight} size={14} />
                        <Dynamic component={expanded() ? FolderOpen : Folder} size={17} />
                        <span>{f.title}</span>
                      </button>
                      <button class="row-action" aria-label={'Edit ' + f.title} onClick={() => editFolder(f)}>
                        <Ellipsis size={15} />
                      </button>
                      <button
                        class="row-action"
                        aria-label={'Add page to ' + f.title}
                        onClick={() => editPage(undefined, f.id)}
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                    <Show when={expanded()}>
                      <For each={filed().get(f.id)}>{(id) => <PageRow indented id={id} />}</For>
                    </Show>
                  </>
                )
              }}
            </For>
            <For each={filed().get(undefined)}>{(id) => <PageRow id={id} />}</For>
          </nav>
          <div class="side-bottom">
            <button onClick={() => show('trash')}>
              <Trash2 size={17} />
              Trash
            </button>
            <button onClick={() => show('settings')}>
              <Settings size={17} />
              Settings
            </button>
            <button class="workspace-info" onClick={() => show('settings')}>
              <span class="avatar">{(repo.email || ws().name).slice(0, 1).toUpperCase()}</span>
              <span>
                <strong>{ws().name}</strong>
                <small>{repo.email || storageName[repo.mode]}</small>
              </span>
              <ChevronsUpDown size={15} />
            </button>
          </div>
        </aside>
      </Show>
      <div class="studio">
        <header class="topbar">
          <Show when={!sidebar() || mobile()}>
            <button class="icon" aria-label="Open sidebar" onClick={() => setSidebar(true)}>
              <Dynamic component={mobile() ? Menu : PanelLeft} size={19} />
            </button>
          </Show>
          <Show when={current()}>
            {(p) => (
              <>
                <button class="crumb" onClick={() => show('search')}>
                  <Folder size={16} />
                  <span>{folderName(p().folder)}</span>
                </button>
                <ChevronRight class="crumb-arrow" size={14} />
                <button class="page-title" title="Edit page" onClick={() => editPage(p())}>
                  {p().title}
                </button>
                <button
                  aria-label={p().favorite ? 'Remove from favorites' : 'Add to favorites'}
                  class="icon fav"
                  onClick={() => favorite(p())}
                >
                  <Star
                    size={17}
                    color={p().favorite ? '#e9a52d' : undefined}
                    fill={p().favorite ? '#ffcb57' : 'none'}
                  />
                </button>
              </>
            )}
          </Show>
          <div class="space" />
          <button
            class="icon save-icon"
            aria-label={saveNotice()}
            title={saveNotice()}
            onClick={() => show('settings')}
          >
            <Show when={repo.mode === 'temporary'}>
              <span class="temp-warning">Tab only</span>
            </Show>
            <Dynamic
              component={
                save.status() === 'error'
                  ? AlertTriangle
                  : repo.mode === 'temporary'
                    ? Hourglass
                    : repo.mode === 'browser'
                      ? HardDrive
                      : CloudCheck
              }
              size={18}
              opacity={save.status() === 'saving' ? 0.52 : 1}
            />
          </button>
          <span class="top-rule" />
          <Show when={current()}>
            {(p) => (
              <>
                <button class="primary share" onClick={() => show('export')}>
                  <ArrowUpFromLine size={16} />
                  <span>Export</span>
                </button>
                <div class="page-menu">
                  <button class="icon" aria-label="Page options" onClick={() => setMenu(!menu())}>
                    <Ellipsis size={20} />
                  </button>
                  <Show when={menu()}>
                    <div class="popup menu">
                      <button onClick={() => editPage(p())}>
                        <SquarePen size={16} />
                        Page details
                      </button>
                      <button onClick={() => favorite(p())}>
                        <Star size={16} />
                        {p().favorite ? 'Remove from favorites' : 'Add to favorites'}
                      </button>
                      <button onClick={() => duplicate(p())}>
                        <Copy size={16} />
                        Duplicate page
                      </button>
                      <Show when={canHistory}>
                        <button onClick={() => show('history')}>
                          <History size={16} />
                          Workspace history
                        </button>
                      </Show>
                      <button onClick={() => show('help')}>
                        <Keyboard size={16} />
                        Keyboard shortcuts
                      </button>
                      <button class="danger" onClick={() => discard(p())}>
                        <Trash2 size={16} />
                        Move to trash
                      </button>
                    </div>
                  </Show>
                </div>
              </>
            )}
          </Show>
        </header>
        <Show when={save.status() === 'error'}>
          <div class="save-error" role="alert">
            {save.error()} <button onClick={backup}>Export backup</button>
            <button onClick={() => save.flush()}>Retry</button>
          </div>
        </Show>
        <div class="surface">
          <Show
            when={current()}
            fallback={
              <div class="empty">
                <Logo />
                <h2>Your workspace is empty</h2>
                <button class="primary" onClick={() => editPage()}>
                  New page
                </button>
                <button class="link" onClick={() => show('trash')}>
                  Open trash
                </button>
              </div>
            }
          >
            <div class="tabs float" role="tablist" aria-label="Page views">
              <For each={modes}>
                {([key, Icon, label]) => (
                  <button
                    role="tab"
                    aria-selected={mode() === key}
                    onClick={() => {
                      setMode(key)
                      setMenu(false)
                    }}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                )}
              </For>
            </div>
            <Show when={active() + ':' + generation()} keyed>
              {(_key) => <PageContent />}
            </Show>
          </Show>
        </div>
      </div>
      <input
        type="file"
        hidden
        ref={upload}
        aria-label="Import workspace backup"
        accept=".json"
        onChange={(e) => importData(e.currentTarget.files?.[0])}
      />
      <input
        type="file"
        hidden
        ref={pageUpload}
        accept=".json"
        aria-label="Import editable page"
        onChange={(e) => addPage(e.currentTarget.files?.[0])}
      />
      <Show when={toast()}>
        <div role="status" class="toast">
          {toast()}
        </div>
      </Show>
      <Show when={panel()} keyed>
        {(type) => (
          <Modal
            wide={type === 'templates'}
            title={
              {
                new: 'New page',
                page: 'Page details',
                folder: editingFolder() ? 'Edit folder' : 'New folder',
                search: 'Search workspace',
                history: 'Workspace history',
                trash: 'Trash',
                settings: 'Workspace settings',
                templates: 'Start from a template',
                password: 'Change password',
                sessions: 'Sign out everywhere?',
                help: 'Keyboard shortcuts',
                export: 'Export',
                restore: 'Restore this version?',
                import: 'Import workspace?',
                delete: 'Delete this page?',
              }[type]
            }
            onClose={() => show()}
          >
            <Show when={message()}>
              <p role="alert" class="error">
                {message()}
              </p>
            </Show>
            {type === 'templates' && (
              <Suspense fallback={<p>Opening templates…</p>}>
                <TemplateGallery onPick={fromTemplate} />
              </Suspense>
            )}
            {(type === 'password' || type === 'sessions') && repo.email && (
              <AccountAction
                email={repo.email}
                password={type === 'password'}
                flush={flushBeforeLogout}
                back={() => show('settings')}
              />
            )}
            {(type === 'new' || type === 'page') && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submitPage()
                }}
              >
                <label>
                  Page title
                  <input
                    maxLength={180}
                    placeholder="Untitled"
                    value={name()}
                    onInput={(e) => setName(e.currentTarget.value)}
                  />
                </label>
                {type === 'new' ? (
                  <div class="choices">
                    <For each={modes}>
                      {([id, Icon, label]) => (
                        <button
                          type="button"
                          classList={{ chosen: startMode() === id }}
                          onClick={() => {
                            setStartMode(id)
                            setIcon(id === 'notes' ? 'note' : id === 'sketch' ? 'sketch' : 'flow')
                          }}
                        >
                          <Icon size={17} />
                          {label}
                        </button>
                      )}
                    </For>
                  </div>
                ) : (
                  <div class="choices icons">
                    <For each={Object.keys(pageIcons) as Page['icon'][]}>
                      {(id) => (
                        <button
                          type="button"
                          aria-label={id}
                          classList={{ chosen: icon() === id }}
                          onClick={() => setIcon(id)}
                        >
                          <PageIcon icon={id} />
                        </button>
                      )}
                    </For>
                  </div>
                )}
                <label>
                  Folder
                  <select value={folder()} onChange={(e) => setFolder(e.currentTarget.value)}>
                    <option value="">No folder</option>
                    <For each={ws().folders}>{(f) => <option value={f.id}>{f.title}</option>}</For>
                  </select>
                </label>
                <div class="actions">
                  {type === 'new' && (
                    <div class="pick-template">
                      <button type="button" class="link" onClick={() => show('templates')}>
                        <PanelsTopLeft size={16} />
                        Use a template
                      </button>
                      <button type="button" class="link" onClick={() => pageUpload.click()}>
                        <FileInput size={16} />
                        Import page
                      </button>
                    </div>
                  )}
                  {type === 'page' && (
                    <button class="danger" type="button" onClick={() => discard(target()!)}>
                      Move to trash
                    </button>
                  )}
                  <button class="primary">{type === 'new' ? 'Create page' : 'Save changes'}</button>
                </div>
              </form>
            )}
            {type === 'folder' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  submitFolder()
                }}
              >
                <label>
                  Folder name
                  <input
                    maxLength={90}
                    value={name()}
                    onInput={(e) => setName(e.currentTarget.value)}
                    placeholder="New folder"
                  />
                </label>
                {editingFolder() && <p>Removing a folder keeps its pages in your workspace.</p>}
                <div class="actions">
                  {editingFolder() && (
                    <button class="danger" type="button" onClick={() => submitFolder(true)}>
                      Remove folder
                    </button>
                  )}
                  <button class="primary">{editingFolder() ? 'Save changes' : 'Create folder'}</button>
                </div>
              </form>
            )}
            {type === 'search' && (
              <>
                <input
                  type="search"
                  aria-label="Search"
                  placeholder="Find a page, note or shape…"
                  onInput={(e) => {
                    setQuery(e.currentTarget.value)
                    setSearchIndex(0)
                  }}
                  onKeyDown={searchKeys}
                />
                <div class="list search-list">
                  <For each={searchResults()} fallback={<p>No matches</p>}>
                    {(result, i) => (
                      <button
                        classList={{ chosen: searchIndex() === i() }}
                        onClick={() => go(result.p.id, result.view)}
                      >
                        <PageIcon icon={result.p.icon} />
                        <span>{result.p.title}</span>
                        <small>{result.view}</small>
                      </button>
                    )}
                  </For>
                </div>
              </>
            )}
            {type === 'export' && (
              <div class="list export-list">
                <p>{current()?.title}</p>
                <button onClick={() => downloadPage('html')} disabled={exporting()}>
                  <Globe size={18} />
                  Offline web page<small>.html</small>
                </button>
                <button onClick={() => downloadPage('json')} disabled={exporting()}>
                  <FileDown size={18} />
                  Editable Olla page<small>.olla-page.json</small>
                </button>
                <p>
                  Both include this page’s notes, sketch and diagram. Import an editable copy from New page.
                </p>
                <hr />
                {mode() !== 'notes' && (
                  <>
                    <button onClick={() => image('png')}>
                      <FileImage size={18} />
                      PNG image
                      <Download size={16} />
                    </button>
                    <button onClick={() => image('svg')}>
                      <FileCode size={18} />
                      SVG vector
                      <Download size={16} />
                    </button>
                  </>
                )}
                <button onClick={exportNotes}>
                  <FileText size={18} />
                  Notes as plain text
                  <Download size={16} />
                </button>
                <hr />
                <button onClick={backup}>
                  <HardDrive size={18} />
                  Full workspace backup<small>.olla.json</small>
                </button>
                <p>Includes all pages, folders and trash. Import a backup in Settings.</p>
              </div>
            )}
            {type === 'settings' && (
              <>
                <form
                  class="form-row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    change({ ...ws(), name: name().trim() || 'My workspace' })
                    show()
                  }}
                >
                  <label>
                    Workspace name
                    <input maxLength={90} value={name()} onInput={(e) => setName(e.currentTarget.value)} />
                  </label>
                  <button class="secondary">Save</button>
                </form>
                <hr />
                <strong>{repo.email || storageName[repo.mode]}</strong>
                <p>{storageDescription[repo.mode]}</p>
                {import.meta.env.MODE === 'pages' && <p role="status">{offlineStatus()}</p>}
                <div class="list">
                  {canHistory && (
                    <button onClick={() => show('history')}>
                      <History size={17} />
                      Workspace history
                    </button>
                  )}
                  <button onClick={backup}>
                    <Download size={17} />
                    Export backup
                  </button>
                  <button onClick={() => pageUpload.click()}>
                    <FileInput size={17} />
                    Import page
                  </button>
                  <button onClick={() => upload.click()}>
                    <Upload size={17} />
                    Import backup
                  </button>
                  <button onClick={() => show('help')}>
                    <Keyboard size={17} />
                    Keyboard shortcuts
                  </button>
                  {repo.email && (
                    <>
                      <button onClick={() => show('password')}>
                        <LockKeyhole size={17} />
                        Change password
                      </button>
                      <button onClick={() => show('sessions')}>
                        <MonitorOff size={17} />
                        Sign out everywhere
                      </button>
                    </>
                  )}
                  {(props.guest || repo.email) && (
                    <button onClick={logout}>
                      <LogOut size={17} />
                      {props.guest ? 'Return to sign in' : 'Sign out'}
                    </button>
                  )}
                </div>
              </>
            )}
            {type === 'trash' && (
              <div class="list">
                <For each={trash()} fallback={<p>Trash is empty.</p>}>
                  {(p) => (
                    <div class="entry">
                      <PageIcon icon={p.icon} />
                      <span>{p.title}</span>
                      <button
                        class="link"
                        onClick={() => {
                          patch(p.id, { trash: undefined })
                          go(p.id)
                        }}
                      >
                        Restore
                      </button>
                      <button
                        class="icon danger"
                        aria-label="Delete page"
                        onClick={() => {
                          setTarget(p)
                          show('delete')
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </For>
              </div>
            )}
            {type === 'delete' && (
              <>
                <p>
                  “{target()?.title}” will be removed from the trash. Existing backups and previous revisions
                  are unaffected.
                </p>
                <div class="actions">
                  <button class="secondary" onClick={() => show('trash')}>
                    Cancel
                  </button>
                  <button class="primary red" onClick={erase}>
                    Delete page
                  </button>
                </div>
              </>
            )}
            {type === 'history' && (
              <>
                <p>Restore all pages from a previous save. The last 50 revisions are kept.</p>
                <div class="list">
                  <For each={versions()} fallback={<p>No saved revisions yet.</p>}>
                    {(v) => (
                      <button disabled={v.revision === save.revision()} onClick={() => restore(v.revision)}>
                        <History size={16} />
                        {new Date(v.updatedAt).toLocaleString()}
                        <small>{v.revision === save.revision() ? 'Current' : '#' + v.revision}</small>
                      </button>
                    )}
                  </For>
                </div>
              </>
            )}
            {(type === 'import' || type === 'restore') && (
              <>
                <p>
                  This will replace your workspace with “{pending()?.name}” ({pending()?.pages.length} pages,
                  including trash).
                </p>
                <div class="actions">
                  <button class="secondary" onClick={backup}>
                    Back up current work
                  </button>
                  <button class="primary" onClick={replace}>
                    Replace workspace
                  </button>
                </div>
              </>
            )}
            {type === 'help' && (
              <div class="shortcuts">
                <For
                  each={[
                    ['Search workspace', '⌘ / Ctrl K'],
                    ['Switch views', 'Alt 1, 2, 3'],
                    ['Select · Pan', 'V · H'],
                    ['Draw · Erase', 'P · E'],
                    ['Rectangle · Diamond · Ellipse', 'R · D · O'],
                    ['Arrow · Line', 'A · L'],
                    ['Text · Sticky note', 'T · S'],
                    ['Edit shape text', 'Double-click'],
                    ['Fit to screen', '0'],
                    ['Ignore diagram guides', 'Alt + drag'],
                    ['Group or ungroup', '⌘ / Ctrl G'],
                    ['Undo · Redo', '⌘ / Ctrl Z · Shift Z'],
                    ['Insert note block', '/'],
                    ['Link from a note', '⌘ / Ctrl K'],
                    ['Find another page while writing', '[['],
                  ]}
                >
                  {([label, key]) => (
                    <div class="entry">
                      <span>{label}</span>
                      <kbd>{key}</kbd>
                    </div>
                  )}
                </For>
                <p>Drag a shape’s side handle to connect it. Hold Space to pan and pinch to zoom.</p>
              </div>
            )}
          </Modal>
        )}
      </Show>
    </main>
  )
}
