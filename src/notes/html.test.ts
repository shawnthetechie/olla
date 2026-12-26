// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { allowedLink, pageHref } from './html'

describe('links in notes', () => {
  it('encodes a page ID as one link target', () => {
    const href = pageHref('one / two#three')
    expect(href).toBe('#page/one%20%2F%20two%23three')
    expect(allowedLink(href)).toBe(true)
  })

  it.each([
    '#view/sketch',
    '#view/diagram',
    'https://example.org/docs?q=how',
    'http://localhost:4173',
    'mailto:hello@example.org',
  ])('accepts %s', (href) => expect(allowedLink(href)).toBe(true))

  it.each([
    '#page/',
    '#view/other',
    '#page/one#two',
    '//example.org',
    '/api/workspace',
    'https://',
    'file:///tmp/file',
    'https://a@example.org',
    'data:text/html,hello',
    'java\nscript:alert(0)',
    'javascript:alert(0)',
  ])('rejects %s', (href) => expect(allowedLink(href)).toBe(false))
})
