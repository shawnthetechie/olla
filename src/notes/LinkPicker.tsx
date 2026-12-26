import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { FileText, Link2, PencilLine, Unlink, Workflow, X } from 'lucide-solid'
import { allowedLink, pageHref } from './html'

type Props = {
  href: string
  pages: { id: string; title: string }[]
  onPick: (href: string, label: string) => void
  onClose: () => void
}

export default function LinkPicker(props: Props) {
  let modal!: HTMLDialogElement
  let input!: HTMLInputElement
  const [value, setValue] = createSignal(props.href)
  const [error, setError] = createSignal(false)

  const matches = createMemo(() => {
    const text = value().trim().toLowerCase()
    return [
      { label: 'Diagram', href: '#view/diagram', Icon: Workflow },
      { label: 'Sketch', href: '#view/sketch', Icon: PencilLine },
      ...props.pages.map((p) => ({ label: p.title || 'Untitled', href: pageHref(p.id), Icon: FileText })),
    ].filter((p) => p.label.toLowerCase().includes(text))
  })

  function submit(event: SubmitEvent) {
    event.preventDefault()
    const text = value().trim()
    if (allowedLink(text)) props.onPick(text, text)
    else if (/^[^\s\/:]+\.[^\s]+$/.test(text) && allowedLink('https://' + text))
      props.onPick('https://' + text, text)
    else if (matches().length) props.onPick(matches()[0].href, matches()[0].label)
    else setError(true)
  }

  onMount(() => {
    modal.showModal()
    input.select()
  })

  return (
    <dialog
      ref={modal}
      class="notes-links"
      aria-label="Insert link"
      onCancel={props.onClose}
      onClick={(event) => {
        if (event.target === modal) props.onClose()
      }}
    >
      <form onSubmit={submit}>
        <div class="notes-links-heading">
          <Link2 size={17} /> {props.href ? 'Edit link' : 'Insert link'}
          <button type="button" aria-label="Close" onClick={props.onClose}>
            <X size={17} />
          </button>
        </div>
        <div class="notes-links-input">
          <input
            autofocus
            ref={input}
            aria-label="Search pages or paste URL"
            placeholder="Search pages or paste URL"
            value={value()}
            onInput={(e) => {
              setError(false)
              setValue(e.currentTarget.value)
            }}
          />
          <button type="submit" disabled={!value().trim()}>
            Apply
          </button>
        </div>
        <Show when={error()}>
          <div role="alert">Enter a web address or choose a page.</div>
        </Show>
        <div class="notes-links-list">
          <Show when={props.href}>
            <button type="button" onClick={() => props.onPick('', '')}>
              <Unlink size={16} />
              Remove link
            </button>
          </Show>
          <For each={matches()}>
            {(item) => (
              <button type="button" onClick={() => props.onPick(item.href, item.label)}>
                <item.Icon size={16} />
                <span>{item.label}</span>
                <Show when={item.href.startsWith('#view/')}>
                  <small>This page</small>
                </Show>
              </button>
            )}
          </For>
        </div>
      </form>
    </dialog>
  )
}
