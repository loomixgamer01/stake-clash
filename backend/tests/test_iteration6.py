"""
Iteration 6 backend tests — Dual lottery engine (color 30s + number 15s),
Stripe admin key, and quickplay regressions.
"""
import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stake-clash-2.preview.emergentagent.com").rstrip("/")


def _login(email, password):
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": password}, timeout=15)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["token"]


def _register(email, username, password="Passw0rd!"):
    r = requests.post(
        f"{BASE_URL}/api/auth/register",
        json={"email": email, "username": username, "password": password},
        timeout=15,
    )
    assert r.status_code in (200, 201), f"register: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin_token():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module")
def user_token():
    suffix = uuid.uuid4().hex[:8]
    email = f"TEST_iter6_{suffix}@coinclash.io"
    username = f"TEST_i6_{suffix}"
    return _register(email, username)



def _me_coins(tok):
    r = requests.get(f"{BASE_URL}/api/auth/me", headers=_h(tok), timeout=10).json()
    u = r.get("user", r)
    return u["coins"]


def _h(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


# --- Health ---
class TestHealth:
    def test_auth_me(self, admin_token):
        r = requests.get(f"{BASE_URL}/api/auth/me", headers=_h(admin_token), timeout=10)
        assert r.status_code == 200
        u = r.json().get("user", r.json())
        assert u["email"] == "admin@coinclash.io"
        assert u["role"] == "admin"


# --- Color lottery (30s) ---
class TestColorLottery:
    def test_current_period(self, user_token):
        r = requests.get(f"{BASE_URL}/api/lottery/current?game=color", headers=_h(user_token), timeout=10)
        assert r.status_code == 200
        d = r.json()
        assert "period" in d and "picks" in d and "live_bets" in d and "my_bets" in d
        p = d["period"]
        assert p["period_id"].startswith("C"), f"period id should start with C: {p['period_id']}"
        assert p["game"] == "color"
        assert 0 <= p["seconds_left"] <= 30
        # Live bots should seed picks quickly. Allow up to 3 retries.
        live = d["live_bets"]
        for _ in range(5):
            if live:
                break
            time.sleep(1)
            d = requests.get(f"{BASE_URL}/api/lottery/current?game=color", headers=_h(user_token), timeout=10).json()
            live = d["live_bets"]
        assert isinstance(live, list)

    def test_invalid_pick_400(self, user_token):
        r = requests.post(
            f"{BASE_URL}/api/lottery/bet",
            headers=_h(user_token),
            json={"game": "color", "pick": "purple", "stake": 10},
            timeout=10,
        )
        assert r.status_code == 400

    def test_place_color_bet_debits_balance(self, user_token):
        # Wait until we have ample seconds (>6s left so not locked)
        for _ in range(40):
            d = requests.get(f"{BASE_URL}/api/lottery/current?game=color", headers=_h(user_token), timeout=10).json()
            if d["period"]["seconds_left"] > 8 and not d["period"]["locked"]:
                break
            time.sleep(1)
        before = _me_coins(user_token)
        r = requests.post(
            f"{BASE_URL}/api/lottery/bet",
            headers=_h(user_token),
            json={"game": "color", "pick": "red", "stake": 5},
            timeout=10,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["ok"] is True
        assert body["period"]["period_id"].startswith("C")
        after = _me_coins(user_token)
        assert after == before - 5, f"balance not debited: {before}->{after}"

    def test_bet_locked_in_last_5s(self, user_token):
        # Wait for the period to enter lock window (seconds_to_lock == 0 and locked==True)
        # Be cautious: a new period starts after settlement; loop up to ~35s.
        deadline = time.time() + 40
        while time.time() < deadline:
            d = requests.get(f"{BASE_URL}/api/lottery/current?game=color", headers=_h(user_token), timeout=10).json()
            if d["period"]["locked"] and d["period"]["seconds_left"] > 0:
                r = requests.post(
                    f"{BASE_URL}/api/lottery/bet",
                    headers=_h(user_token),
                    json={"game": "color", "pick": "green", "stake": 5},
                    timeout=10,
                )
                assert r.status_code == 400, f"expected 400 lock, got {r.status_code} {r.text}"
                assert "lock" in r.text.lower()
                return
            time.sleep(1)
        pytest.skip("Could not catch lock window within deadline")


# --- Number lottery (15s) ---
class TestNumberLottery:
    def test_current_period(self, user_token):
        r = requests.get(f"{BASE_URL}/api/lottery/current?game=number", headers=_h(user_token), timeout=10)
        assert r.status_code == 200
        p = r.json()["period"]
        assert p["period_id"].startswith("N")
        assert p["game"] == "number"
        assert 0 <= p["seconds_left"] <= 15

    def test_invalid_pick_rejected(self, user_token):
        r = requests.post(
            f"{BASE_URL}/api/lottery/bet",
            headers=_h(user_token),
            json={"game": "number", "pick": "red", "stake": 5},
            timeout=10,
        )
        assert r.status_code == 400

    def test_place_number_bet(self, user_token):
        # Find a fresh window
        for _ in range(30):
            d = requests.get(f"{BASE_URL}/api/lottery/current?game=number", headers=_h(user_token), timeout=10).json()
            if d["period"]["seconds_left"] > 6 and not d["period"]["locked"]:
                break
            time.sleep(1)
        before = _me_coins(user_token)
        r = requests.post(
            f"{BASE_URL}/api/lottery/bet",
            headers=_h(user_token),
            json={"game": "number", "pick": "7", "stake": 5},
            timeout=10,
        )
        assert r.status_code == 200, r.text
        after = _me_coins(user_token)
        assert after == before - 5


# --- Engine: history populates after settling ---
class TestLotteryHistory:
    def test_color_history_populates(self, user_token):
        # 30s period — wait up to 70s for at least one settlement
        deadline = time.time() + 75
        while time.time() < deadline:
            r = requests.get(f"{BASE_URL}/api/lottery/history?game=color&limit=5", headers=_h(user_token), timeout=10)
            assert r.status_code == 200
            d = r.json()
            if len(d["periods"]) >= 1:
                p = d["periods"][0]
                assert "secret" in p and 0 <= p["secret"] <= 9
                assert p["color"] in ("red", "green", "violet")
                assert p["size"] in ("big", "small")
                assert p["period_id"].startswith("C")
                return
            time.sleep(3)
        pytest.fail("Color history did not populate within 75s")

    def test_number_history_populates(self, user_token):
        # 15s period — much faster
        deadline = time.time() + 40
        while time.time() < deadline:
            r = requests.get(f"{BASE_URL}/api/lottery/history?game=number&limit=5", headers=_h(user_token), timeout=10)
            assert r.status_code == 200
            d = r.json()
            if len(d["periods"]) >= 1:
                p = d["periods"][0]
                assert p["period_id"].startswith("N")
                assert 0 <= p["secret"] <= 9
                return
            time.sleep(2)
        pytest.fail("Number history did not populate within 40s")


# --- Admin Stripe key ---
class TestAdminStripe:
    def test_get_settings(self, admin_token):
        r = requests.get(f"{BASE_URL}/api/admin/settings", headers=_h(admin_token), timeout=10)
        assert r.status_code == 200
        d = r.json()
        assert "stripe_configured" in d
        assert "rtp" in d  # internal usage allowed in admin payload

    def test_set_stripe_key(self, admin_token):
        r = requests.put(
            f"{BASE_URL}/api/admin/stripe-key",
            headers=_h(admin_token),
            json={"stripe_api_key": "sk_test_demo_1234567890"},
            timeout=10,
        )
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True
        d = requests.get(f"{BASE_URL}/api/admin/settings", headers=_h(admin_token), timeout=10).json()
        assert d["stripe_configured"] is True
        assert "sk_test" in d.get("stripe_key_masked", "")

    def test_non_admin_blocked(self, user_token):
        r = requests.put(
            f"{BASE_URL}/api/admin/stripe-key",
            headers=_h(user_token),
            json={"stripe_api_key": "sk_test_should_fail"},
            timeout=10,
        )
        assert r.status_code in (401, 403)


# --- Quickplay regression ---
class TestQuickplay:
    def test_coinflip_quickplay(self, user_token):
        r = requests.post(
            f"{BASE_URL}/api/bets/quickplay",
            headers=_h(user_token),
            json={"game": "coinflip", "stake": 10, "choice": "heads"},
            timeout=10,
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert "won" in d or "winner_username" in d or "bet" in d

    def test_dice_quickplay(self, user_token):
        r = requests.post(
            f"{BASE_URL}/api/bets/quickplay",
            headers=_h(user_token),
            json={"game": "dice", "stake": 10, "choice": "high"},
            timeout=10,
        )
        assert r.status_code == 200, r.text


# --- SSE hello event ---
class TestSSE:
    def test_sse_hello(self, user_token):
        # Stream-read just the first event then close
        with requests.get(
            f"{BASE_URL}/api/events",
            headers={"Authorization": f"Bearer {user_token}"},
            stream=True,
            timeout=10,
        ) as r:
            assert r.status_code == 200
            buf = ""
            start = time.time()
            for line in r.iter_lines(decode_unicode=True):
                if line:
                    buf += line + "\n"
                if "hello" in buf or time.time() - start > 5:
                    break
            assert "hello" in buf, f"no hello event: {buf[:300]}"
