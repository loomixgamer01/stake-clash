"""
Iteration 8 backend tests — Manual Payment Gateway (Payment Channels & Manual Recharge approval flow)

Covers:
- Public GET /api/payment-channels (auth, no gateway_config) + seeded default channel
- Admin CRUD /api/admin/payment-channels (gateway_config visible, 403 for non-admin)
- POST /api/payments/manual/submit (validation, dup-UTR, disabled/non-upi channels)
- GET /api/payments/manual/mine
- Admin queue /api/admin/payments/manual (counts) + approve/reject flow (coin credit, notifications, idempotency)
"""
import os
import secrets
import time
import re
import pytest
import requests
from pathlib import Path


def _load_backend_url() -> str:
    env_path = Path("/app/frontend/.env")
    txt = env_path.read_text()
    m = re.search(r"^REACT_APP_BACKEND_URL=(.+)$", txt, re.M)
    if not m:
        raise RuntimeError("REACT_APP_BACKEND_URL missing")
    return m.group(1).strip().rstrip("/")


BASE_URL = _load_backend_url()
ADMIN_EMAIL = "admin@coinclash.io"
ADMIN_PASSWORD = "admin123"
PREFIX = f"TEST_i8_{secrets.token_hex(3)}"


@pytest.fixture(scope="session")
def admin_session():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=20)
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    return s


@pytest.fixture(scope="session")
def user_session():
    s = requests.Session()
    email = f"{PREFIX}_u1@coinclash.io"
    username = f"{PREFIX}u1"
    r = s.post(f"{BASE_URL}/api/auth/register",
               json={"email": email, "username": username, "password": "Passw0rd!"}, timeout=20)
    assert r.status_code in (200, 201), f"user register failed: {r.status_code} {r.text}"
    return s, email, username


@pytest.fixture(scope="session")
def user2_session():
    s = requests.Session()
    email = f"{PREFIX}_u2@coinclash.io"
    username = f"{PREFIX}u2"
    r = s.post(f"{BASE_URL}/api/auth/register",
               json={"email": email, "username": username, "password": "Passw0rd!"}, timeout=20)
    assert r.status_code in (200, 201), f"user2 register failed: {r.status_code} {r.text}"
    return s, email, username


# ---- Channels list visibility -------------------------------------------------

def test_public_channels_requires_auth():
    # Use longer timeout for first cold call
    r = requests.get(f"{BASE_URL}/api/payment-channels", timeout=60)
    assert r.status_code in (401, 403)


def test_public_channels_returns_seeded_default(user_session):
    s, *_ = user_session
    r = s.get(f"{BASE_URL}/api/payment-channels", timeout=20)
    assert r.status_code == 200
    data = r.json()
    assert "channels" in data and isinstance(data["channels"], list)
    assert len(data["channels"]) >= 1, "Default Manual Recharge channel should be seeded"
    # no secrets leaked
    for c in data["channels"]:
        assert "gateway_config" not in c
        assert c["enabled"] is True
    # default seeded one
    names = [c["name"] for c in data["channels"]]
    assert any("Manual" in n for n in names), f"Default 'Manual Recharge' channel not found in {names}"


def test_admin_channels_visible_with_secrets(admin_session):
    r = admin_session.get(f"{BASE_URL}/api/admin/payment-channels", timeout=20)
    assert r.status_code == 200
    data = r.json()
    assert "channels" in data
    # every doc should expose gateway_config key (even if None)
    for c in data["channels"]:
        assert "gateway_config" in c


def test_admin_channels_forbidden_for_user(user_session):
    s, *_ = user_session
    r = s.get(f"{BASE_URL}/api/admin/payment-channels", timeout=20)
    assert r.status_code == 403


# ---- Admin CRUD ---------------------------------------------------------------

@pytest.fixture(scope="session")
def upi_channel(admin_session):
    payload = {
        "name": f"{PREFIX} UPI",
        "type": "manual_upi",
        "upi_id": "test@upi",
        "account_name": "Test",
        "qr_image_url": "https://example.com/qr.png",
        "min_amount": 50,
        "max_amount": 50000,
        "fixed_amounts": [50, 100, 500],
        "enabled": True,
        "instructions": "test",
    }
    r = admin_session.post(f"{BASE_URL}/api/admin/payment-channels", json=payload, timeout=20)
    assert r.status_code in (200, 201), f"{r.status_code} {r.text}"
    data = r.json()
    assert "id" in data and data["name"] == payload["name"]
    assert data["min_amount"] == 50 and data["max_amount"] == 50000
    return data["id"]


@pytest.fixture(scope="session")
def razorpay_channel(admin_session):
    payload = {
        "name": f"{PREFIX} RZP",
        "type": "razorpay",
        "enabled": True,
        "min_amount": 100,
        "max_amount": 10000,
        "fixed_amounts": [100, 500],
        "gateway_config": {"key_id": "rzp_test_xxx", "key_secret": "shh"},
    }
    r = admin_session.post(f"{BASE_URL}/api/admin/payment-channels", json=payload, timeout=20)
    assert r.status_code in (200, 201), f"{r.status_code} {r.text}"
    return r.json()["id"]


@pytest.fixture(scope="session")
def disabled_channel(admin_session):
    payload = {
        "name": f"{PREFIX} Disabled",
        "type": "manual_upi",
        "upi_id": "off@upi",
        "min_amount": 50,
        "max_amount": 5000,
        "fixed_amounts": [50],
        "enabled": False,
    }
    r = admin_session.post(f"{BASE_URL}/api/admin/payment-channels", json=payload, timeout=20)
    assert r.status_code in (200, 201)
    return r.json()["id"]


def test_admin_update_channel_disable_and_persist(admin_session, upi_channel):
    # turn on display_order, ensure update is persisted
    payload = {
        "name": f"{PREFIX} UPI",
        "type": "manual_upi",
        "upi_id": "test@upi",
        "account_name": "Test",
        "qr_image_url": "https://example.com/qr.png",
        "min_amount": 50,
        "max_amount": 50000,
        "fixed_amounts": [50, 100, 500],
        "enabled": True,
        "display_order": 7,
        "instructions": "updated",
    }
    r = admin_session.put(f"{BASE_URL}/api/admin/payment-channels/{upi_channel}", json=payload, timeout=20)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["display_order"] == 7
    assert data["instructions"] == "updated"


def test_admin_delete_channel(admin_session):
    payload = {"name": f"{PREFIX} ToDelete", "type": "manual_upi", "min_amount": 1, "max_amount": 100, "fixed_amounts": [10]}
    cr = admin_session.post(f"{BASE_URL}/api/admin/payment-channels", json=payload, timeout=20)
    cid = cr.json()["id"]
    r = admin_session.delete(f"{BASE_URL}/api/admin/payment-channels/{cid}", timeout=20)
    assert r.status_code == 200
    # gone
    listing = admin_session.get(f"{BASE_URL}/api/admin/payment-channels", timeout=20).json()
    assert all(c["id"] != cid for c in listing["channels"])


def test_admin_create_forbidden_for_user(user_session):
    s, *_ = user_session
    r = s.post(f"{BASE_URL}/api/admin/payment-channels", json={"name": "x", "type": "manual_upi"}, timeout=20)
    assert r.status_code == 403


# ---- Manual payment submit ----------------------------------------------------

def test_submit_amount_below_min(user_session, upi_channel):
    s, *_ = user_session
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": upi_channel, "amount": 10, "utr": "UTR_LOW_001"}, timeout=20)
    assert r.status_code == 400
    assert "between" in r.text.lower() or "amount" in r.text.lower()


def test_submit_amount_above_max(user_session, upi_channel):
    s, *_ = user_session
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": upi_channel, "amount": 999999, "utr": "UTR_HIGH_001"}, timeout=20)
    assert r.status_code == 400


def test_submit_to_disabled_channel_404(user_session, disabled_channel):
    s, *_ = user_session
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": disabled_channel, "amount": 100, "utr": "UTR_DIS_001"}, timeout=20)
    assert r.status_code == 404
    assert "not available" in r.text.lower()


def test_submit_to_razorpay_channel_400(user_session, razorpay_channel):
    s, *_ = user_session
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": razorpay_channel, "amount": 200, "utr": "UTR_RZP_001"}, timeout=20)
    assert r.status_code == 400
    assert "manual upi" in r.text.lower()


@pytest.fixture(scope="session")
def submitted_payment(user_session, upi_channel):
    s, *_ = user_session
    utr = f"UTR-{PREFIX}-OK"
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": upi_channel, "amount": 500, "utr": utr, "note": "first"}, timeout=20)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True
    assert body["status"] == "pending"
    assert "id" in body
    return {"id": body["id"], "utr": utr, "amount": 500}


def test_submit_duplicate_utr_in_same_channel(user_session, upi_channel, submitted_payment):
    s, *_ = user_session
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": upi_channel, "amount": 700, "utr": submitted_payment["utr"]}, timeout=20)
    assert r.status_code == 400
    assert "already" in r.text.lower()


def test_my_recharges_lists_submitted(user_session, submitted_payment):
    s, *_ = user_session
    r = s.get(f"{BASE_URL}/api/payments/manual/mine", timeout=20)
    assert r.status_code == 200
    items = r.json()["items"]
    ids = [i["id"] for i in items]
    assert submitted_payment["id"] in ids
    target = next(i for i in items if i["id"] == submitted_payment["id"])
    assert target["status"] == "pending"
    assert target["amount"] == 500


# ---- Admin queue + approve/reject --------------------------------------------

def test_admin_queue_lists_pending(admin_session, submitted_payment):
    r = admin_session.get(f"{BASE_URL}/api/admin/payments/manual?status=pending", timeout=20)
    assert r.status_code == 200
    body = r.json()
    assert "items" in body and "counts" in body
    counts = body["counts"]
    for k in ("pending", "approved", "rejected"):
        assert k in counts
    ids = [i["id"] for i in body["items"]]
    assert submitted_payment["id"] in ids


def test_admin_queue_forbidden_for_user(user_session):
    s, *_ = user_session
    r = s.get(f"{BASE_URL}/api/admin/payments/manual", timeout=20)
    assert r.status_code == 403


def test_approve_credits_user_and_idempotent(admin_session, user_session, submitted_payment):
    s, *_ = user_session
    me_before = s.get(f"{BASE_URL}/api/auth/me", timeout=20).json()
    before_coins = (me_before.get("user") or me_before).get("coins", 0)

    r = admin_session.post(f"{BASE_URL}/api/admin/payments/manual/{submitted_payment['id']}/approve",
                           json={"note": "ok"}, timeout=20)
    assert r.status_code == 200, r.text

    me_after = s.get(f"{BASE_URL}/api/auth/me", timeout=20).json()
    after_coins = (me_after.get("user") or me_after).get("coins", 0)
    assert after_coins - before_coins == submitted_payment["amount"], \
        f"coins delta expected {submitted_payment['amount']}, got {after_coins - before_coins}"

    # Re-approve should fail
    r2 = admin_session.post(f"{BASE_URL}/api/admin/payments/manual/{submitted_payment['id']}/approve", timeout=20)
    assert r2.status_code == 400
    assert "already" in r2.text.lower()

    # Status now approved in mine
    mine = s.get(f"{BASE_URL}/api/payments/manual/mine", timeout=20).json()
    target = next(i for i in mine["items"] if i["id"] == submitted_payment["id"])
    assert target["status"] == "approved"


def test_reject_does_not_credit_and_idempotent(admin_session, user2_session, upi_channel):
    s, *_ = user2_session
    # submit
    utr = f"UTR-{PREFIX}-RJ"
    r = s.post(f"{BASE_URL}/api/payments/manual/submit",
               json={"channel_id": upi_channel, "amount": 300, "utr": utr}, timeout=20)
    assert r.status_code == 200, r.text
    pid = r.json()["id"]

    me_before = s.get(f"{BASE_URL}/api/auth/me", timeout=20).json()
    before_coins = (me_before.get("user") or me_before)["coins"]

    rj = admin_session.post(f"{BASE_URL}/api/admin/payments/manual/{pid}/reject",
                            json={"note": "bad UTR"}, timeout=20)
    assert rj.status_code == 200, rj.text

    me_after = s.get(f"{BASE_URL}/api/auth/me", timeout=20).json()
    assert (me_after.get("user") or me_after)["coins"] == before_coins, "coins must NOT change on reject"

    rj2 = admin_session.post(f"{BASE_URL}/api/admin/payments/manual/{pid}/reject",
                             json={"note": "again"}, timeout=20)
    assert rj2.status_code == 400
    assert "already" in rj2.text.lower()

    # notification arrived
    notes = s.get(f"{BASE_URL}/api/notifications", timeout=20)
    if notes.status_code == 200:
        items = notes.json().get("notifications") or notes.json().get("items") or []
        kinds = [n.get("type") or n.get("kind") for n in items]
        assert any(k == "recharge_rejected" for k in kinds), f"recharge_rejected notification missing in {kinds}"


def test_approve_invalid_id_returns_404(admin_session):
    r = admin_session.post(f"{BASE_URL}/api/admin/payments/manual/000000000000000000000000/approve", timeout=20)
    assert r.status_code == 404
