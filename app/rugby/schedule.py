"""Rugby schedule: every fixture of subscribed leagues in a date range, each
with its library status (the calendar page's single data source)."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.db.models import MediaItem, MediaStatus, Subscription
from app.rugby.models import (RugbyFixture, RugbyLeague, RugbyMatch,
                              RugbySubscription, RugbyWantedState)

UTC = timezone.utc
MAX_RANGE = timedelta(days=62)
LIVE_WINDOW = timedelta(hours=3)   # same played-cutoff list_wanted uses
LOOKBACK = timedelta(days=60)      # same default window list_wanted uses
_ACTIVE = {MediaStatus.QUEUED, MediaStatus.DOWNLOADING, MediaStatus.PENDING}


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


def parse_range(start: str, end: str) -> tuple[datetime, datetime]:
    """ISO 8601 range (offset optional; naive = UTC) -> UTC datetimes.
    Raises ValueError when unparseable, empty/backwards or over 62 days."""
    s, e = _utc(datetime.fromisoformat(start)), _utc(datetime.fromisoformat(end))
    if e <= s:
        raise ValueError("end must be after start")
    if e - s > MAX_RANGE:
        raise ValueError("range must be at most 62 days")
    return s, e


def _status(fx_date, now, window_start, matches, media, ws) -> tuple[str, int | None]:
    if fx_date > now:
        return "upcoming", None
    filed = [m.media_id for m in matches if m.status in ("auto", "confirmed")]
    done = next((mid for mid in filed if media.get(mid) == MediaStatus.DOWNLOADED), None)
    if done is not None:
        return "downloaded", done
    if any(media.get(mid) in _ACTIVE for mid in filed):
        return "queued", None
    if fx_date > now - LIVE_WINDOW:
        return "live", None
    if any(m.status == "needs_review" for m in matches):
        return "review", None
    if fx_date < window_start:
        return "not_in_library", None
    if ws is not None:
        if ws.dismissed:
            return "dismissed", None
        if ws.gave_up:
            return "not_found", None
        if ws.last_searched_at:
            return "searching", None
    return "missing", None


async def build_schedule(session_factory, start: datetime, end: datetime,
                         now: datetime | None = None) -> list[dict]:
    """Fixtures with start <= date < end in leagues linked to a rugby
    subscription. Bulk queries only — never one per fixture."""
    now = _utc(now) if now else datetime.now(UTC)
    lookback = now - LOOKBACK
    async with session_factory() as s:
        links = (await s.execute(
            select(RugbySubscription.league_id, Subscription.id, Subscription.date_from)
            .join(Subscription, Subscription.id == RugbySubscription.subscription_id)
        )).all()
        if not links:
            return []
        # Widest wanted window across a league's subs; lowest sub id for search.
        window: dict[int, datetime] = {}
        sub_for: dict[int, int] = {}
        for league_id, sub_id, date_from in links:
            w = max(_utc(date_from), lookback) if date_from else lookback
            window[league_id] = min(window.get(league_id, w), w)
            sub_for[league_id] = min(sub_for.get(league_id, sub_id), sub_id)

        fixtures = (await s.execute(
            select(RugbyFixture).where(
                RugbyFixture.league_id.in_(window), RugbyFixture.date.is_not(None),
                RugbyFixture.date >= start, RugbyFixture.date < end)
            .order_by(RugbyFixture.date)
        )).scalars().all()
        if not fixtures:
            return []
        fids = [f.id for f in fixtures]
        names = dict((await s.execute(
            select(RugbyLeague.id, RugbyLeague.name).where(RugbyLeague.id.in_(window)))).all())
        matches: dict[int, list] = {}
        for m in (await s.execute(select(RugbyMatch).where(
                RugbyMatch.fixture_id.in_(fids),
                RugbyMatch.status.in_(("auto", "confirmed", "needs_review"))))).scalars():
            matches.setdefault(m.fixture_id, []).append(m)
        mids = [m.media_id for ms in matches.values() for m in ms]
        media = dict((await s.execute(
            select(MediaItem.id, MediaItem.status).where(MediaItem.id.in_(mids)))).all()) if mids else {}
        wanted = {w.fixture_id: w for w in (await s.execute(
            select(RugbyWantedState).where(RugbyWantedState.fixture_id.in_(fids)))).scalars()}

    rows = []
    for f in fixtures:
        date = _utc(f.date)  # type: ignore[arg-type]  # NULL dates filtered in SQL
        status, media_id = _status(date, now, window[f.league_id], matches.get(f.id, []),
                                   media, wanted.get(f.id))
        rows.append({
            "fixture_id": f.id, "league_id": f.league_id, "league": names.get(f.league_id),
            "season": f.season, "round": f.round, "date": date.isoformat(),
            "home": f.home_name, "away": f.away_name, "venue": f.venue,
            "home_score": f.home_score, "away_score": f.away_score,
            "status": status, "media_id": media_id, "subscription_id": sub_for[f.league_id],
        })
    return rows
