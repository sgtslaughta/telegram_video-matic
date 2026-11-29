import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useVisibleNav } from './nav'

let plugins: { name: string; enabled: boolean }[] | undefined
vi.mock('@/hooks/usePlugins', () => ({ usePlugins: () => ({ data: plugins }) }))

const hrefs = () => renderHook(() => useVisibleNav()).result.current.map((n) => n.href)

describe('useVisibleNav', () => {
  it('drops plugin items while the plugin is off or loading', () => {
    plugins = [{ name: 'rugby', enabled: false }]
    expect(hrefs()).not.toContain('/schedule')
    plugins = undefined
    expect(hrefs()).not.toContain('/schedule')
    expect(hrefs()).toContain('/downloads')
  })

  it('keeps plugin items when the plugin is on', () => {
    plugins = [{ name: 'rugby', enabled: true }]
    expect(hrefs()).toContain('/schedule')
  })
})
