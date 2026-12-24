import { describe, it, expect } from 'vitest'
import { parseShareCode, qrCodeImageUrl } from './shareUtils'

describe('parseShareCode', () => {
  it('parses hash share URL', () => {
    expect(parseShareCode('http://x/#/share?code=ABC12XYZ')).toBe('ABC12XYZ')
  })

  it('parses legacy import URL', () => {
    expect(parseShareCode('http://x/#/import?code=ABC12XYZ')).toBe('ABC12XYZ')
  })

  it('parses plain code', () => {
    expect(parseShareCode('  abc12xyz  ')).toBe('ABC12XYZ')
  })

  it('returns null for invalid input', () => {
    expect(parseShareCode('')).toBe(null)
    expect(parseShareCode('too-short')).toBe(null)
  })
})

it('generates QR data locally without a network URL', () => {
  expect(qrCodeImageUrl('https://example.test/#/share?code=ABC12XYZ')).toMatch(/^data:image\/gif;base64,/)
})
