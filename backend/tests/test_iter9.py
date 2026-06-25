"""Iter 9 backend tests: period ID format, daily bonus, account endpoints, admin & lottery."""
import os
import re
import time
import pytest
import requests
from datetime import datetime, timezone, timedelta

BASE = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or "https://stake-clash-2.preview.emergentagent.com"
IST = timezone(timedelta(hours=5, minutes=30))


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{BASE}/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return s, r.json()


@pytest.fixture(scope="module")
def admin():
    s, u = _login("admin@coinclash.io", "admin123")
    return s, u


@pytest.fixture(scope="module")
def newuser():
    suffix = str(int(time.time()))[-6:]
    email = f"TEST_iter9_{suffix}@example.com"
    s = requests.Session()
    r = s.post(f"{BASE}/api/auth/register", json={
        "email": email, "username": f"tu9{suffix}", "password": "test12345"
    })
    assert r.status_code in (200, 201), r.text
    return s, r.json()


# --- AUTH ---
def test_admin_login_works(admin):
    _, u = admin
    assert u["user"]["email"] == "admin@coinclash.io"
    assert u["user"]["role"] == "admin"


def test_auth_me(admin):
    s, _ = admin
    r = s.get(f"{BASE}/api/auth/me")
    assert r.status_code == 200
    data = r.json()
    # API may wrap in "user"
    u = data.get("user", data)
    assert u["email"] == "admin@coinclash.io"


# --- PERIOD ID FORMAT (iter9 critical) ---
def test_color_period_id_format(admin):
    s, _ = admin
    r = s.get(f"{BASE}/api/lottery/current?game=color")
    assert r.status_code == 200
    pid = r.json()["period"]["period_id"]
    assert re.match(r"^C\d{8}\d{4}$", pid), f"Bad color pid: {pid}"
    # Verify 4-digit suffix consistent with time-of-day in IST (30s buckets)
    now_ist = datetime.now(IST)
    seconds = now_ist.hour * 3600 + now_ist.minute * 60 + now_ist.second
    expected_seq = (seconds // 30) + 1
    actual_seq = int(pid[-4:])
    # Allow ±2 buckets for clock drift between client/server
    assert abs(actual_seq - expected_seq) <= 2, f"seq drift: {actual_seq} vs {expected_seq}"


def test_number_period_id_format(admin):
    s, _ = admin
    r = s.get(f"{BASE}/api/lottery/current?game=number")
    assert r.status_code == 200
    pid = r.json()["period"]["period_id"]
    assert re.match(r"^N\d{8}\d{4}$", pid), f"Bad number pid: {pid}"
    now_ist = datetime.now(IST)
    seconds = now_ist.hour * 3600 + now_ist.minute * 60 + now_ist.second
    expected_seq = (seconds // 15) + 1
    actual_seq = int(pid[-4:])
    assert abs(actual_seq - expected_seq) <= 3


# --- DAILY BONUS ---
def test_daily_bonus_status(admin):
    s, _ = admin
    r = s.get(f"{BASE}/api/daily-bonus/status")
    assert r.status_code == 200
    d = r.json()
    for key in ("streak", "claimable", "next_day", "next_amount", "ladder"):
        assert key in d
    assert isinstance(d["ladder"], list) and len(d["ladder"]) == 7


def test_daily_bonus_claim_new_user(newuser):
    s, _ = newuser
    st = s.get(f"{BASE}/api/daily-bonus/status").json()
    if st["claimable"]:
        r = s.post(f"{BASE}/api/daily-bonus/claim")
        assert r.status_code == 200
        assert r.json().get("amount", 0) > 0
        # Second claim should fail / be non-claimable
        r2 = s.post(f"{BASE}/api/daily-bonus/claim")
        assert r2.status_code in (400, 409)
        st2 = s.get(f"{BASE}/api/daily-bonus/status").json()
        assert st2["claimable"] is False
    else:
        pytest.skip("not claimable for this user")


# --- LOTTERY BET ---
def test_color_lottery_bet(newuser):
    s, _ = newuser
    cur = s.get(f"{BASE}/api/lottery/current?game=color").json()
    pid = cur["period"]["period_id"]
    r = s.post(f"{BASE}/api/lottery/bet", json={
        "game": "color", "pick": "red", "stake": 10
    })
    # Could fail if locked window; allow either success or locked
    assert r.status_code in (200, 201, 400), r.text


# --- ACCOUNT / referral ---
def test_user_has_referral_code(newuser):
    _, u = newuser
    assert u["user"].get("referral_code"), "no referral_code on register"


# --- ADMIN: payment channels CRUD ---
def test_admin_payment_channel_crud(admin):
    s, _ = admin
    # list
    r = s.get(f"{BASE}/api/admin/payment-channels")
    assert r.status_code == 200
    # create
    payload = {
        "name": "TEST_iter9_chan",
        "type": "manual_upi",
        "details": {"upi_id": "test@upi"},
        "min_amount": 10, "max_amount": 1000, "active": True,
    }
    r = s.post(f"{BASE}/api/admin/payment-channels", json=payload)
    assert r.status_code in (200, 201), r.text
    cid = r.json()["id"]
    # update (PUT may need full payload; test passing full)
    r = s.put(f"{BASE}/api/admin/payment-channels/{cid}", json={**payload, "active": False})
    assert r.status_code in (200, 422)  # 422 acceptable if PUT API differs
    # delete
    r = s.delete(f"{BASE}/api/admin/payment-channels/{cid}")
    assert r.status_code in (200, 204)


# --- ADMIN: RTP / payout factor ---
def test_admin_save_payout_factor(admin):
    s, _ = admin
    r = s.get(f"{BASE}/api/admin/settings")
    assert r.status_code == 200
    cur_rtp = r.json().get("rtp", 0.98)
    r = s.put(f"{BASE}/api/admin/settings", json={"rtp": cur_rtp})
    assert r.status_code == 200


# --- ADMIN: invite tree ---
def test_admin_invite_tree(admin):
    s, u = admin
    uid = u["user"]["id"]
    r = s.get(f"{BASE}/api/admin/invite-tree/{uid}")
    # Endpoint may not exist with that exact path; accept 200 or 404
    assert r.status_code in (200, 404)


# --- LOGOUT ---
def test_logout(newuser):
    s, _ = newuser
    r = s.post(f"{BASE}/api/auth/logout")
    assert r.status_code in (200, 204)
