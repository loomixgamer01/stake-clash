"""Iteration 11 — Bank accounts, USDT flow, bot inflation, game-config sliders, lottery override, mask_house."""
import os
import secrets
import time
import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"


# ---------- fixtures ----------
@pytest.fixture(scope="module")
def admin_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="module")
def user_session():
    s = requests.Session()
    suffix = secrets.token_hex(4)
    email = f"TEST_iter11_{suffix}@test.com"
    username = f"TEST_i11_{suffix}"
    r = s.post(f"{API}/auth/register",
               json={"email": email, "username": username, "password": "Pass1234"}, timeout=15)
    assert r.status_code == 200, r.text
    s.username = username
    s.email = email
    return s


# ---------- game-config ----------
class TestGameConfig:
    def test_get_game_config_defaults(self, admin_session):
        r = admin_session.get(f"{API}/admin/game-config", timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        for g in ("color", "number", "coinflip", "numberguess"):
            assert g in data, f"missing game: {g}"
            assert "player_bias" in data[g]
            assert "high_winner_penalty" in data[g]

    def test_put_game_config_clamps(self, admin_session):
        new = {
            "color": {"player_bias": 0.55, "high_winner_penalty": 0.9},
            "number": {"player_bias": 1.4, "high_winner_penalty": -0.2},  # clamped to 1.0 and 0.0
        }
        r = admin_session.put(f"{API}/admin/game-config", json=new, timeout=15)
        assert r.status_code == 200, r.text
        # GET again
        g = admin_session.get(f"{API}/admin/game-config", timeout=15).json()
        assert abs(g["color"]["player_bias"] - 0.55) < 0.001
        assert g["number"]["player_bias"] == 1.0
        assert g["number"]["high_winner_penalty"] == 0.0


# ---------- lottery upcoming + override ----------
class TestLotteryOverride:
    def test_upcoming_and_override_set_clear(self, admin_session):
        r = admin_session.get(f"{API}/admin/lottery/upcoming", timeout=15)
        assert r.status_code == 200, r.text
        items = r.json()["items"]
        assert len(items) >= 1, "expected at least one live period"
        period = next((p for p in items if p["game"] in ("color", "number")), items[0])
        pid = period["period_id"]
        # set override
        r = admin_session.post(f"{API}/admin/lottery/override",
                                json={"period_id": pid, "secret": 5}, timeout=15)
        assert r.status_code == 200, r.text
        # verify
        items2 = admin_session.get(f"{API}/admin/lottery/upcoming", timeout=15).json()["items"]
        target = next(p for p in items2 if p["period_id"] == pid)
        assert target["override_secret"] == 5
        # clear
        r = admin_session.post(f"{API}/admin/lottery/override",
                                json={"period_id": pid, "secret": ""}, timeout=15)
        assert r.status_code == 200
        items3 = admin_session.get(f"{API}/admin/lottery/upcoming", timeout=15).json()["items"]
        target = next(p for p in items3 if p["period_id"] == pid)
        assert target["override_secret"] is None

    def test_override_validation(self, admin_session):
        items = admin_session.get(f"{API}/admin/lottery/upcoming", timeout=15).json()["items"]
        if not items:
            pytest.skip("no live periods")
        pid = items[0]["period_id"]
        r = admin_session.post(f"{API}/admin/lottery/override",
                                json={"period_id": pid, "secret": 99}, timeout=15)
        assert r.status_code == 400


# ---------- bot inflation ----------
class TestBotInflation:
    def test_get_put_bot_inflation(self, admin_session):
        r = admin_session.get(f"{API}/admin/bot-inflation", timeout=15)
        assert r.status_code == 200
        cfg = r.json()
        for k in ("enabled", "online_min", "online_max", "ticker_min_seconds",
                  "ticker_max_seconds", "recharge_min", "recharge_max"):
            assert k in cfg, f"missing key {k}"
        # update
        new = dict(cfg)
        new["online_min"] = 90
        new["online_max"] = 210
        r = admin_session.put(f"{API}/admin/bot-inflation", json=new, timeout=15)
        assert r.status_code == 200
        updated = admin_session.get(f"{API}/admin/bot-inflation", timeout=15).json()
        assert updated["online_min"] == 90
        assert updated["online_max"] == 210

    def test_presence_returns_total(self, admin_session):
        r = admin_session.get(f"{API}/presence", timeout=15)
        assert r.status_code == 200
        d = r.json()
        for k in ("online", "real_count", "fake_count", "total_count"):
            assert k in d
        assert d["total_count"] == d["real_count"] + d["fake_count"]
        # fake_count should be in configured range
        cfg = admin_session.get(f"{API}/admin/bot-inflation", timeout=15).json()
        if cfg.get("enabled"):
            assert cfg["online_min"] <= d["fake_count"] <= cfg["online_max"]


# ---------- bank accounts ----------
class TestBankAccounts:
    def test_list_initially_empty(self, user_session):
        r = user_session.get(f"{API}/account/bank-accounts", timeout=15)
        assert r.status_code == 200
        assert r.json()["items"] == []

    def test_add_upi_then_delete(self, user_session):
        # UPI mode
        r = user_session.post(f"{API}/account/bank-accounts",
                               json={"account_name": "Test User", "upi_id": "test@upi"}, timeout=15)
        assert r.status_code == 200, r.text
        acc = r.json()["account"]
        assert acc["upi_id"] == "test@upi"
        acc_id = acc["id"]
        # list
        items = user_session.get(f"{API}/account/bank-accounts", timeout=15).json()["items"]
        assert any(a["id"] == acc_id for a in items)
        # delete
        r = user_session.delete(f"{API}/account/bank-accounts/{acc_id}", timeout=15)
        assert r.status_code == 200
        items = user_session.get(f"{API}/account/bank-accounts", timeout=15).json()["items"]
        assert not any(a["id"] == acc_id for a in items)

    def test_add_bank_requires_ifsc(self, user_session):
        r = user_session.post(f"{API}/account/bank-accounts",
                               json={"account_name": "Test User",
                                     "account_number": "1234567890"}, timeout=15)
        assert r.status_code == 400

    def test_add_bank_full(self, user_session):
        r = user_session.post(f"{API}/account/bank-accounts",
                               json={"account_name": "Test User",
                                     "account_number": "1234567890",
                                     "ifsc": "ABCD0123456",
                                     "bank_name": "Test Bank"}, timeout=15)
        assert r.status_code == 200
        acc = r.json()["account"]
        assert acc["account_number"] == "1234567890"
        assert acc["ifsc"] == "ABCD0123456"


# ---------- change password / username ----------
class TestProfileChanges:
    def test_change_password_wrong_current(self, user_session):
        r = user_session.post(f"{API}/account/change-password",
                               json={"current_password": "wrongpass", "new_password": "Newpass1"},
                               timeout=15)
        assert r.status_code == 400

    def test_change_password_success(self, user_session):
        r = user_session.post(f"{API}/account/change-password",
                               json={"current_password": "Pass1234", "new_password": "Newpass1"},
                               timeout=15)
        assert r.status_code == 200, r.text
        # re-login with new pwd
        s = requests.Session()
        r = s.post(f"{API}/auth/login",
                    json={"email": user_session.email, "password": "Newpass1"}, timeout=15)
        assert r.status_code == 200

    def test_change_username_success(self, user_session):
        new_u = f"TEST_n_{secrets.token_hex(3)}"
        r = user_session.post(f"{API}/account/change-username",
                               json={"new_username": new_u}, timeout=15)
        assert r.status_code == 200
        assert r.json()["username"] == new_u
        user_session.username = new_u

    def test_change_username_invalid(self, user_session):
        r = user_session.post(f"{API}/account/change-username",
                               json={"new_username": "bad name!"}, timeout=15)
        assert r.status_code in (400, 422)


# ---------- withdrawals/limits + submit ----------
class TestWithdrawals:
    def test_limits_no_usdt(self, user_session):
        r = user_session.get(f"{API}/withdrawals/limits", timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert "min" in d and "max" in d
        assert d["usdt_enabled"] is False
        assert isinstance(d["bank_accounts"], list)

    def test_submit_usdt_blocked_when_disabled(self, user_session):
        r = user_session.post(f"{API}/withdrawals/submit",
                               json={"amount": 500, "account_name": "Test User",
                                     "method": "usdt", "currency": "usdt",
                                     "usdt_address": "T" + "x" * 33}, timeout=15)
        assert r.status_code == 400
        assert "USDT" in r.text or "usdt" in r.text.lower()

    def test_submit_upi_insufficient_coins(self, user_session):
        # New user has 0/low coins → should fail with not-enough-coins (or amount range first)
        r = user_session.post(f"{API}/withdrawals/submit",
                               json={"amount": 999999, "account_name": "Test User",
                                     "method": "upi", "upi_id": "test@upi"}, timeout=15)
        assert r.status_code == 400


# ---------- payment-channels currency field + USDT flow ----------
class TestPaymentChannels:
    def test_create_usdt_channel_appears_in_public(self, admin_session, user_session):
        # find or create
        ch = admin_session.get(f"{API}/admin/payment-channels", timeout=15).json()
        # admin endpoint may return {channels: [...]} or list — handle both
        ch_list = ch.get("channels", ch) if isinstance(ch, dict) else ch
        existing_usdt = next((c for c in ch_list if c.get("type") == "manual_usdt"), None)
        if not existing_usdt:
            payload = {
                "name": f"TEST USDT {secrets.token_hex(3)}",
                "type": "manual_usdt",
                "enabled": True,
                "display_order": 90,
                "usdt_address": "TXyz1234567890abcdefghij",
                "usdt_network": "TRC-20",
                "min_amount": 10,
                "max_amount": 100000,
                "fixed_amounts": [10, 50, 100],
            }
            r = admin_session.post(f"{API}/admin/payment-channels", json=payload, timeout=15)
            assert r.status_code == 200, r.text
        # public list
        pub = user_session.get(f"{API}/payment-channels", timeout=15).json()["channels"]
        usdt = [c for c in pub if c.get("currency") == "usdt"]
        assert len(usdt) >= 1, f"no usdt channel in public list: {pub}"
        # every channel has currency field
        for c in pub:
            assert c.get("currency") in ("inr", "usdt")

    def test_full_usdt_recharge_unlocks_withdrawal(self, admin_session, user_session):
        pub = user_session.get(f"{API}/payment-channels", timeout=15).json()["channels"]
        usdt_ch = next((c for c in pub if c.get("currency") == "usdt"), None)
        assert usdt_ch, "no USDT channel found"
        # submit manual payment
        utr = f"TESTUTR{secrets.token_hex(6)}"
        r = user_session.post(f"{API}/payments/manual/submit",
                               json={"channel_id": usdt_ch["id"], "amount": 50, "utr": utr,
                                     "note": "iter11 test"}, timeout=15)
        assert r.status_code == 200, r.text
        pay_id = r.json()["id"]
        # admin approve
        r = admin_session.post(f"{API}/admin/payments/manual/{pay_id}/approve",
                                json={"note": "ok"}, timeout=15)
        assert r.status_code == 200, r.text
        # withdrawals/limits now enabled
        lim = user_session.get(f"{API}/withdrawals/limits", timeout=15).json()
        assert lim["usdt_enabled"] is True


# ---------- mask_house in /bets ----------
class TestMaskHouse:
    def test_no_house_username_in_open_bets(self, user_session):
        for scope in ("open", "history"):
            r = user_session.get(f"{API}/bets?scope={scope}&limit=50", timeout=15)
            if r.status_code != 200:
                continue
            data = r.json()
            if isinstance(data, dict):
                items = data.get("items") or data.get("bets") or []
            else:
                items = data
            for b in items:
                if not isinstance(b, dict):
                    continue
                for k in ("creator_username", "opponent_username", "winner_username", "invited_username"):
                    v = b.get(k)
                    if isinstance(v, str) and v:
                        assert v.lower() != "house", f"unmasked house in {k} of bet {b.get('id')}"
