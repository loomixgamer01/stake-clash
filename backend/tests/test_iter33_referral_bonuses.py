"""Iter33: referral mandatory, bonus charts, site-config, X-Auth-Token header."""
import os
import random
import string
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://stake-clash-2.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASS = "admin123"
PLAYER_EMAIL = "player@coinclash.io"
PLAYER_PASS = "player123"
HOUSE_CODE = "000000009"


def _rand(n=8):
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


def _rand_email():
    return f"TEST_iter33_{_rand(6)}@example.com"


def _rand_username():
    return f"TESTi33{_rand(6)}"


def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=20)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin_token():
    return _login(ADMIN_EMAIL, ADMIN_PASS)


@pytest.fixture(scope="module")
def player_token():
    return _login(PLAYER_EMAIL, PLAYER_PASS)


# ---------------- Register / referral ----------------

class TestRegister:
    def test_register_without_referral_fails(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": _rand_email(), "username": _rand_username(), "password": "Test1234",
        }, timeout=20)
        assert r.status_code == 400, r.text
        assert "Referral code is required" in r.text

    def test_register_invalid_referral(self):
        r = requests.post(f"{API}/auth/register", json={
            "email": _rand_email(), "username": _rand_username(), "password": "Test1234",
            "referral_code": "ZZZZZZZZ",
        }, timeout=20)
        assert r.status_code == 400, r.text
        assert "Invalid referral code" in r.text

    def test_register_with_house_code_succeeds_and_unique_codes(self):
        codes = []
        for _ in range(2):
            r = requests.post(f"{API}/auth/register", json={
                "email": _rand_email(), "username": _rand_username(), "password": "Test1234",
                "referral_code": HOUSE_CODE,
            }, timeout=20)
            assert r.status_code in (200, 201), r.text
            data = r.json()
            tok = data.get("token")
            assert tok
            me = requests.get(f"{API}/auth/me", headers={"X-Auth-Token": tok}, timeout=20).json()
            user = me.get("user") or me
            codes.append(user.get("referral_code"))
        assert all(codes), f"missing referral codes: {codes}"
        assert codes[0] != codes[1], f"duplicate codes: {codes}"


# ---------------- Public site-config / bonuses ----------------

class TestPublicConfig:
    def test_site_config_no_auth(self):
        r = requests.get(f"{API}/site-config", timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert d.get("house_code") == HOUSE_CODE
        assert "referral_domains" in d and isinstance(d["referral_domains"], list)

    def test_bonuses_no_auth(self):
        r = requests.get(f"{API}/bonuses", timeout=20)
        assert r.status_code == 200
        d = r.json()
        charts = {c["id"] for c in d.get("charts", [])}
        for cid in ("signup", "daily", "spin", "milestones", "commission", "vip"):
            assert cid in charts, f"missing chart {cid}, got {charts}"
        # first_deposit and usdt depend on config, but should be present per briefing
        assert "first_deposit" in charts
        assert "usdt" in charts
        assert isinstance(d.get("announcements"), list) and d["announcements"]
        assert d.get("terms")


# ---------------- Admin app-settings referral_domains ----------------

class TestReferralDomains:
    def test_player_cannot_set(self, player_token):
        r = requests.put(f"{API}/admin/app-settings",
                         headers={"X-Auth-Token": player_token},
                         json={"referral_domains": ["example.com"]}, timeout=20)
        assert r.status_code == 403

    def test_normalise_and_persist(self, admin_token):
        r = requests.put(f"{API}/admin/app-settings",
                         headers={"X-Auth-Token": admin_token},
                         json={"referral_domains": ["https://LoomixGame.com/"]}, timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("referral_domains") == ["loomixgame.com"]
        sc = requests.get(f"{API}/site-config", timeout=20).json()
        assert sc["referral_domains"] == ["loomixgame.com"]

    def test_reject_invalid(self, admin_token):
        r = requests.put(f"{API}/admin/app-settings",
                         headers={"X-Auth-Token": admin_token},
                         json={"referral_domains": ["not a domain!!!"]}, timeout=20)
        assert r.status_code == 400

    def test_reject_more_than_10(self, admin_token):
        many = [f"d{i}.example.com" for i in range(11)]
        r = requests.put(f"{API}/admin/app-settings",
                         headers={"X-Auth-Token": admin_token},
                         json={"referral_domains": many}, timeout=20)
        assert r.status_code == 400

    def test_reset_to_empty(self, admin_token):
        r = requests.put(f"{API}/admin/app-settings",
                         headers={"X-Auth-Token": admin_token},
                         json={"referral_domains": []}, timeout=20)
        assert r.status_code == 200
        sc = requests.get(f"{API}/site-config", timeout=20).json()
        assert sc["referral_domains"] == []


# ---------------- X-Auth-Token / Authorization both work ----------------

class TestAuthHeaders:
    def test_x_auth_token(self, player_token):
        r = requests.get(f"{API}/auth/me", headers={"X-Auth-Token": player_token}, timeout=20)
        assert r.status_code == 200
        body = r.json()
        user = body.get("user") or body
        assert user.get("email") == PLAYER_EMAIL

    def test_bearer_authorization(self, player_token):
        r = requests.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {player_token}"}, timeout=20)
        assert r.status_code == 200
        body = r.json()
        user = body.get("user") or body
        assert user.get("email") == PLAYER_EMAIL
