import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from '@/hooks/useTheme'
import Sidebar from './Sidebar'

let plugins: { name: string; enabled: boolean }[] | undefined = []
vi.mock('@/hooks/usePlugins', () => ({ usePlugins: () => ({ data: plugins }) }))
vi.mock('@/hooks/useDownloads', () => ({ useActiveDownloads: () => ({ data: [] }), useQueuedDownloads: () => ({ data: [] }) }))

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({
      matches: false, media: q, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  })
})

const renderSidebar = () => render(
  <QueryClientProvider client={new QueryClient()}><ThemeProvider><MemoryRouter>
    <Sidebar connected onConnectClick={() => {}} onSearch={() => {}} />
  </MemoryRouter></ThemeProvider></QueryClientProvider>,
)

describe('Sidebar plugin nav', () => {
  it('nav hides schedule when rugby disabled', () => {
    plugins = [{ name: 'rugby', enabled: false }]
    renderSidebar()
    expect(screen.queryByRole('link', { name: /schedule/i })).toBeNull()
    expect(screen.getByRole('link', { name: /downloads/i })).toBeInTheDocument()
  })

  it('nav shows schedule when rugby enabled', () => {
    plugins = [{ name: 'rugby', enabled: true }]
    renderSidebar()
    expect(screen.getByRole('link', { name: /schedule/i })).toHaveAttribute('href', '/schedule')
  })
})
