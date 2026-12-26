import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { Editor, type ChainedCommands } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import TaskItem from '@tiptap/extension-task-item'
import TaskList from '@tiptap/extension-task-list'
import {
  ArrowUpRight,
  Bold,
  Code,
  FileCode2,
  FileText,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  PencilLine,
  Pilcrow,
  Plus,
  Quote,
  Strikethrough,
  Underline,
  Workflow,
  type LucideIcon,
} from 'lucide-solid'
import LinkPicker from './notes/LinkPicker'
import { boardPreview, type BoardProps } from './notes/BoardPreview'
import { backlinks, linkQuery, matchingPages, type NotePage } from './notes/backlinks'
import { allowedLink, cleanNote, pageHref, serializeNotes } from './notes/html'
import './notes.css'

export type NotesProps = BoardProps & {
  initial: string
  title: string
  onChange: (html: string) => void
  onTitle: (title: string) => void
  currentId: string
  pages: NotePage[]
  onPage: (id: string) => void
}

type Action = {
  name: string
  Icon: LucideIcon
  run?: (chain: ChainedCommands) => ChainedCommands
  shortcut?: string
  keywords?: string
}
const link: Action = { name: 'Link', Icon: Link2, keywords: 'page url' }
const insertLink = (chain: ChainedCommands, href: string, text: string) =>
  chain.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).unsetMark('link')
const insertPreview = (mode: 'diagram' | 'sketch') => (chain: ChainedCommands) =>
  chain.insertContent([{ type: 'boardPreview', attrs: { mode } }, { type: 'paragraph' }])
const blocks: Action[] = [
  { name: 'Text', Icon: Pilcrow, keywords: 'paragraph normal', run: (c) => c.setParagraph() },
  {
    name: 'Heading 1',
    Icon: Heading1,
    shortcut: '#',
    keywords: 'h1',
    run: (c) => c.setHeading({ level: 1 }),
  },
  {
    name: 'Heading 2',
    Icon: Heading2,
    shortcut: '##',
    keywords: 'h2',
    run: (c) => c.setHeading({ level: 2 }),
  },
  {
    name: 'Heading 3',
    Icon: Heading3,
    shortcut: '###',
    keywords: 'h3',
    run: (c) => c.setHeading({ level: 3 }),
  },
  {
    name: 'To-do list',
    Icon: ListChecks,
    shortcut: '[]',
    keywords: 'todo tasks checklist',
    run: (c) => c.toggleTaskList(),
  },
  {
    name: 'Bullet list',
    Icon: List,
    shortcut: '-',
    keywords: 'bulleted unordered',
    run: (c) => c.toggleBulletList(),
  },
  {
    name: 'Numbered list',
    Icon: ListOrdered,
    shortcut: '1.',
    keywords: 'ordered',
    run: (c) => c.toggleOrderedList(),
  },
  { name: 'Quote', Icon: Quote, shortcut: '>', keywords: 'blockquote', run: (c) => c.toggleBlockquote() },
  { name: 'Code block', Icon: FileCode2, shortcut: '```', run: (c) => c.toggleCodeBlock() },
]
const commands: Action[] = [
  ...blocks,
  { name: 'Diagram', Icon: Workflow, keywords: 'embed preview flowchart', run: insertPreview('diagram') },
  { name: 'Sketch', Icon: PencilLine, keywords: 'embed preview drawing', run: insertPreview('sketch') },
  { name: 'Divider', Icon: Minus, shortcut: '---', keywords: 'rule line', run: (c) => c.setHorizontalRule() },
  link,
]
const marks: Action[] = [
  { name: 'Bold', Icon: Bold, run: (c) => c.toggleBold() },
  { name: 'Italic', Icon: Italic, run: (c) => c.toggleItalic() },
  { name: 'Underline', Icon: Underline, run: (c) => c.toggleUnderline() },
  { name: 'Strike', Icon: Strikethrough, run: (c) => c.toggleStrike() },
  { name: 'Code', Icon: Code, run: (c) => c.toggleCode() },
  link,
]
type Menu =
  | { kind: 'blocks'; range?: { from: number; to: number }; items: Action[]; pageSearch?: boolean }
  | { kind: 'format'; active: string[] }
  | { kind: 'plus' }

export default function Notes(props: NotesProps) {
  let root!: HTMLElement
  let host!: HTMLDivElement
  let title!: HTMLHeadingElement
  let popup!: HTMLDivElement
  let editor!: Editor
  const [menu, setMenu] = createSignal<Menu>()
  const [index, setIndex] = createSignal(0)
  const [href, setHref] = createSignal<string>()
  const [missing, setMissing] = createSignal(false)
  let messageTimer: number | undefined
  let dismissedQuery: number | undefined
  const others = createMemo(() => props.pages.filter((page) => page.id !== props.currentId), [], {
    equals: (a, b) => a.length === b.length && a.every((p, i) => p === b[i]),
  })
  const incoming = createMemo(() => backlinks(others(), props.currentId))

  createEffect(() => {
    const next = props.title
    if (document.activeElement !== title && title.textContent !== next) title.textContent = next
  })

  function updateTitle() {
    const input = title.innerText
    const value = input
      .replace(/[\r\n]+/g, ' ')
      .trimStart()
      .slice(0, 180)
      .replace(/[\uD800-\uDBFF]$/, '')
    if (input !== value) {
      title.textContent = value
      window.getSelection()?.collapse(title, title.childNodes.length)
    }
    props.onTitle(value)
  }

  function place() {
    const current = menu()
    if (!current || !popup || editor.isDestroyed) return
    const { from, to } = editor.state.selection
    const start = editor.view.coordsAtPos(from)
    const viewport = root.getBoundingClientRect()
    const keyboard = window.visualViewport
    const bottom = Math.min(viewport.bottom, keyboard ? keyboard.height + keyboard.offsetTop : Infinity)
    let top = start.bottom + 6
    let left = start.left
    if (current.kind === 'plus') {
      top = (start.top + start.bottom - popup.offsetHeight) / 2
      left -= 31
    } else if (current.kind === 'format') {
      const end = editor.view.coordsAtPos(to)
      if (start.top - viewport.top > popup.offsetHeight + 8) top = start.top - popup.offsetHeight - 7
      else top = end.bottom + 6
      left = (start.left + end.right - popup.offsetWidth) / 2
    } else {
      const above = start.top - viewport.top
      const below = bottom - start.bottom
      const up = below < 315 && above > below
      popup.style.maxHeight = Math.max(66, Math.min(310, (up ? above : below) - 14)) + 'px'
      if (up) top = start.top - popup.offsetHeight - 6
    }
    popup.style.top = top - viewport.top + 'px'
    popup.style.left =
      Math.max(2, Math.min(left - viewport.left, viewport.width - popup.offsetWidth - 5)) + 'px'
  }

  // Expensive geometry reads are only needed while a menu is visible.
  createEffect(() => {
    const current = menu()
    if (editor && !editor.isDestroyed) {
      const input = editor.view.dom
      if (current?.kind === 'blocks' && current.items.length) {
        input.setAttribute('aria-controls', 'notes-commands')
        input.setAttribute('aria-activedescendant', 'notes-command-' + index())
      } else {
        input.removeAttribute('aria-controls')
        input.removeAttribute('aria-activedescendant')
      }
    }
    if (current) {
      const frame = requestAnimationFrame(place)
      onCleanup(() => cancelAnimationFrame(frame))
    }
  })

  function refresh(force = false) {
    if (!editor.isFocused || href() !== undefined) return setMenu(undefined)
    const { $from, empty, from } = editor.state.selection
    if (!empty) {
      if (editor.isActive('boardPreview')) return setMenu(undefined)
      setMenu({
        kind: 'format',
        active: marks.filter((item) => editor.isActive(item.name.toLowerCase())).map((item) => item.name),
      })
      return
    }
    const offset = $from.parentOffset
    if (offset >= 2 && $from.parent.isTextblock && !$from.parent.type.spec.code) {
      const before = $from.parent.textBetween(Math.max(0, offset - 183), offset, '\n', '\n')
      const query = linkQuery(before)
      if (query !== undefined && !editor.isActive('link') && !editor.isActive('code')) {
        const start = from - query.length - 2
        if (start === dismissedQuery) return setMenu(undefined)
        const items: Action[] = matchingPages(props.pages, props.currentId, query).map((page) => {
          const name = page.title || 'Untitled'
          return { name, Icon: FileText, run: (chain) => insertLink(chain, pageHref(page.id), name) }
        })
        setIndex(0)
        setMenu({ kind: 'blocks', range: { from: start, to: from }, items, pageSearch: true })
        return
      }
    }
    dismissedQuery = undefined
    if (offset <= 30 && $from.parent.isTextblock && !editor.isActive('codeBlock')) {
      const text = $from.parent.textBetween(0, offset)
      if (force || (text.startsWith('/') && offset === $from.parent.content.size)) {
        const query = text.slice(1).toLowerCase()
        const items = commands.filter((item) =>
          (item.name + ' ' + (item.keywords ?? '')).toLowerCase().includes(query),
        )
        if (items.length) {
          setIndex(0)
          setMenu({ kind: 'blocks', range: { from: from - offset, to: from }, items })
          return
        }
      }
      if (!$from.parent.content.size && $from.depth === 1) return setMenu({ kind: 'plus' })
    }
    setMenu(undefined)
  }

  function editLink() {
    setMenu(undefined)
    setHref(editor.getAttributes('link').href ?? '')
  }

  function pickLink(url: string, label: string) {
    setHref(undefined)
    const command = editor.chain().focus()
    if (!url) command.extendMarkRange('link').unsetLink().run()
    else if (editor.state.selection.empty && !editor.isActive('link')) {
      insertLink(command, url, label).run()
    } else command.extendMarkRange('link').setLink({ href: url }).run()
  }

  function followLink(url: string | null) {
    if (!url || !allowedLink(url)) return false
    if (url === '#view/diagram' || url === '#view/sketch') {
      props.onMode(url === '#view/diagram' ? 'diagram' : 'sketch')
    } else if (url.startsWith('#page/')) {
      const page = props.pages.find((page) => pageHref(page.id) === url)
      if (page) props.onPage(page.id)
      else {
        setMissing(true)
        window.clearTimeout(messageTimer)
        messageTimer = window.setTimeout(() => setMissing(false), 2500)
      }
    } else window.open(url, '_blank', 'noopener,noreferrer')
    return true
  }

  function activate(action: Action) {
    const current = menu()
    setMenu(undefined)
    const chain = editor.chain().focus()
    if (current?.kind === 'blocks' && current.range) chain.deleteRange(current.range)
    if (action.run) action.run(chain).run()
    else {
      chain.run()
      editLink()
    }
  }

  function keydown(event: KeyboardEvent) {
    if (event.isComposing) return false
    const current = menu()
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.stopPropagation()
      editLink()
      return true
    }
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && editor.isActive('link')) {
      return followLink(editor.getAttributes('link').href)
    }
    if (event.key === 'Escape' && current) {
      if (current.kind === 'blocks' && current.pageSearch) dismissedQuery = current.range?.from
      event.stopPropagation()
      setMenu(undefined)
      return true
    }
    if (current?.kind === 'blocks' && current.items.length) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const delta = event.key === 'ArrowDown' ? 1 : -1
        const count = current.items.length
        setIndex((i) => (i + delta + count) % count)
        popup.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
        return true
      }
      if (event.key === 'Enter' || (current.pageSearch && event.key === 'Tab' && !event.shiftKey)) {
        activate(current.items[index()])
        return true
      }
    }
    if (event.key === 'ArrowUp' && editor.state.selection.from === 1 && !event.shiftKey) {
      title.focus()
      window.getSelection()?.collapse(title, title.childNodes.length)
      return true
    }
    return false
  }

  onMount(() => {
    editor = new Editor({
      element: host,
      content: cleanNote(props.initial),
      extensions: [
        StarterKit.configure({
          link: {
            openOnClick: false,
            markdownLinks: true,
            defaultProtocol: 'https',
            isAllowedUri: allowedLink,
          },
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        boardPreview(props),
        Placeholder.configure({
          placeholder: ({ node, editor }) => {
            if (node.type.name === 'heading') return 'Heading'
            if (node.type.name === 'codeBlock') return 'Code'
            if (editor.isActive('taskItem')) return 'To-do'
            if (editor.isActive('listItem') || editor.isActive('blockquote')) return ''
            return 'Type / for commands or [[ to link a page'
          },
        }),
      ],
      editorProps: {
        attributes: { 'aria-label': 'Page notes', role: 'textbox', 'aria-multiline': 'true' },
        transformPastedHTML: cleanNote,
        handleKeyDown: (_, event) => keydown(event),
        handleDOMEvents: {
          click: (_, event) => {
            const anchor = event.target instanceof Element && event.target.closest('a')
            if (!anchor) return false
            event.preventDefault()
            if (window.getSelection()?.isCollapsed) followLink(anchor.getAttribute('href'))
            return true
          },
        },
      },
    })
    const html = serializeNotes(editor.schema)
    editor.on('update', () => props.onChange(html(editor.state.doc)))
    editor.on('transaction', ({ transaction }) => {
      if (transaction.docChanged || transaction.selectionSet) refresh()
    })
    editor.on('focus', () => refresh())
    editor.on('blur', () => setMenu(undefined))
    const observer = new ResizeObserver(place)
    observer.observe(root)
    window.visualViewport?.addEventListener('resize', place)
    onCleanup(() => {
      window.clearTimeout(messageTimer)
      window.visualViewport?.removeEventListener('resize', place)
      observer.disconnect()
      editor.destroy()
    })
  })

  return (
    <section ref={root} class="notes-root" aria-label="Notes">
      <div
        class="notes-scroll"
        onScroll={place}
        onClick={(event) => {
          if (event.target === event.currentTarget && window.getSelection()?.isCollapsed)
            editor.commands.focus('end')
        }}
      >
        <article class="notes-sheet" classList={{ 'has-backlinks': incoming().length > 0 }}>
          <h1
            ref={title}
            class="notes-title"
            aria-label="Page title"
            contentEditable="plaintext-only"
            onInput={updateTitle}
            onBlur={() => {
              title.textContent = props.title
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.isComposing) {
                e.preventDefault()
                editor.commands.focus('start')
              }
            }}
          />
          <div ref={host} class="notes-editor" />
          <Show when={incoming().length}>
            <section class="notes-backlinks" aria-label="Linked from">
              <h2>
                <Link2 size={15} />
                Linked from
              </h2>
              <For each={incoming()}>
                {({ page, context }) => (
                  <button
                    type="button"
                    aria-label={page.title || 'Untitled'}
                    onClick={() => props.onPage(page.id)}
                  >
                    <FileText size={16} />
                    <span>
                      <strong>{page.title || 'Untitled'}</strong>
                      <small>{context}</small>
                    </span>
                    <ArrowUpRight size={15} />
                  </button>
                )}
              </For>
            </section>
          </Show>
        </article>
      </div>

      <Show when={menu()}>
        {(current) => (
          <div
            class={'notes-popup notes-' + current().kind}
            ref={popup}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Show when={current().kind === 'plus'}>
              <button title="Insert block" aria-label="Insert block" onClick={() => refresh(true)}>
                <Plus size={18} />
              </button>
            </Show>
            <Show when={menu()?.kind === 'blocks' && (menu() as Extract<Menu, { kind: 'blocks' }>)}>
              {(panel) => (
                <div
                  id="notes-commands"
                  role="listbox"
                  aria-label={panel().pageSearch ? 'Link to page' : 'Block type'}
                >
                  <Show when={panel().pageSearch && !panel().items.length}>
                    <div role="status" class="notes-no-pages">
                      No matching pages
                    </div>
                  </Show>
                  <For each={panel().items}>
                    {(item, i) => (
                      <button
                        id={'notes-command-' + i()}
                        role="option"
                        tabIndex={-1}
                        aria-selected={i() === index()}
                        onMouseMove={() => setIndex(i())}
                        onClick={() => activate(item)}
                      >
                        <item.Icon size={17} />
                        <span>{item.name}</span>
                        <small>{item.shortcut}</small>
                      </button>
                    )}
                  </For>
                </div>
              )}
            </Show>
            <Show when={menu()?.kind === 'format' && (menu() as Extract<Menu, { kind: 'format' }>)}>
              {(panel) => (
                <div role="toolbar" aria-label="Format selection">
                  <button
                    title="Change block type"
                    aria-label="Change block type"
                    onClick={() => {
                      setIndex(0)
                      setMenu({
                        kind: 'blocks',
                        items: blocks,
                      })
                    }}
                  >
                    <Pilcrow size={16} />
                  </button>
                  <For each={marks}>
                    {(item) => (
                      <button
                        aria-label={item.name}
                        title={item.name}
                        aria-pressed={panel().active.includes(item.name)}
                        onClick={() => activate(item)}
                      >
                        <item.Icon size={16} />
                      </button>
                    )}
                  </For>
                </div>
              )}
            </Show>
          </div>
        )}
      </Show>

      <Show when={href() !== undefined}>
        <LinkPicker
          href={href()!}
          pages={props.pages}
          onPick={pickLink}
          onClose={() => {
            setHref(undefined)
            editor.commands.focus()
          }}
        />
      </Show>
      <Show when={missing()}>
        <div role="status" class="notes-missing">
          That page is unavailable
        </div>
      </Show>
    </section>
  )
}
