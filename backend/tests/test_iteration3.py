"""
CoinClash Iteration 3 backend tests:
- GET /api/presence list shape + auth
- SSE adds presence; closing connection removes presence
- SSE 'hello' payload contains online snapshot, others see presence_join / presence_leave
- /api/notifications pagination (skip/limit, total, has_more)
- /api/bets?scope=history pagination (skip/limit, total, has_more)
"""
import json
import os
import threading
import time
import uuid

import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else None
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")
                break
API = f"{BASE_URL}/api"


def _payload(prefix="u"):
    n = uuid.uuid4().hex[:8]
    return {
        "email": f"TEST_{prefix}_{n}@coinclash.io",
        "username": f"TEST{prefix}{n}",
        "password": "pass1234",
    }


def _session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _register(s, payload=None):
    payload = payload or _payload()
    r = s.post(f"{API}/auth/register", json=payload)
    assert r.status_code == 200, r.text
    return r, payload


def _sse_reader(cookies, sink, stop, max_events=50, timeout=15):
    """Background SSE consumer."""
    def run():
        try:
            with requests.get(f"{API}/events", stream=True, cookies=cookies, timeout=timeout) as resp:
                if resp.status_code != 200:
                    return
                for raw in resp.iter_lines(decode_unicode=True):
                    if stop.is_set():
                        break
                    if raw and raw.startswith("data: "):
                        try:
                            sink.append(json.loads(raw[6:]))
                        except Exception:
                            pass
                        if len(sink) >= max_events:
                            break
        except Exception:
            pass

    t = threading.Thread(target=run, daemon=True)
    t.start()
    return t


# -------------------- PRESENCE --------------------
class TestPresence:
    def test_presence_requires_auth(self):
        r = requests.get(f"{API}/presence")
        assert r.status_code == 401

    def test_presence_endpoint_shape(self):
        s = _session()
        _register(s)
        r = s.get(f"{API}/presence")
        assert r.status_code == 200
        body = r.json()
        assert "online" in body and isinstance(body["online"], list)
        for entry in body["online"]:
            assert "user_id" in entry and "username" in entry

    def test_sse_adds_and_removes_presence(self):
        sa = _session()
        _, pa = _register(sa)
        # Initially A should NOT be in presence (no SSE conn yet)
        before = sa.get(f"{API}/presence").json()["online"]
        assert not any(u["username"] == pa["username"] for u in before)

        events = []
        stop = threading.Event()
        t = _sse_reader(sa.cookies, events, stop, timeout=10)
        time.sleep(1.5)  # allow registration

        # A should now appear
        sb = _session()
        _register(sb)
        during = sb.get(f"{API}/presence").json()["online"]
        assert any(u["username"] == pa["username"] for u in during), during

        stop.set()
        t.join(timeout=10)
        # Give server time to detect disconnection (next loop iteration up to 20s; but cleanup happens on stream close)
        time.sleep(2.0)
        after = sb.get(f"{API}/presence").json()["online"]
        assert not any(u["username"] == pa["username"] for u in after), after

    def test_sse_hello_snapshot_and_join_leave(self):
        """B subscribes first; A joins (separate SSE), B should see presence_join; A leaves, B sees presence_leave."""
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)

        b_events = []
        b_stop = threading.Event()
        tb = _sse_reader(sb.cookies, b_events, b_stop, timeout=15)
        time.sleep(1.5)
        # First event should be 'hello' with snapshot
        assert any(e.get("type") == "hello" for e in b_events), b_events
        hello = next(e for e in b_events if e.get("type") == "hello")
        assert "online" in hello["payload"]
        assert isinstance(hello["payload"]["online"], list)

        # A subscribes → B should get presence_join for A
        a_events = []
        a_stop = threading.Event()
        ta = _sse_reader(sa.cookies, a_events, a_stop, timeout=15)
        time.sleep(2.0)
        joins = [e for e in b_events if e.get("type") == "presence_join" and e["payload"].get("username") == pa["username"]]
        assert joins, [e for e in b_events if e.get("type") in ("presence_join","presence_leave")]

        # A disconnects → B should get presence_leave
        # SSE loop checks is_disconnected only after wait_for queue.get times out (20s)
        # OR when next broadcast arrives. Trigger a broadcast to short-circuit.
        a_stop.set()
        ta.join(timeout=10)
        # Generate a broadcast to flush the SSE loop and detect A's disconnection
        sc = _session()
        _register(sc)
        sc.post(f"{API}/bets", json={"game": "coinflip", "creator_choice": "heads", "stake": 1})
        time.sleep(3.0)
        leaves = [e for e in b_events if e.get("type") == "presence_leave" and e["payload"].get("username") == pa["username"]]
        assert leaves, [e for e in b_events if e.get("type") in ("presence_join","presence_leave")]

        b_stop.set()
        tb.join(timeout=10)


# -------------------- NOTIFICATIONS PAGINATION --------------------
class TestNotificationsPagination:
    def test_pagination_skip_limit_total_has_more(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        # Generate 7 invite notifications for B
        for _ in range(7):
            r = sa.post(f"{API}/bets", json={
                "game": "coinflip", "creator_choice": "heads", "stake": 5,
                "invited_username": pb["username"],
            })
            assert r.status_code == 200, r.text

        r = sb.get(f"{API}/notifications?skip=0&limit=5").json()
        assert r["total"] >= 7
        assert len(r["notifications"]) == 5
        assert r["has_more"] is True
        assert r["unread"] >= 7

        ids_first = [n["id"] for n in r["notifications"]]
        r2 = sb.get(f"{API}/notifications?skip=5&limit=5").json()
        assert len(r2["notifications"]) >= 2  # at least 2 left
        ids_second = [n["id"] for n in r2["notifications"]]
        # Pages should not overlap
        assert not (set(ids_first) & set(ids_second))

        # If total == 7 exactly we generated, has_more on page 2 (skip=5) should be False
        if r2["total"] == 7:
            assert r2["has_more"] is False

    def test_default_pagination_returns_total(self):
        sa = _session()
        _register(sa)
        r = sa.get(f"{API}/notifications").json()
        assert "total" in r and "has_more" in r and "unread" in r


# -------------------- BETS HISTORY PAGINATION --------------------
class TestBetsHistoryPagination:
    def test_history_paginates(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        # generate 6 completed bets between A and B
        for _ in range(6):
            bet = sa.post(f"{API}/bets", json={
                "game": "coinflip", "creator_choice": "heads", "stake": 5,
            }).json()["bet"]
            j = sb.post(f"{API}/bets/{bet['id']}/join", json={})
            assert j.status_code == 200, j.text

        r = sa.get(f"{API}/bets?scope=history&skip=0&limit=4").json()
        assert r["total"] >= 6
        assert len(r["bets"]) == 4
        assert r["has_more"] is True

        r2 = sa.get(f"{API}/bets?scope=history&skip=4&limit=4").json()
        assert len(r2["bets"]) >= 2
        # No overlap
        a_ids = {b["id"] for b in r["bets"]}
        b_ids = {b["id"] for b in r2["bets"]}
        assert not (a_ids & b_ids)
        # All completed
        for b in r["bets"] + r2["bets"]:
            assert b["status"] == "completed"

    def test_open_scope_also_returns_total_has_more(self):
        sa = _session()
        _register(sa)
        r = sa.get(f"{API}/bets?scope=open&limit=5").json()
        assert "total" in r and "has_more" in r and "bets" in r


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
