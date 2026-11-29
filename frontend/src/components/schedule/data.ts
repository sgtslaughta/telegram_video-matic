import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { fetchAPI } from '@/lib/api'
import type { WantedGame } from '@/components/downloads/data'

export type ScheduleStatus =
  | 'downloaded' | 'queued' | 'review' | 'missing' | 'searching' | 'not_found'
  | 'dismissed' | 'not_in_library' | 'upcoming' | 'live'

export interface ScheduleGame {
  fixture_id: number; league_id: number; league: string | null; season: string
  round: string | null; date: string; home: string | null; away: string | null
  venue: string | null; home_score: number | null; away_score: number | null
  status: ScheduleStatus; media_id: number | null; subscription_id: number
}

export type StatusGroup = 'all' | 'library' | 'missing' | 'not_in_library' | 'upcoming'

export interface ScheduleFilters { q: string; leagues: number[]; status: StatusGroup }

const GROUPS: Record<Exclude<StatusGroup, 'all'>, ScheduleStatus[]> = {
  library: ['downloaded', 'queued'],
  missing: ['missing', 'searching', 'not_found', 'review', 'live'],
  not_in_library: ['not_in_library', 'dismissed'],
  upcoming: ['upcoming'],
}

export function useSchedule(start: string | null, end: string | null) {
  return useQuery({
    queryKey: ['rugby', 'schedule', start, end],
    queryFn: () => fetchAPI<ScheduleGame[]>('/plugins/rugby/schedule', { params: { start: start!, end: end! } }),
    enabled: !!start && !!end,
    placeholderData: keepPreviousData,
  })
}

export function filterGames(games: ScheduleGame[], f: ScheduleFilters): ScheduleGame[] {
  const q = f.q.trim().toLowerCase()
  return games.filter((g) =>
    (!q || [g.home, g.away, g.league].some((t) => t?.toLowerCase().includes(q)))
    && (!f.leagues.length || f.leagues.includes(g.league_id))
    && (f.status === 'all' || GROUPS[f.status].includes(g.status)))
}

export const shortTeam = (name: string | null) => (name ?? '?').replace(/ Rugby$/, '')

export function scoreText(g: ScheduleGame, hide: boolean): string | null {
  if (hide || g.status === 'upcoming' || g.home_score == null || g.away_score == null) return null
  return `${g.home_score}–${g.away_score}`
}

// Mid-lightness hues: legible as a bar/dot on both light and dark backgrounds.
const PALETTE = [262, 199, 152, 32, 340, 48, 178, 12].map((h) => `hsl(${h} 70% 52%)`)
export const leagueColor = (leagueId: number) => PALETTE[Math.abs(leagueId) % PALETTE.length]

export function toWantedGame(g: ScheduleGame, now = new Date()): WantedGame {
  const state = g.status === 'searching' || g.status === 'not_found' ? g.status : 'missing'
  return {
    fixture_id: g.fixture_id, league: g.league ?? '', season: g.season, round: g.round,
    home: g.home ?? '', away: g.away ?? '', date: g.date,
    days_missing: Math.floor((now.getTime() - new Date(g.date).getTime()) / 86_400_000),
    last_searched_at: null, attempts: 0, state, subscription_id: g.subscription_id,
  }
}

const HIDE_KEY = 'tvm.schedule.hideScores'

export function readHideScores(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) !== 'false'
  } catch {
    return true
  }
}

export function writeHideScores(v: boolean): void {
  try {
    localStorage.setItem(HIDE_KEY, String(v))
  } catch { /* private mode / blocked storage: setting just won't persist */ }
}
