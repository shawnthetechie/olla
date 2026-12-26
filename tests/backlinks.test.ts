import { describe, expect, it, vi } from 'vitest'
import { contextLine, createBacklinkIndex, linkQuery, matchingPages } from '../src/notes/backlinks'
import { pageHref } from '../src/notes/html'

describe('page autocomplete', () => {
  it('recognizes an unfinished link at the cursor in a sentence', () => {
    expect(linkQuery('Also see [[')).toBe('')
    expect(linkQuery('One [[old]] and [[Résumé & 🍲')).toBe('Résumé & 🍲')
    expect(linkQuery('[[already finished]]')).toBeUndefined()
    expect(linkQuery('[[cross\nline')).toBeUndefined()
    expect(linkQuery('\\[[escaped')).toBeUndefined()
  })

  it('puts prefix matches first, excludes this page, and treats punctuation literally', () => {
    const pages = [
      { id: '1', title: 'A larger Résumé [draft]' },
      { id: '2', title: 'Résumé' },
      { id: '3', title: 'Re\u0301sume\u0301 [draft]' },
      { id: '4', title: '<Tag> & #2' },
    ]
    expect(matchingPages(pages, '2', 'RÉSUMÉ').map((p) => p.id)).toEqual(['3', '1'])
    expect(matchingPages(pages, '2', '[draft]').map((p) => p.id)).toEqual(['1', '3'])
    expect(matchingPages(pages, '2', '<Tag> &').map((p) => p.id)).toEqual(['4'])
    expect(matchingPages(pages, '2', 'unknown')).toEqual([])
  })
})

describe('incoming links', () => {
  it('keeps the linked phrase in a short single-line excerpt', () => {
    const long = 'Some text. '.repeat(30) + 'See\n  also our \tplan here. ' + 'More text. '.repeat(30)
    const snippet = contextLine(long, 'also our plan')
    expect(snippet).toContain('See also our plan here.')
    expect(snippet.length).toBeLessThanOrEqual(114)
    expect(contextLine(' A short\n sentence. ', 'short')).toBe('A short sentence.')
  })

  it('matches the exact encoded destination, skips self links and reuses unchanged pages', () => {
    const target = { id: 'a / 🍲?#', title: 'Special', notes: 'self' }
    const source = { id: 'b', title: 'Source', notes: 'first' }
    const empty = { id: 'c', title: 'Empty' }
    const href = pageHref(target.id)
    const extract = vi.fn(
      (text: string) =>
        new Map([
          [href, text],
          [href + 'x', 'other page'],
          ['#view/sketch', 'not a page'],
        ]),
    )
    const index = createBacklinkIndex(extract)
    expect(index([target, source, empty], target.id)).toEqual([{ page: source, context: 'first' }])
    expect(index([{ ...target, notes: 'new' }, source], target.id)).toHaveLength(1)
    expect(index([source], 'missing')).toEqual([])
    expect(extract).toHaveBeenCalledTimes(1)
    const updated = { ...source, notes: 'updated' }
    expect(index([target, updated], target.id)).toEqual([{ page: updated, context: 'updated' }])
    expect(extract).toHaveBeenCalledTimes(2)
    expect(index([target], target.id)).toEqual([])
  })
})
