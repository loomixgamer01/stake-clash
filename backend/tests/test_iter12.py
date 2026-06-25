"""Iter 12 regression tests.

Focus: GET /api/admin/lottery/live + interaction with /api/admin/lottery/override
+ existing endpoint regression sanity.
"""
import os
import secrets
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"


# --- Auth fixtures --------------------------------------------------------
@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin_session(admin_token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def user_session():
    """Fresh real user used to seed a non-bot lottery bet."""
    suffix = secrets.token_hex(4)
    email = f"TEST_iter12_{suffix}@example.com"
    username = f"TEST_iter12_{suffix}"
    payload = {"email": email, "username": username, "password": "Pa55word!"}
    r = requests.post(f"{API}/auth/register", json=payload)
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    s.username = username
    return s


# --- /admin/lottery/live: structure ---------------------------------------
class TestLiveStructure:
    def test_live_endpoint_requires_admin(self):
        r = requests.get(f"{API}/admin/lottery/live")
        assert r.status_code in (401, 403)

    def test_live_returns_items_array(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/live")
        assert r.status_code == 200, r.text
        data = r.json()
        assert "items" in data and isinstance(data["items"], list)
        # We expect at least one active period (color/number lotteries auto-tick)
        assert len(data["items"]) >= 1

    def test_each_item_has_required_keys(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/live")
        items = r.json()["items"]
        for it in items:
            for k in ("period_id", "game", "status", "ends_at", "seconds_left",
                      "totals", "outcomes", "override_secret"):
                assert k in it, f"missing key {k} on item {it.get('game')}"
            t = it["totals"]
            for k in ("by_pick", "total_stake", "real_stake", "bot_stake",
                      "real_bets", "bot_bets"):
                assert k in t, f"totals missing {k}"
            assert it["game"] in ("color", "number")
            assert it["status"] in ("open", "locked")

    def test_outcomes_exactly_10_digits(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/live")
        for it in r.json()["items"]:
            outs = it["outcomes"]
            assert len(outs) == 10, f"{it['game']} outcomes len = {len(outs)}"
            digits = [o["digit"] for o in outs]
            assert digits == list(range(10))
            for o in outs:
                assert o["color"] in ("red", "green", "violet")
                assert o["size"] in ("big", "small")
                assert isinstance(o["is_violet"], bool)
                assert isinstance(o["payout"], int)
                assert isinstance(o["house_pl"], int)


# --- /admin/lottery/live: P/L math + bot exclusion ------------------------
class TestLivePLMath:
    def _find(self, items, game):
        for it in items:
            if it["game"] == game:
                return it
        return None

    def test_house_pl_no_bets_means_zero_payout(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/live")
        for it in r.json()["items"]:
            real_stake = it["totals"]["real_stake"]
            for o in it["outcomes"]:
                # house_pl = real_stake - payout
                assert o["house_pl"] == real_stake - o["payout"], (
                    f"{it['game']} d{o['digit']} pl={o['house_pl']} stake={real_stake} payout={o['payout']}"
                )

    def test_real_user_bet_flows_into_real_stake_not_bot(self, admin_session, user_session):
        # Top up coins for the test user using admin /admin/users (if exists) — fall back to register-default coins (5000)
        # Place a small bet on RED in the current color period
        r = admin_session.get(f"{API}/admin/lottery/live")
        items = r.json()["items"]
        color = self._find(items, "color")
        assert color is not None, "no color period active"
        period_id = color["period_id"]
        if color["status"] != "open":
            pytest.skip("color period locked — re-run when open")

        STAKE = 10
        bet_payload = {"game": "color", "period_id": period_id, "pick": "red", "stake": STAKE}
        rb = user_session.post(f"{API}/lottery/bet", json=bet_payload)
        assert rb.status_code == 200, rb.text

        # Re-fetch live and verify real_stake bumped by STAKE
        r2 = admin_session.get(f"{API}/admin/lottery/live")
        color2 = self._find(r2.json()["items"], "color")
        # Same period_id? (period might have rolled)
        if color2["period_id"] != period_id:
            pytest.skip("period rolled mid-test")

        assert color2["totals"]["real_stake"] >= color["totals"]["real_stake"] + STAKE
        assert color2["totals"]["real_bets"] >= color["totals"]["real_bets"] + 1
        # Bot totals must not have changed
        assert color2["totals"]["bot_stake"] == color["totals"]["bot_stake"]
        assert color2["totals"]["bot_bets"] == color["totals"]["bot_bets"]
        # by_pick must include 'red'
        assert "red" in color2["totals"]["by_pick"]
        assert color2["totals"]["by_pick"]["red"]["real_stake"] >= STAKE

        # And per-digit P/L: digits that are RED (1,3,7,9) should have payout > 0
        red_digits = (2, 4, 6, 8)  # per COLOR_RED in server.py
        red_outcomes = [o for o in color2["outcomes"] if o["digit"] in red_digits]
        for o in red_outcomes:
            assert o["payout"] > 0, f"RED digit {o['digit']} should have payout>0 after a RED bet"


# --- override interaction ------------------------------------------------
class TestOverrideRegression:
    def test_override_set_and_reflected_in_live(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/live")
        items = r.json()["items"]
        if not items:
            pytest.skip("no active periods")
        target = items[0]
        period_id = target["period_id"]

        # Set override secret = 5
        rs = admin_session.post(
            f"{API}/admin/lottery/override",
            json={"period_id": period_id, "secret": 5},
        )
        assert rs.status_code == 200, rs.text

        # Re-fetch /live
        r2 = admin_session.get(f"{API}/admin/lottery/live")
        for it in r2.json()["items"]:
            if it["period_id"] == period_id:
                assert it["override_secret"] == 5
                break
        else:
            pytest.skip("period rolled before recheck")

        # Cleanup: clear it
        rc = admin_session.post(
            f"{API}/admin/lottery/override",
            json={"period_id": period_id, "secret": ""},
        )
        assert rc.status_code == 200

    def test_override_invalid_secret_rejected(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/live")
        items = r.json()["items"]
        if not items:
            pytest.skip("no active periods")
        period_id = items[0]["period_id"]
        rs = admin_session.post(
            f"{API}/admin/lottery/override",
            json={"period_id": period_id, "secret": 99},
        )
        assert rs.status_code == 400


# --- seconds_left countdown ----------------------------------------------
class TestSecondsLeftCountdown:
    def test_seconds_left_decreases_over_time(self, admin_session):
        r1 = admin_session.get(f"{API}/admin/lottery/live")
        items1 = r1.json()["items"]
        if not items1:
            pytest.skip("no active periods")
        time.sleep(2.5)
        r2 = admin_session.get(f"{API}/admin/lottery/live")
        items2 = {it["period_id"]: it for it in r2.json()["items"]}
        decreased_any = False
        for it in items1:
            pid = it["period_id"]
            if pid in items2:
                # Same period — seconds_left should drop by ~2 (allow tolerance)
                diff = it["seconds_left"] - items2[pid]["seconds_left"]
                if 1 <= diff <= 4:
                    decreased_any = True
        assert decreased_any, "no period showed expected ~2s decrease in seconds_left"
