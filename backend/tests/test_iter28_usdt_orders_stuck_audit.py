# Iteration 28: USDT TRC-20 auto orders, own-payment fetch, admin stuck alerts,
# unmatched transfers, audit-log filters, txid auto-credit, UPI manual regression.
import os
import re
import uuid
import secrets
import subprocess
from datetime import datetime, timezone, timedelta
import pytest
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TRC_CH = "6a3e33d90c4ce5a7b9c02287"
CREATED_PAYMENTS, CREATED_INC, CREATED_CH = [], [], []


def _login(email, pw):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return s


@pytest.fixture(scope="module")
def admin():
    return _login("admin@coinclash.io", "admin123")


@pytest.fixture(scope="module")
def player():
    return _login("player@coinclash.io", "player123")


@pytest.fixture(scope="module")
def fresh():
    u = "TEST_u" + uuid.uuid4().hex[:8]
    s = requests.Session()
    r = s.post(f"{API}/auth/register", json={"email": f"{u.lower()}@example.com", "username": u, "password": "Passw0rd123"})
    assert r.status_code in (200, 201), r.text
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    mdb.users.update_one({"username": u}, {"$set": {"first_deposit_bonus_received": True}})
    s.uid = str(mdb.users.find_one({"username": u})["_id"])
    yield s
    for pid in CREATED_PAYMENTS:
        mdb.manual_payments.delete_one({"_id": ObjectId(pid)})
    mdb.manual_payments.delete_many({"user_id": s.uid})
    for t in CREATED_INC:
        mdb.usdt_incoming.delete_one({"txid": t})
    for c in CREATED_CH:
        mdb.payment_channels.delete_one({"_id": ObjectId(c)})


# --- USDT order creation ---
class TestUsdtOrder:
    def test_create_order(self, fresh):
        r = fresh.post(f"{API}/payments/usdt/order", json={"channel_id": TRC_CH, "amount": 7})
        assert r.status_code == 200, r.text
        d = r.json()
        CREATED_PAYMENTS.append(d["id"])
        assert d["status"] == "awaiting"
        assert d["utr"].startswith("ORD-")
        assert 7.0001 <= d["pay_amount"] <= 7.0999
        assert round(d["pay_amount"], 4) == d["pay_amount"]
        assert d["address"] and d["rate"] == 83 and d["bonus_percent"] == 2
        exp = datetime.fromisoformat(d["expires_at"])
        assert d["expires_at"].endswith("+00:00")
        mins = (exp - datetime.now(timezone.utc)).total_seconds() / 60
        assert 28 < mins <= 30.5
        fresh.first_order = d

    @pytest.mark.parametrize("amt", [4, 10001])
    def test_out_of_range(self, fresh, amt):
        r = fresh.post(f"{API}/payments/usdt/order", json={"channel_id": TRC_CH, "amount": amt})
        assert r.status_code == 400, r.text

    def test_second_order_expires_first(self, fresh):
        first = fresh.first_order
        r = fresh.post(f"{API}/payments/usdt/order", json={"channel_id": TRC_CH, "amount": 5})
        assert r.status_code == 200
        CREATED_PAYMENTS.append(r.json()["id"])
        fresh.second_order = r.json()
        g = fresh.get(f"{API}/payments/manual/{first['id']}")
        assert g.status_code == 200 and g.json()["status"] == "expired"

    def test_get_own_and_foreign(self, fresh, player):
        oid = fresh.second_order["id"]
        g = fresh.get(f"{API}/payments/manual/{oid}")
        assert g.status_code == 200 and g.json()["status"] == "awaiting"
        assert player.get(f"{API}/payments/manual/{oid}").status_code == 404
        assert fresh.get(f"{API}/payments/manual/notanid").status_code == 404

    def test_admin_pending_excludes_awaiting(self, admin, fresh):
        d = admin.get(f"{API}/admin/payments/manual?status=pending").json()
        assert all(i["status"] == "pending" for i in d["items"])
        assert fresh.second_order["id"] not in [i["id"] for i in d["items"]]
        assert "awaiting" in d["counts"] and d["counts"]["awaiting"] >= 1


# --- Admin stuck deposits / unmatched ---
class TestStuck:
    def test_stuck_count(self, admin, fresh, player):
        base = admin.get(f"{API}/admin/payments/stuck").json()
        for k in ("count", "items", "unmatched_transfers", "minutes"):
            assert k in base
        old = datetime.now(timezone.utc) - timedelta(minutes=45)
        res = mdb.manual_payments.insert_one({
            "user_id": fresh.uid, "username": "TEST_stuck", "channel_id": TRC_CH, "channel_name": "TEST",
            "amount": 9, "currency": "usdt", "network": "TRC-20", "utr": "TEST_STUCK_" + uuid.uuid4().hex[:6],
            "status": "pending", "created_at": old})
        CREATED_PAYMENTS.append(str(res.inserted_id))
        after = admin.get(f"{API}/admin/payments/stuck").json()
        assert after["count"] == base["count"] + 1
        assert player.get(f"{API}/admin/payments/stuck").status_code == 403
        mdb.manual_payments.delete_one({"_id": res.inserted_id})

    def test_unmatched(self, admin, player):
        r = admin.get(f"{API}/admin/payments/unmatched-transfers")
        assert r.status_code == 200 and isinstance(r.json()["items"], list)
        assert player.get(f"{API}/admin/payments/unmatched-transfers").status_code == 403


# --- Channel CRUD audit + UPI manual regression (reject/approve) ---
class TestAuditAndUpi:
    def test_channel_crud_audit_and_upi(self, admin, fresh):
        r = admin.post(f"{API}/admin/payment-channels", json={
            "name": "TEST_UPI_" + uuid.uuid4().hex[:4], "type": "manual_upi", "enabled": True,
            "upi_id": "test@upi", "min_amount": 100, "max_amount": 5000})
        assert r.status_code in (200, 201), r.text
        cid = r.json().get("id") or r.json().get("channel", {}).get("id")
        assert cid
        CREATED_CH.append(cid)
        u = admin.put(f"{API}/admin/payment-channels/{cid}", json={
            "name": "TEST_UPI_upd", "type": "manual_upi", "enabled": True, "upi_id": "test@upi",
            "min_amount": 100, "max_amount": 5000})
        assert u.status_code == 200, u.text
        # submit two UPI payments; reject one, approve one
        utr1, utr2 = str(secrets.randbelow(10**12)).zfill(12), str(secrets.randbelow(10**12)).zfill(12)
        p1 = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": cid, "amount": 200, "utr": utr1})
        p2 = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": cid, "amount": 300, "utr": utr2})
        assert p1.status_code == 200 and p2.status_code == 200, p1.text + p2.text
        assert p1.json()["status"] == "pending"
        CREATED_PAYMENTS.extend([p1.json()["id"], p2.json()["id"]])
        rj = admin.post(f"{API}/admin/payments/manual/{p1.json()['id']}/reject", json={"note": "TEST"})
        assert rj.status_code == 200, rj.text
        before = mdb.users.find_one({"_id": ObjectId(fresh.uid)}).get("coins", 0)
        ap = admin.post(f"{API}/admin/payments/manual/{p2.json()['id']}/approve", json={})
        assert ap.status_code == 200, ap.text
        after = mdb.users.find_one({"_id": ObjectId(fresh.uid)}).get("coins", 0)
        assert after - before >= 300
        assert fresh.get(f"{API}/payments/manual/{p2.json()['id']}").json()["status"] == "approved"
        d = admin.delete(f"{API}/admin/payment-channels/{cid}")
        assert d.status_code == 200
        logs = admin.get(f"{API}/admin/audit-logs?limit=200").json()["items"]
        actions = [l["action"] for l in logs]
        for a in ("channel_create", "channel_update", "channel_delete", "recharge_reject"):
            assert a in actions, a
        assert all("actor_role" in l for l in logs)

    def test_audit_filters(self, admin):
        r = admin.get(f"{API}/admin/audit-logs?action=recharge").json()["items"]
        assert r and all(i["action"].startswith("recharge") for i in r)
        r2 = admin.get(f"{API}/admin/audit-logs?actor=admin").json()["items"]
        assert r2 and all(i["actor_username"].lower().startswith("admin") for i in r2)
        r3 = admin.get(f"{API}/admin/audit-logs?action=channel_").json()["items"]
        assert all(i["action"].startswith("channel_") for i in r3)


# --- TRC-20 txid auto-credit ---
class TestAutoCredit:
    def test_txid_auto_credit(self, fresh, admin):
        ch = mdb.payment_channels.find_one({"_id": ObjectId(TRC_CH)})
        txid = secrets.token_hex(32)
        CREATED_INC.append(txid)
        mdb.usdt_incoming.insert_one({
            "txid": txid, "network": "TRC-20", "address": ch["usdt_address"], "channel_id": TRC_CH,
            "amount_raw": 6_000_000, "amount_usdt": 6.0, "from": "Ttest", "block_timestamp": 0,
            "matched_payment_id": None, "created_at": datetime.now(timezone.utc)})
        before = mdb.users.find_one({"_id": ObjectId(fresh.uid)}).get("coins", 0)
        r = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": TRC_CH, "amount": 5, "utr": txid})
        assert r.status_code == 200, r.text
        CREATED_PAYMENTS.append(r.json()["id"])
        assert r.json()["status"] == "approved"
        after = mdb.users.find_one({"_id": ObjectId(fresh.uid)}).get("coins", 0)
        assert after - before == 5 * 83 + round(5 * 83 * 0.02)
        dup = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": TRC_CH, "amount": 5, "utr": txid})
        assert dup.status_code == 400 and "already been submitted" in dup.json()["detail"]
        dup2 = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": TRC_CH, "amount": 5, "utr": txid.upper()})
        assert dup2.status_code == 400
        logs = admin.get(f"{API}/admin/audit-logs?action=recharge_auto").json()["items"]
        assert any(l["actor_role"] == "system" and r.json()["id"] in str(l["target"]) for l in logs)

    def test_underfunded_stays_pending(self, fresh):
        ch = mdb.payment_channels.find_one({"_id": ObjectId(TRC_CH)})
        txid = secrets.token_hex(32)
        CREATED_INC.append(txid)
        mdb.usdt_incoming.insert_one({
            "txid": txid, "network": "TRC-20", "address": ch["usdt_address"], "channel_id": TRC_CH,
            "amount_raw": 5_000_000, "amount_usdt": 5.0, "from": "Ttest", "block_timestamp": 0,
            "matched_payment_id": None, "created_at": datetime.now(timezone.utc)})
        r = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": TRC_CH, "amount": 50, "utr": txid})
        assert r.status_code == 200
        CREATED_PAYMENTS.append(r.json()["id"])
        assert r.json()["status"] == "pending"

    def test_invalid_txid(self, fresh):
        r = fresh.post(f"{API}/payments/manual/submit", json={"channel_id": TRC_CH, "amount": 5, "utr": "abc123zz"})
        assert r.status_code == 400
