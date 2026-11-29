import {
  LayoutGrid, Rss, Compass, ArrowDownToLine, CalendarDays, History, HardDrive, Settings, type LucideIcon,
} from 'lucide-react'
import { useMemo } from 'react'
import { usePlugins } from '@/hooks/usePlugins'

export interface NavItem {
  label: string
  href: string
  icon: LucideIcon
  keys: string // "g o" style shortcut, second key
  plugin?: string // only shown in the sidebar while this plugin is enabled
}

export const NAV: NavItem[] = [
  { label: 'Overview', href: '/', icon: LayoutGrid, keys: 'o' },
  { label: 'Subscriptions', href: '/subscriptions', icon: Rss, keys: 's' },
  { label: 'Downloads', href: '/downloads', icon: ArrowDownToLine, keys: 'd' },
  { label: 'Schedule', href: '/schedule', icon: CalendarDays, keys: 'c', plugin: 'rugby' },
  { label: 'Browse', href: '/browse', icon: Compass, keys: 'b' },
  { label: 'Activity', href: '/activity', icon: History, keys: 'a' },
  { label: 'Storage', href: '/storage', icon: HardDrive, keys: 't' },
  { label: 'Settings', href: '/settings', icon: Settings, keys: ',' },
]

/** NAV minus items whose plugin is off (or still loading). Use everywhere NAV is shown or bound. */
export function useVisibleNav(): NavItem[] {
  const { data: plugins } = usePlugins()
  return useMemo(
    () => NAV.filter((n) => !n.plugin || !!plugins?.some((p) => p.name === n.plugin && p.enabled)),
    [plugins],
  )
}

export const isActive = (pathname: string, href: string) =>
  href === '/' ? pathname === '/' : pathname.startsWith(href)
