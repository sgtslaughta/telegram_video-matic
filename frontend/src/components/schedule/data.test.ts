import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  filterGames, scoreText, shortTeam, leagueColor, toWantedGame,
  readHideScores, writeHideScores, type ScheduleGame,
} from './data'

const base: ScheduleGame = {
  fixture_id: 1, league_id: 1, league: 'Premiership', season: '2026', round: '7',
  date: '2026-12-13T15:00:00+00:00', home: 'Bath Rugby', away: 'Sale Sharks', venue: 'The Rec',
  home_score: 24, away_score: 17, status: 'downloaded', media_id: 50, subscription_id: 3,
}
const games: ScheduleGame[] = [
  base,
  { ...base, fixture_id: 2, league_id: 2, league: 'URC', home: 'Leinster Rugby', away: 'Munster Rugby', status: 'missing', media_id: null },
  { ...base, fixture_id: 3, away: 'Exeter Chiefs', status: 'upcoming', home_score: null, away_score: null, media_id: null },
]
const ids = (g: ScheduleGame[]) => g.map((x) => x.fixture_id)

afterEach(() => vi.restoreAllMocks())

describe('schedule data helpers', () => {
  it('filters by text, league and status group', () => {
    expect(ids(filterGames(games, { q: 'bath', leagues: [], status: 'all' }))).toEqual([1, 3])
    expect(ids(filterGames(games, { q: 'URC', leagues: [], status: 'all' }))).toEqual([2])
    expect(ids(filterGames(games, { q: '', leagues: [2], status: 'all' }))).toEqual([2])
    expect(ids(filterGames(games, { q: '', leagues: [], status: 'library' }))).toEqual([1])
    expect(ids(filterGames(games, { q: '', leagues: [], status: 'missing' }))).toEqual([2])
    expect(ids(filterGames(games, { q: '', leagues: [], status: 'upcoming' }))).toEqual([3])
  })

  it('scoreText hides, handles nulls and upcoming', () => {
    expect(scoreText(base, false)).toBe('24–17')
    expect(scoreText(base, true)).toBeNull()
    expect(scoreText({ ...base, away_score: null }, false)).toBeNull()
    expect(scoreText({ ...base, status: 'upcoming' }, false)).toBeNull()
  })

  it('shortTeam strips trailing Rugby only', () => {
    expect(shortTeam('Ireland Rugby')).toBe('Ireland')
    expect(shortTeam('Rugby Club Toulonnais')).toBe('Rugby Club Toulonnais')
  })

  it('leagueColor is stable', () => {
    expect(leagueColor(4414)).toBe(leagueColor(4414))
    expect(leagueColor(4414)).toMatch(/^hsl\(/)
  })

  it('toWantedGame maps for SearchDialog', () => {
    const w = toWantedGame({ ...base, status: 'not_in_library' }, new Date('2026-12-20T15:00:00Z'))
    expect(w).toMatchObject({
      fixture_id: 1, subscription_id: 3, state: 'missing', attempts: 0,
      last_searched_at: null, days_missing: 7, league: 'Premiership', home: 'Bath Rugby',
    })
    expect(toWantedGame({ ...base, status: 'not_found' }).state).toBe('not_found')
  })

  it('hide scores defaults on and survives storage errors', () => {
    localStorage.clear()
    expect(readHideScores()).toBe(true)
    writeHideScores(false)
    expect(readHideScores()).toBe(false)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('x') })
    expect(readHideScores()).toBe(true)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('x') })
    expect(() => writeHideScores(true)).not.toThrow()
  })
})
