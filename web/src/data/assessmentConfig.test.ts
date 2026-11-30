import { describe, expect, it } from 'vitest'
import { CURL_UP_SUBMISSION_CONFIG } from './assessmentConfig'

describe('curl-up assessment setup', () => {
  it('uses the existing experimental prototype settings without exposing controls', () => {
    expect(CURL_UP_SUBMISSION_CONFIG).toEqual({ extended_angle_deg: 115, flexed_angle_deg: 100 })
    expect(Object.isFrozen(CURL_UP_SUBMISSION_CONFIG)).toBe(true)
  })
})
