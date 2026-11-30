import { describe, expect, it } from 'vitest'
import { isSupportedVideoFile, SUPPORTED_VIDEO_ACCEPT, SUPPORTED_VIDEO_EXTENSIONS } from './videoFiles'

describe('supported assessment video files', () => {
  it('accepts all advertised suffixes without case sensitivity', () => {
    for (const extension of SUPPORTED_VIDEO_EXTENSIONS) {
      expect(isSupportedVideoFile({ name: `test${extension}` })).toBe(true)
      expect(isSupportedVideoFile({ name: `test${extension.toUpperCase()}` })).toBe(true)
    }
    expect(SUPPORTED_VIDEO_ACCEPT).toBe(SUPPORTED_VIDEO_EXTENSIONS.join(','))
  })

  it('rejects unsupported suffixes and files without an extension', () => {
    expect(isSupportedVideoFile({ name: 'session.3gp' })).toBe(false)
    expect(isSupportedVideoFile({ name: 'session' })).toBe(false)
  })
})
