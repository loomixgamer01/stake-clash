"""Iteration 5: Auth Bearer header support, ?next= login redirect (backend portion only),
nav rename + new-tab arena are frontend concerns. Backend regression: ensure all prior
endpoints still pass with cookie OR Bearer auth.
"""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
API = f"{BASE_URL}/api"


def _register():
    suffix = uuid.uuid4().hex[:8]
    payload = {
        "email": f"TEST_iter5_{suffix}@coinclash.io",
        "username": f"iter5_{suffix}",
        "password": "Passw0rd!",
    }
    r = requests.post(f"{API}/auth/register", json=payload)
    assert r.status_code in (200, 201), r.text
    data = r.json()
    # Token must be in response so the frontend can localStorage-cache it
    assert "token" in data or "access_token" in data, f"register response must contain token: {data}"
    token = data.get("token") or data.get("access_token")
    return payload, token


# --- AUTH: Bearer header alone (no cookie) ---
class TestBearerAuth:
    def test_register_returns_token(self):
        _, token = _register()
        assert isinstance(token, str) and len(token) > 10

    def test_me_with_bearer_only_no_cookie(self):
        payload, token = _register()
        # Brand new requests Session => NO cookie. Only Authorization header.
        s = requests.Session()
        r = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 200, r.text
        me = r.json().get("user", r.json())
        assert me["email"].lower() == payload["email"].lower()
        assert me["username"] == payload["username"]

    def test_me_without_any_auth_returns_401(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_login_returns_token_and_works_with_bearer(self):
        payload, _ = _register()
        # Fresh login
        s = requests.Session()
        r = s.post(f"{API}/auth/login", json={"email": payload["email"], "password": payload["password"]})
        assert r.status_code == 200, r.text
        data = r.json()
        token = data.get("token") or data.get("access_token")
        assert token, f"login response must contain token: {data}"
        # Use Bearer only via a *different* Session to prove cookie is not required
        s2 = requests.Session()
        r2 = s2.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 200, r2.text
        assert r2.json().get("user", r2.json())["email"].lower() == payload["email"].lower()

    def test_admin_login_with_bearer(self):
        r = requests.post(f"{API}/auth/login", json={"email": "admin@coinclash.io", "password": "admin123"})
        assert r.status_code == 200, r.text
        token = r.json().get("token") or r.json().get("access_token")
        assert token
        s = requests.Session()
        r2 = s.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 200
        assert r2.json().get("user", r2.json())["role"] == "admin"

    def test_logout_invalidates_cookie_session(self):
        """After logout the cookie session must be cleared (Bearer token may still be
        independently valid by design — JWT stateless — that's acceptable). Verify cookie
        flow: login via session (cookie) → /me 200 → logout → /me 401."""
        payload, _ = _register()
        s = requests.Session()
        r = s.post(f"{API}/auth/login", json={"email": payload["email"], "password": payload["password"]})
        assert r.status_code == 200
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 200
        r = s.post(f"{API}/auth/logout")
        assert r.status_code in (200, 204)
        # Without auth header AND with cookie cleared, /me must 401
        r = s.get(f"{API}/auth/me")
        assert r.status_code == 401


# --- Regression smoke for core endpoints using Bearer-only ---
class TestRegressionBearer:
    @pytest.fixture(scope="class")
    def user_ctx(self):
        payload, token = _register()
        h = {"Authorization": f"Bearer {token}"}
        return {"payload": payload, "token": token, "headers": h}

    @pytest.fixture(scope="class")
    def admin_headers(self):
        r = requests.post(f"{API}/auth/login", json={"email": "admin@coinclash.io", "password": "admin123"})
        assert r.status_code == 200
        token = r.json().get("token") or r.json().get("access_token")
        return {"Authorization": f"Bearer {token}"}

    def test_lobby_open_bets(self, user_ctx):
        r = requests.get(f"{API}/bets?scope=open", headers=user_ctx["headers"])
        assert r.status_code == 200
        data = r.json()
        assert "bets" in data and isinstance(data["bets"], list)

    def test_create_coinflip_bet(self, user_ctx):
        r = requests.post(
            f"{API}/bets",
            headers=user_ctx["headers"],
            json={"game": "coinflip", "stake": 50, "creator_choice": "heads"},
        )
        assert r.status_code in (200, 201), r.text
        bet = r.json().get("bet") or r.json()
        assert bet["game"] == "coinflip"
        assert bet["stake"] == 50

    def test_quickplay_coinflip(self, user_ctx):
        r = requests.post(
            f"{API}/bets/quickplay",
            headers=user_ctx["headers"],
            json={"game": "coinflip", "stake": 10, "choice": "heads"},
        )
        assert r.status_code in (200, 201), r.text
        bet = r.json().get("bet") or r.json()
        assert bet["status"] == "completed"
        assert bet["game"] == "coinflip"
        # Verify GET to confirm persistence
        bid = bet["id"]
        r2 = requests.get(f"{API}/bets/{bid}", headers=user_ctx["headers"])
        assert r2.status_code == 200
        assert (r2.json().get("bet") or r2.json())["id"] == bid

    def test_notifications(self, user_ctx):
        r = requests.get(f"{API}/notifications", headers=user_ctx["headers"])
        assert r.status_code == 200

    def test_leaderboard(self, user_ctx):
        r = requests.get(f"{API}/leaderboard", headers=user_ctx["headers"])
        assert r.status_code == 200

    def test_admin_stats_bearer(self, admin_headers):
        r = requests.get(f"{API}/admin/stats", headers=admin_headers)
        assert r.status_code == 200
        d = r.json()
        stats = d.get("stats", d)
        for k in ("users", "bets_total"):
            assert k in stats, f"missing {k} in {stats}"

    def test_admin_settings_get_bearer(self, admin_headers):
        r = requests.get(f"{API}/admin/settings", headers=admin_headers)
        assert r.status_code == 200
        assert "rtp" in r.json()

    def test_non_admin_blocked(self, user_ctx):
        r = requests.get(f"{API}/admin/stats", headers=user_ctx["headers"])
        assert r.status_code in (401, 403)
