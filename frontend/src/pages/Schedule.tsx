import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import FullCalendar from '@fullcalendar/react'
import themePlugin from '@fullcalendar/react/themes/forma'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import listPlugin from '@fullcalendar/react/list'
import '@fullcalendar/react/skeleton.css'
import '@fullcalendar/react/themes/forma/theme.css'
import '@/components/schedule/calendar.css'
import { Search } from 'lucide-react'
import { Page, PageHeader } from '@/components/shared/PageHeader'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchDialog } from '@/components/downloads/SearchDialog'
import type { WantedGame } from '@/components/downloads/data'
import { GameEvent, POPOVER_STATUSES } from '@/components/schedule/GameEvent'
import { cn } from '@/lib/utils'
import {
  filterGames, leagueColor, readHideScores, toWantedGame, useSchedule, writeHideScores,
  type ScheduleGame, type StatusGroup,
} from '@/components/schedule/data'

const STATUS_OPTIONS: [StatusGroup, string][] = [
  ['all', 'All games'], ['library', 'In library'], ['missing', 'Missing'],
  ['not_in_library', 'Not in library'], ['upcoming', 'Upcoming'],
]
const NARROW = '(max-width: 639px)'

export default function Schedule() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [range, setRange] = useState<{ start: string; end: string } | null>(null)
  const [hideScores, setHideScores] = useState(readHideScores)
  const [searching, setSearching] = useState<WantedGame | null>(null)
  const { data: games = [], isFetched } = useSchedule(range?.start ?? null, range?.end ?? null)

  const q = params.get('q') ?? ''
  const leagues = (params.get('leagues') ?? '').split(',').filter(Boolean).map(Number)
  const status = (params.get('status') ?? 'all') as StatusGroup
  const setParam = (key: string, value: string) => setParams((p) => {
    if (value) p.set(key, value)
    else p.delete(key)
    return p
  }, { replace: true })

  const leagueChips = useMemo(() => {
    const seen = new Map<number, string>()
    for (const g of games) seen.set(g.league_id, g.league ?? `League ${g.league_id}`)
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]))
  }, [games])
  const shown = useMemo(() => filterGames(games, { q, leagues, status }), [games, q, leagues.join(), status])
  const events = shown.map((g) => ({ id: String(g.fixture_id), start: g.date, extendedProps: { game: g } }))

  const toggleLeague = (id: number) => setParam('leagues',
    (leagues.includes(id) ? leagues.filter((l) => l !== id) : [...leagues, id]).join(','))
  const toggleHide = (v: boolean) => { setHideScores(v); writeHideScores(v) }

  const open = (g: ScheduleGame) => {
    if (POPOVER_STATUSES.includes(g.status)) return // GameEvent shows its popover
    if (g.status === 'downloaded' && g.media_id) navigate(`/media/${g.media_id}`)
    else if (g.status === 'review') navigate('/downloads?tab=review')
    else setSearching(toWantedGame(g))
  }

  const empty = isFetched && games.length === 0 && !q && !leagues.length && status === 'all'

  return (
    <Page wide>
      <PageHeader title="Schedule" description="Every game in your subscribed leagues." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input value={q} onChange={(e) => setParam('q', e.target.value)} placeholder="Search teams or leagues"
            className="h-8 pl-8 text-[13px]" />
        </div>
        <Select value={status} onValueChange={(v) => setParam('status', v === 'all' ? '' : v)}>
          <SelectTrigger className="h-8 w-40 text-[13px]" aria-label="Status filter"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="ml-auto flex items-center gap-2">
          <Switch id="hide-scores" checked={hideScores} onCheckedChange={toggleHide} aria-label="Hide scores" />
          <Label htmlFor="hide-scores" className="text-[13px]">Hide scores</Label>
        </div>
        {leagueChips.length > 1 && (
          <div className="flex w-full flex-wrap gap-1.5">
            {leagueChips.map(([id, name]) => {
              const on = !leagues.length || leagues.includes(id)
              return (
                <button key={id} type="button" onClick={() => toggleLeague(id)} aria-pressed={leagues.includes(id)}
                  className={cn('flex h-7 items-center gap-1.5 rounded-full border border-border px-2.5 text-[12px] transition-colors',
                    on ? 'bg-card text-foreground' : 'text-muted-foreground opacity-60 hover:opacity-100')}>
                  <span className="h-2 w-2 rounded-full" style={{ background: leagueColor(id) }} />{name}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {empty ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">
          No rugby games yet. <Link to="/subscriptions" className="text-brand hover:underline">Link a league to a subscription</Link>.
        </div>
      ) : null}
      <div className={cn('tvm-schedule', empty && 'hidden')}>
        <FullCalendar
          plugins={[themePlugin, dayGridPlugin, listPlugin]}
          initialView={window.matchMedia(NARROW).matches ? 'listMonth' : 'dayGridMonth'}
          headerToolbar={{ start: 'prev,next today', center: 'title', end: 'dayGridMonth,listMonth' }}
          buttons={{ dayGridMonth: { text: 'Month' }, listMonth: { text: 'List' } }}
          timeZone="local"
          firstDay={1}
          height="auto"
          dayMaxEvents={3}
          events={events}
          views={{ dayGrid: { listItemEventBeforeClass: 'display-none' } }}
          eventContent={(arg) => <GameEvent game={arg.event.extendedProps.game as ScheduleGame} hideScores={hideScores} />}
          eventClick={(arg) => open(arg.event.extendedProps.game as ScheduleGame)}
          datesSet={(d) => setRange((r) => (r?.start === d.startStr && r?.end === d.endStr ? r : { start: d.startStr, end: d.endStr }))}
        />
      </div>
      <SearchDialog game={searching} onClose={() => setSearching(null)} />
    </Page>
  )
}
