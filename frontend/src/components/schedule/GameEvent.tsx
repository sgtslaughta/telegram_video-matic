import { AlertCircle, CheckCircle2, Circle, Clock, Eye, Loader, Radio, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { leagueColor, scoreText, shortTeam, type ScheduleGame, type ScheduleStatus } from './data'

const ICON: Record<ScheduleStatus, [LucideIcon, string, string]> = {
  downloaded: [CheckCircle2, 'text-ok', 'In library'],
  queued: [Loader, 'text-brand', 'Downloading'],
  review: [Eye, 'text-warn', 'Needs review'],
  missing: [AlertCircle, 'text-destructive', 'Missing'],
  searching: [AlertCircle, 'text-destructive', 'Searching'],
  not_found: [AlertCircle, 'text-destructive', 'Not found'],
  dismissed: [Circle, 'text-muted-foreground', 'Dismissed'],
  not_in_library: [Circle, 'text-muted-foreground', 'Not in library'],
  upcoming: [Clock, 'text-muted-foreground', 'Upcoming'],
  live: [Radio, 'text-destructive', 'Live'],
}

/** Statuses whose click opens the details popover (others navigate/search). */
export const POPOVER_STATUSES: ScheduleStatus[] = ['upcoming', 'live', 'queued']

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function GameEvent({ game, hideScores }: { game: ScheduleGame; hideScores: boolean }) {
  const [Icon, tone, label] = ICON[game.status]
  const score = scoreText(game, hideScores)
  const teams = `${shortTeam(game.home)} v ${shortTeam(game.away)}`
  const body = (
    <div
      className="flex w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-sm border-l-[3px] py-px pl-1.5 pr-1 text-[12px] leading-4 text-foreground"
      style={{ borderLeftColor: leagueColor(game.league_id) }}
      title={`${game.league ?? ''} · ${teams} · ${label}`}
    >
      <Icon className={cn('h-3 w-3 shrink-0', tone)} aria-label={label} />
      <span className="shrink-0 tabular-nums text-muted-foreground">{time(game.date)}</span>
      <span className="min-w-0 flex-1 truncate">{teams}</span>
      {score && <span className="shrink-0 font-medium tabular-nums">{score}</span>}
    </div>
  )
  if (!POPOVER_STATUSES.includes(game.status)) return body
  return (
    <Popover>
      <PopoverTrigger asChild><button type="button" className="w-full text-left">{body}</button></PopoverTrigger>
      <PopoverContent className="w-64 text-[13px]" align="start">
        <p className="font-medium">{game.home} v {game.away}</p>
        <p className="mt-1 text-muted-foreground">
          {game.league}{game.round ? ` · Round ${game.round}` : ''}
        </p>
        <p className="mt-2">
          {new Date(game.date).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </p>
        {game.venue && <p className="text-muted-foreground">{game.venue}</p>}
        <p className={cn('mt-2 flex items-center gap-1.5', tone)}><Icon className="h-3.5 w-3.5" />{label}</p>
        {score && <p className="mt-1 font-medium tabular-nums">{score}</p>}
      </PopoverContent>
    </Popover>
  )
}
