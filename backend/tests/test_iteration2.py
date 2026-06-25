"""
CoinClash Iteration 2 backend tests:
- Notifications (list, mark single, mark all)
- Invite notifications on create_bet w/ invited_username
- bet_settled notification on join
- SSE /api/events (auth, hello, ping, bet_created broadcast, filtered notification)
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


def _new_user_payload(prefix="u"):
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
    payload = payload or _new_user_payload()
    r = s.post(f"{API}/auth/register", json=payload)
    assert r.status_code == 200, r.text
    return r, payload


# -------------------- NOTIFICATIONS --------------------
class TestNotifications:
    def test_list_empty_for_new_user(self):
        s = _session()
        _register(s)
        r = s.get(f"{API}/notifications")
        assert r.status_code == 200
        body = r.json()
        assert "notifications" in body and "unread" in body
        assert body["unread"] == 0
        assert body["notifications"] == []

    def test_invite_creates_notification_for_invitee(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        # A invites B
        bet = sa.post(f"{API}/bets", json={
            "game": "coinflip", "creator_choice": "heads", "stake": 50,
            "invited_username": pb["username"],
        }).json()["bet"]
        # B should now have an unread invite notification with payload.bet_id == bet.id
        r = sb.get(f"{API}/notifications").json()
        assert r["unread"] >= 1
        invite = next((n for n in r["notifications"] if n["type"] == "invite"), None)
        assert invite is not None, r
        assert invite["payload"].get("bet_id") == bet["id"]
        assert invite["read"] is False
        # A should have no notifications from this action
        ra = sa.get(f"{API}/notifications").json()
        assert all(n["type"] != "invite" for n in ra["notifications"])

    def test_join_creates_bet_settled_notification_for_creator(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        bet = sa.post(f"{API}/bets", json={
            "game": "coinflip", "creator_choice": "heads", "stake": 30,
        }).json()["bet"]
        join = sb.post(f"{API}/bets/{bet['id']}/join", json={}).json()["bet"]
        # A should now see a bet_settled notification
        r = sa.get(f"{API}/notifications").json()
        n = next((n for n in r["notifications"] if n["type"] == "bet_settled"), None)
        assert n is not None, r
        assert n["payload"].get("bet_id") == bet["id"]
        # message should mention win/lose/draw
        msg = n["message"].lower()
        assert any(k in msg for k in ("won", "lost", "draw"))

    def test_mark_single_read_decrements_unread(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        sa.post(f"{API}/bets", json={
            "game": "coinflip", "creator_choice": "heads", "stake": 10,
            "invited_username": pb["username"],
        })
        r1 = sb.get(f"{API}/notifications").json()
        nid = r1["notifications"][0]["id"]
        before = r1["unread"]
        ok = sb.post(f"{API}/notifications/{nid}/read")
        assert ok.status_code == 200
        r2 = sb.get(f"{API}/notifications").json()
        assert r2["unread"] == before - 1
        target = next(n for n in r2["notifications"] if n["id"] == nid)
        assert target["read"] is True

    def test_mark_all_read(self):
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        # Generate two invite notifications for B
        for _ in range(2):
            sa.post(f"{API}/bets", json={
                "game": "coinflip", "creator_choice": "heads", "stake": 10,
                "invited_username": pb["username"],
            })
        r1 = sb.get(f"{API}/notifications").json()
        assert r1["unread"] >= 2
        ok = sb.post(f"{API}/notifications/read-all")
        assert ok.status_code == 200
        r2 = sb.get(f"{API}/notifications").json()
        assert r2["unread"] == 0
        assert all(n["read"] for n in r2["notifications"])

    def test_notifications_require_auth(self):
        r = requests.get(f"{API}/notifications")
        assert r.status_code == 401


# -------------------- SSE --------------------
class TestSSE:
    def test_sse_requires_auth(self):
        # No cookie => 401
        r = requests.get(f"{API}/events", stream=True, timeout=5)
        assert r.status_code == 401
        r.close()

    def test_sse_hello_and_broadcast(self):
        """Subscriber sees 'hello', then a 'bet_created' event when someone else creates a bet."""
        sa = _session()
        _register(sa)
        sb = _session()
        _register(sb)

        cookies = sa.cookies
        events = []
        stop = threading.Event()

        def reader():
            with requests.get(f"{API}/events", stream=True, cookies=cookies, timeout=15) as resp:
                assert resp.status_code == 200, resp.text
                for raw in resp.iter_lines(decode_unicode=True):
                    if stop.is_set():
                        break
                    if not raw:
                        continue
                    if raw.startswith("data: "):
                        try:
                            events.append(json.loads(raw[6:]))
                        except Exception:
                            pass
                        if len(events) >= 2:
                            break

        t = threading.Thread(target=reader, daemon=True)
        t.start()
        time.sleep(1.0)  # let subscription register
        # B creates a public bet -> broadcast bet_created
        bet = sb.post(f"{API}/bets", json={
            "game": "coinflip", "creator_choice": "heads", "stake": 10,
        }).json()["bet"]
        # Wait for events
        t.join(timeout=10)
        stop.set()
        types = [e.get("type") for e in events]
        assert "hello" in types, types
        assert "bet_created" in types, types
        bc = next(e for e in events if e["type"] == "bet_created")
        assert bc["payload"]["id"] == bet["id"]

    def test_sse_notification_filtered_to_recipient(self):
        """A subscribes; C creates an invite to B (not A). A should NOT receive that notification event."""
        sa = _session()
        _, pa = _register(sa)
        sb = _session()
        _, pb = _register(sb)
        sc = _session()
        _, pc = _register(sc)

        a_events, b_events = [], []
        stop = threading.Event()

        def reader(cookies, sink):
            try:
                with requests.get(f"{API}/events", stream=True, cookies=cookies, timeout=15) as resp:
                    for raw in resp.iter_lines(decode_unicode=True):
                        if stop.is_set():
                            break
                        if raw and raw.startswith("data: "):
                            try:
                                sink.append(json.loads(raw[6:]))
                            except Exception:
                                pass
            except Exception:
                pass

        ta = threading.Thread(target=reader, args=(sa.cookies, a_events), daemon=True)
        tb = threading.Thread(target=reader, args=(sb.cookies, b_events), daemon=True)
        ta.start(); tb.start()
        time.sleep(1.0)
        # C invites B
        sc.post(f"{API}/bets", json={
            "game": "coinflip", "creator_choice": "heads", "stake": 10,
            "invited_username": pb["username"],
        })
        time.sleep(2.5)
        stop.set()

        # B should receive a 'notification' event of type invite; A should NOT
        b_notifs = [e for e in b_events if e.get("type") == "notification"]
        a_notifs = [e for e in a_events if e.get("type") == "notification"]
        assert any(n["payload"].get("type") == "invite" for n in b_notifs), b_events
        assert not any(n["payload"].get("type") == "invite" for n in a_notifs), a_events


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
