import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import Schedule from './Schedule'

const game = {
  fixture_id: 7, league_id: 4414, league: 'Premiership', season: '2026', round: '7',
  date: '2026-12-13T15:00:00+00:00', home: 'Bath Rugby', away: 'Sale Sharks', venue: 'The Rec',
  home_score: 24, away_score: 17, status: 'downloaded', media_id: 50, subscription_id: 2,
}
const other = { ...game, fixture_id: 8, league_id: 4446, league: 'URC', home: 'Leinster Rugby', away: 'Munster Rugby', home_score: 30, away_score: 10 }
let rows: unknown[] = [game]
const json = (b: unknown) => Promise.resolve(new Response(JSON.stringify(b), { status: 200 }))

function mockMedia(narrow: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: narrow, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  })
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/schedule']}><Schedule /></MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
  localStorage.clear()
  rows = [game]
  mockMedia(false)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn((url: string) =>
    String(url).includes('/plugins/rugby/schedule') ? json(rows) : json([])))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Schedule', () => {
  it('shows games and hides scores by default', async () => {
    renderPage()
    expect(await screen.findByText(/Bath v Sale Sharks/)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/24\s*[–-]\s*17/)
  })

  it('shows the score when Hide scores is turned off', async () => {
    renderPage()
    await screen.findByText(/Bath v Sale Sharks/)
    fireEvent.click(screen.getByRole('switch', { name: /hide scores/i }))
    expect(await screen.findByText('24–17')).toBeInTheDocument()
    expect(localStorage.getItem('tvm.schedule.hideScores')).toBe('false')
  })

  it('hides scores in list view', async () => {
    mockMedia(true)
    renderPage()
    expect(await screen.findByText(/Bath v Sale Sharks/)).toBeInTheDocument()
    expect(document.body.innerHTML).not.toMatch(/24\s*[–-]\s*17/)
  })

  it('filters by search text', async () => {
    rows = [game, other]
    renderPage()
    await screen.findByText(/Leinster v Munster/)
    await userEvent.type(screen.getByPlaceholderText(/search/i), 'leinster')
    await waitFor(() => expect(screen.queryByText(/Bath v Sale Sharks/)).toBeNull())
    expect(screen.getByText(/Leinster v Munster/)).toBeInTheDocument()
  })

  it('clicking a missing game opens the search dialog', async () => {
    rows = [{ ...game, status: 'missing', media_id: null }]
    renderPage()
    fireEvent.click(await screen.findByText(/Bath v Sale Sharks/))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('empty month keeps the calendar navigable', async () => {
    rows = []
    renderPage()
    expect(await screen.findByText(/No games in this range/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /subscription/i })).toHaveAttribute('href', '/subscriptions')
    expect(screen.getByRole('button', { name: /next/i })).toBeVisible()
  })
})
