"""Rugby schedule: every fixture of subscribed leagues with its library status."""
from datetime import datetime, timedelta, timezone

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

import app.rugby.models as rm
from app.db.models import Base, Channel, MediaItem, MediaStatus, Subscription
from app.rugby.schedule import build_schedule, parse_range
from app.sync.plugins import PluginContext

UTC = timezone.utc
NOW = datetime(2026, 12, 15, 12, tzinfo=UTC)
SUB_A = 1


@pytest_asyncio.fixture
async def factory():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", poolclass=StaticPool)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    await engine.dispose()


@pytest_asyncio.fixture
def ctx(factory):
    return PluginContext(name="rugby", config={}, session_factory=factory)


def _sub(sid, date_from=None):
    return Subscription(id=sid, channel_id=1, enabled=True, storage_path="/tmp",
                        rename_template="{original}", date_from=date_from)


async def _seed(factory, now=NOW):
    d5 = now - timedelta(days=5)
    async with factory() as s:
        s.add(Channel(id=1, tg_id=1, title="c"))
        s.add(rm.RugbyLeague(id=1, slug="prem", name="Prem"))
        s.add(rm.RugbyLeague(id=2, slug="other", name="Other"))
        await s.flush()
        s.add(_sub(SUB_A))
        await s.flush()
        s.add(rm.RugbySubscription(subscription_id=SUB_A, league_id=1))
        dates = {1: now + timedelta(days=2), 2: now - timedelta(hours=1),
                 10: now - timedelta(days=90), 11: None}
        for fid in range(1, 12):
            s.add(rm.RugbyFixture(id=fid, league_id=1, season="2026", round="1",
                                  date=dates.get(fid, d5), home_name=f"H{fid} Rugby",
                                  away_name=f"A{fid}", home_score=24, away_score=17))
        s.add(rm.RugbyFixture(id=20, league_id=2, season="2026", date=d5,
                              home_name="X", away_name="Y"))
        await s.flush()
        for mid, fid, mstatus, status in ((50, 3, "auto", MediaStatus.DOWNLOADED),
                                          (51, 4, "confirmed", MediaStatus.QUEUED),
                                          (52, 5, "needs_review", MediaStatus.DOWNLOADED)):
            s.add(MediaItem(id=mid, channel_id=1, tg_msg_id=mid, status=status, date_posted=d5))
            await s.flush()
            s.add(rm.RugbyMatch(media_id=mid, fixture_id=fid, confidence=1.0, status=mstatus))
        s.add(rm.RugbyWantedState(fixture_id=7, gave_up=True))
        s.add(rm.RugbyWantedState(fixture_id=8, last_searched_at=now - timedelta(days=1)))
        s.add(rm.RugbyWantedState(fixture_id=9, dismissed=True))
        await s.commit()


def _statuses(rows):
    return {r["fixture_id"]: r["status"] for r in rows}


@pytest.mark.asyncio
async def test_statuses(ctx, factory):
    await _seed(factory)
    rows = await build_schedule(ctx.session, NOW - timedelta(days=60), NOW + timedelta(days=3), now=NOW)
    assert _statuses(rows) == {
        1: "upcoming", 2: "live", 3: "downloaded", 4: "queued", 5: "review",
        6: "missing", 7: "not_found", 8: "searching", 9: "dismissed"}
    row3 = next(r for r in rows if r["fixture_id"] == 3)
    assert row3["media_id"] == 50 and row3["league"] == "Prem"
    assert (row3["home_score"], row3["away_score"]) == (24, 17)
    assert all(r["subscription_id"] == SUB_A for r in rows)
    assert [r["date"] for r in rows] == sorted(r["date"] for r in rows)


@pytest.mark.asyncio
async def test_old_game_outside_wanted_window_is_not_in_library(ctx, factory):
    await _seed(factory)
    rows = await build_schedule(ctx.session, NOW - timedelta(days=95), NOW - timedelta(days=35), now=NOW)
    assert _statuses(rows) == {10: "not_in_library"}


@pytest.mark.asyncio
async def test_sub_date_from_narrows_window(ctx, factory):
    await _seed(factory)
    async with factory() as s:
        (await s.get(Subscription, SUB_A)).date_from = NOW - timedelta(days=3)
        await s.commit()
    rows = await build_schedule(ctx.session, NOW - timedelta(days=60), NOW + timedelta(days=3), now=NOW)
    assert _statuses(rows)[6] == "not_in_library"


@pytest.mark.asyncio
async def test_multi_sub_league_uses_widest_window(ctx, factory):
    await _seed(factory)
    async with factory() as s:
        (await s.get(Subscription, SUB_A)).date_from = NOW - timedelta(days=3)
        s.add(_sub(2))
        await s.flush()
        s.add(rm.RugbySubscription(subscription_id=2, league_id=1))
        await s.commit()
    rows = await build_schedule(ctx.session, NOW - timedelta(days=60), NOW + timedelta(days=3), now=NOW)
    assert _statuses(rows)[6] == "missing"
    assert {r["subscription_id"] for r in rows} == {1}


@pytest.mark.asyncio
async def test_range_is_half_open_and_offset_aware(ctx, factory):
    await _seed(factory)
    async with factory() as s:
        s.add(rm.RugbyFixture(id=29, league_id=1, season="2026",  # Nov 30 23:30 local
                              date=datetime(2026, 12, 1, 4, 30, tzinfo=UTC)))
        s.add(rm.RugbyFixture(id=30, league_id=1, season="2026",  # Dec 1 00:30 local
                              date=datetime(2026, 12, 1, 5, 30, tzinfo=UTC)))
        s.add(rm.RugbyFixture(id=31, league_id=1, season="2026",
                              date=datetime(2026, 12, 2, 5, tzinfo=UTC)))  # == end
        await s.commit()
    start, end = parse_range("2026-12-01T00:00:00-05:00", "2026-12-02T00:00:00-05:00")
    rows = await build_schedule(ctx.session, start, end, now=NOW)
    assert [r["fixture_id"] for r in rows] == [30]


@pytest.mark.asyncio
async def test_no_subscriptions_returns_empty(ctx, factory):
    async with factory() as s:
        s.add(rm.RugbyLeague(id=1, slug="prem", name="Prem"))
        s.add(rm.RugbyFixture(id=1, league_id=1, season="2026", date=NOW))
        await s.commit()
    assert await build_schedule(ctx.session, NOW - timedelta(days=1), NOW + timedelta(days=1), now=NOW) == []


def test_parse_range_rejects_bad_ranges():
    with pytest.raises(ValueError):
        parse_range("2026-12-02", "2026-12-01")
    with pytest.raises(ValueError):
        parse_range("2026-01-01", "2026-03-05")  # 63 days
    with pytest.raises(ValueError):
        parse_range("not-a-date", "2026-03-05")
    s, e = parse_range("2026-12-01T00:00:00", "2026-12-31T00:00:00")
    assert s.tzinfo is not None and e - s == timedelta(days=30)
