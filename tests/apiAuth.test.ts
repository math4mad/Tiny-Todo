import { describe, expect, it } from 'vitest'
import { API_TOKEN_HEADER, apiTokenMatches, isLoopbackHost } from '../backend/apiAuth'

describe('本机 API 鉴权', () => {
  it('只接受 loopback Host', () => {
    expect(isLoopbackHost('127.0.0.1:58432')).toBe(true)
    expect(isLoopbackHost('localhost:5173')).toBe(true)
    expect(isLoopbackHost('http://[::1]:8080')).toBe(true)
    expect(isLoopbackHost('m1pro-32-512.tailb66df7.ts.net:8443')).toBe(false)
    expect(isLoopbackHost('127.0.0.1.evil.com')).toBe(false)
    expect(isLoopbackHost(null)).toBe(false)
  })

  it('接受代理注入头或 Bearer token', () => {
    const token = 'abcd1234abcd1234'
    expect(apiTokenMatches(new Headers({ [API_TOKEN_HEADER]: token }), token)).toBe(true)
    expect(apiTokenMatches(new Headers({ authorization: `Bearer ${token}` }), token)).toBe(true)
    expect(apiTokenMatches(new Headers({ [API_TOKEN_HEADER]: 'wrong' }), token)).toBe(false)
    expect(apiTokenMatches(new Headers(), token)).toBe(false)
    expect(apiTokenMatches(new Headers({ [API_TOKEN_HEADER]: '' }), '')).toBe(false)
  })
})
