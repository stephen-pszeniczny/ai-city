"""Web route for belt events (the data rockets the page flies).

    GET /api/belt/events?after=<id>&mode=<mode>   {"events": [{"id", "route"}], "latest": id, "mode": "sample"|"personal"}

Only an id and a route per event, at most 20, oldest first. No Touch ID check, like
xp_routes: the answer holds nothing from any record. The page asks for the newest id
once and then polls with it. The GET only reads. The database is the app's current mode
(Sample or Personal); `mode` only keeps the page's cached answers apart. The reply
names the mode it read (the mode name only), so a page whose cached mode lags a switch can
drop the answer.
"""

from typing import Annotated

from fastapi import APIRouter, FastAPI, Query, Request

from aicity.belt_events import BeltEventStore
from aicity.db import DbKind, db_path, open_database

router = APIRouter(prefix="/api/belt")


@router.get("/events")
def get_events(
    request: Request,
    after: Annotated[int, Query(ge=0, le=2**62)] = 0,
    mode: str | None = None,  # not used by the server, see the module note
) -> dict:
    # Read once, so a mode switch during the request can't mix the two databases.
    kind = DbKind(request.app.state.db_kind)
    conn = open_database(db_path(kind), kind)
    try:
        store = BeltEventStore(conn, request.app.state.clock)
        return {"events": store.after(after), "latest": store.latest_id(), "mode": kind.value}
    finally:
        conn.close()


def register(app: FastAPI) -> None:
    app.include_router(router)
