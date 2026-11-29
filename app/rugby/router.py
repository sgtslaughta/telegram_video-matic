"""Rugby plugin HTTP API, mounted by the host under /api/plugins/rugby.

Handlers resolve the live RugbyService off the plugin host so the router stays a
thin shell over the service. Auth reuses the app-wide require_app_auth.
"""

from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel

from app.api.deps import require_app_auth

router = APIRouter(
    prefix="/api/plugins/rugby",
    tags=["rugby"],
    dependencies=[Depends(require_app_auth)],
)


def _service(request: Request):
    host = getattr(request.app.state, "plugin_host", None)
    entry = host._entry("rugby") if host else None
    if entry is None:
        raise HTTPException(status_code=503, detail="Rugby plugin not loaded")
    return entry.instance.service


def _start(request: Request, name: str, dry_run: bool):
    """Mark a maintenance job running so /reports polling never shows the
    previous run's result as this one's. The job replaces it when done."""
    svc = _service(request)
    if (svc.reports.get(name) or {}).get("running"):
        raise HTTPException(status_code=409, detail=f"{name} already running")
    svc.reports[name] = {"running": True, "dry_run": dry_run, "done": 0, "total": 0}
    return svc


async def _run(svc, name: str, job, **kw):
    """Run a job; if it dies, end its report as failed instead of leaving it
    "running" forever (the UI polls until running is false)."""
    try:
        await job(**kw)
    except Exception as ex:  # noqa: BLE001 - surfaced via the report
        svc.reports[name] = {"running": False, "error": str(ex)}
        raise
    finally:
        rep = svc.reports.get(name) or {}
        if rep.get("running"):
            svc.reports[name] = {**rep, "running": False}


class MatchPatch(BaseModel):
    status: str | None = None
    fixture_id: int | None = None


class SubLeague(BaseModel):
    league_id: int | None = None          # legacy single-league form
    league_ids: list[int] | None = None   # one topic can carry several leagues


class PreviewRequest(BaseModel):
    league_id: int
    text: str


@router.get("/status")
async def status(request: Request):
    return await _service(request).status_snapshot()


@router.get("/leagues")
async def leagues(request: Request, tracked: bool | None = None):
    return await _service(request).list_leagues(tracked=tracked)


@router.post("/refresh")
async def refresh(request: Request, bg: BackgroundTasks):
    bg.add_task(_service(request).refresh_catalog)
    return {"scheduled": True}


@router.post("/reconcile")
async def reconcile(request: Request, bg: BackgroundTasks, dry_run: bool = False):
    """Move every rugby video to its league/Season folder (matched games by
    fixture, the rest by topic history) and rewrite Jellyfin metadata. Runs in
    the background; the result (the move plan on dry_run) lands in /reports."""
    svc = _start(request, "reconcile", dry_run)
    bg.add_task(_run, svc, "reconcile", svc.reconcile, dry_run=dry_run)
    return {"scheduled": True, "dry_run": dry_run}


@router.post("/rematch")
async def rematch(request: Request, bg: BackgroundTasks, dry_run: bool = False,
                  rescore: bool = False):
    """Retry matching for media with no match (rescore: also re-score `auto`
    rows, never `confirmed`), asking the API for missing fixtures, then file
    whatever lands. Result in /reports/rematch."""
    svc = _start(request, "rematch", dry_run)
    bg.add_task(_run, svc, "rematch", svc.rematch, dry_run=dry_run, rescore=rescore)
    return {"scheduled": True, "dry_run": dry_run, "rescore": rescore}


@router.post("/import")
async def import_library(request: Request, bg: BackgroundTasks,
                         dry_run: bool = False, root: str | None = None):
    """Adopt video files on disk that no download created (one topic per
    top-level folder), then match them. Nothing moves; run reconcile after."""
    svc = _start(request, "import", dry_run)
    bg.add_task(_run, svc, "import", svc.import_library, root=root, dry_run=dry_run)
    return {"scheduled": True, "dry_run": dry_run}


@router.get("/reports/{name}")
async def report(name: str, request: Request):
    """Last result of import / rematch / reconcile (404 until one has run)."""
    rep = _service(request).reports.get(name)
    if rep is None:
        raise HTTPException(status_code=404, detail="No report yet")
    return rep


@router.post("/rescan")
async def rescan(request: Request, bg: BackgroundTasks):
    """Manual 'Scan now': detect leagues from every channel's topic names +
    cached titles, refresh tracked leagues, then deep-fetch all."""
    bg.add_task(_service(request).rescan)
    return {"scheduled": True}


@router.post("/leagues/{league_id}/refresh")
async def refresh_league(league_id: int, request: Request, bg: BackgroundTasks):
    bg.add_task(_service(request).deep_fetch, league_id)
    return {"scheduled": True}


@router.get("/leagues/{league_id}/fixtures")
async def fixtures(league_id: int, request: Request, season: str | None = None):
    return await _service(request).list_fixtures(league_id, season=season)


@router.post("/channels/{channel_id}/autodetect")
async def autodetect(channel_id: int, request: Request, bg: BackgroundTasks):
    """Detect leagues from a channel's topic names + cached titles, deep-fetch them."""
    svc = _service(request)
    detected = await svc.detect_channel_leagues(channel_id)
    bg.add_task(svc.autofetch_channel, channel_id)
    return {"detected": detected, "scheduled": True}


@router.get("/enrichment")
async def enrichment(channel_id: int, request: Request):
    """Match data for a channel's media, keyed by tg_msg_id (for Browse cards/drawer)."""
    return await _service(request).enrichment(channel_id)


@router.get("/enrichment/by-media")
async def enrichment_by_media(request: Request, ids: str = ""):
    """Match data keyed by media_id for a comma-separated id list (Downloads)."""
    media_ids = [int(x) for x in ids.split(",") if x.strip().isdigit()]
    return await _service(request).enrichment_by_media(media_ids)


class EnrichMessage(BaseModel):
    tg_msg_id: int
    text: str | None = None
    date: datetime | None = None


class EnrichMessages(BaseModel):
    messages: list[EnrichMessage]


@router.post("/enrichment/messages")
async def enrichment_messages(body: EnrichMessages, request: Request,
                              bg: BackgroundTasks):
    """Enrich LIVE browsed messages (not cached), keyed by tg_msg_id. Matches
    locally now; schedules a targeted single lookup for any misses so they
    appear on the next load."""
    svc = _service(request)
    msgs = [{"tg_msg_id": m.tg_msg_id, "text": m.text, "date": m.date}
            for m in body.messages]
    result = await svc.enrich_messages(msgs)
    misses = [m for m in msgs if m["tg_msg_id"] not in result]
    if misses:
        bg.add_task(svc.ondemand_fill, misses)
    return {str(k): v for k, v in result.items()}


@router.post("/preview")
async def preview(body: PreviewRequest, request: Request):
    """Dry-run match for the subscription wizard preview."""
    return await _service(request).preview(body.league_id, body.text)


@router.get("/matches")
async def matches(request: Request, status: str | None = "needs_review"):
    return await _service(request).list_matches(status=status)


@router.patch("/matches/{media_id}")
async def patch_match(media_id: int, body: MatchPatch, request: Request):
    updated = await _service(request).update_match(
        media_id, status=body.status, fixture_id=body.fixture_id)
    if updated is None:
        raise HTTPException(status_code=404, detail="Match not found")
    return updated


@router.get("/subscriptions/{sub_id}")
async def get_subscription(sub_id: int, request: Request):
    """Leagues linked to this subscription (editor preselect). `league_id` is
    the first one, for older clients."""
    ids = await _service(request).get_subscription_leagues(sub_id)
    return {"league_id": ids[0] if ids else None, "league_ids": ids}


@router.put("/subscriptions/{sub_id}")
async def set_subscription(sub_id: int, body: SubLeague, request: Request,
                           bg: BackgroundTasks):
    svc = _service(request)
    ids = body.league_ids if body.league_ids is not None else (
        [body.league_id] if body.league_id is not None else [])
    before = set(await svc.get_subscription_leagues(sub_id))
    await svc.set_links(sub_id, ids)
    # Deep fetch can be slow; fetch newly linked leagues in the background.
    for lid in ids:
        if lid not in before:
            bg.add_task(svc.deep_fetch, lid)
    return {"ok": True, "league_id": ids[0] if ids else None, "league_ids": ids}


class GrabRequest(BaseModel):
    channel_id: int
    tg_msg_id: int


@router.get("/wanted")
async def wanted_list(request: Request):
    """List fixtures that need video: played, unmatched, not dismissed."""
    from app.rugby.wanted import WantedService
    svc = _service(request)
    wanted_svc = WantedService(svc.ctx)
    return await wanted_svc.list_wanted()


@router.get("/schedule")
async def schedule(request: Request, start: str, end: str):
    """Fixtures of subscribed leagues in [start, end) with library status."""
    from app.rugby.schedule import build_schedule, parse_range
    try:
        s, e = parse_range(start, end)
    except ValueError as ex:
        raise HTTPException(status_code=400, detail=str(ex)) from ex
    return await build_schedule(_service(request).ctx.session, s, e)


@router.post("/wanted/{fixture_id}/search")
async def wanted_search(fixture_id: int, request: Request, subscription_id: int | None = None):
    """Search Telegram for videos of a fixture."""
    from app.rugby.wanted import WantedService
    try:
        return await WantedService(_service(request).ctx).search_fixture(fixture_id, subscription_id)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except RuntimeError as e:
        raise HTTPException(503, str(e))


@router.post("/wanted/{fixture_id}/grab")
async def wanted_grab(fixture_id: int, body: GrabRequest, request: Request):
    """Queue a candidate message for download."""
    from app.rugby.wanted import WantedService
    try:
        return await WantedService(_service(request).ctx).grab_fixture(fixture_id, body.channel_id, body.tg_msg_id)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except RuntimeError as e:
        raise HTTPException(503, str(e))


@router.post("/wanted/{fixture_id}/dismiss")
async def wanted_dismiss(fixture_id: int, request: Request):
    """Dismiss a fixture from wanted list."""
    from app.rugby.wanted import WantedService
    svc = _service(request)
    wanted_svc = WantedService(svc.ctx)
    await wanted_svc.dismiss_fixture(fixture_id)
    return {"ok": True}
