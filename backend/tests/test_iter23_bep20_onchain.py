# Iteration 23: BEP-20 auto-verifier end-to-end with real BSC tx (over-claim stays pending; exact claim approved). Cleans up.
import os
import time
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TX = "0x31049d134e03d350993b826773fb3317c8c77852ab95d00652275609b9b2c9a4"
ADDR = "0x777d3268daa0912d085b1f8c9cedeaf50e59e56c"


def _login(e, p):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": e, "password": p})
    s.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return s


def _wait_status(pid, want, secs):
    end = time.time() + secs
    st = None
    while time.time() < end:
        st = mdb.manual_payments.find_one({"_id": ObjectId(pid)})["status"]
        if st == want:
            return st
        time.sleep(5)
    return st


def test_bep20_onchain():
    admin = _login("admin@coinclash.io", "admin123")
    player = _login("player@coinclash.io", "player123")
    r = admin.post(f"{API}/admin/payment-channels", json={"name": "TEST_bep_chain", "type": "manual_usdt", "enabled": True,
                   "usdt_network": "BEP-20", "usdt_address": ADDR, "min_amount": 1, "max_amount": 1000})
    assert r.status_code == 200, r.text
    cid = r.json().get("id") or r.json().get("channel", {}).get("id")
    pids = []
    credited = 0
    try:
        before = mdb.users.find_one({"email": "player@coinclash.io"})["coins"]
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": cid, "amount": 50, "utr": TX.upper().replace("0X", "0x")})
        assert r.status_code == 200, r.text
        pids.append(r.json()["id"])
        st = _wait_status(pids[0], "approved", 45)
        print("over-claim status after 45s:", st)
        assert st == "pending"
        mdb.manual_payments.delete_one({"_id": ObjectId(pids[0])})
        r = player.post(f"{API}/payments/manual/submit", json={"channel_id": cid, "amount": 27, "utr": TX})
        assert r.status_code == 200, r.text
        pids.append(r.json()["id"])
        st = _wait_status(pids[1], "approved", 75)
        p = mdb.manual_payments.find_one({"_id": ObjectId(pids[1])})
        credited = p.get("credited_coins", 0) if st == "approved" else 0
        after = mdb.users.find_one({"email": "player@coinclash.io"})["coins"]
        print("exact claim status:", st, "credited", credited, "delta", after - before, "onchain", p.get("onchain"))
        assert st == "approved"
        assert after - before == credited
    finally:
        if credited:
            mdb.users.update_one({"email": "player@coinclash.io"}, {"$inc": {"coins": -credited}})
        mdb.manual_payments.delete_many({"_id": {"$in": [ObjectId(x) for x in pids]}})
        mdb.payment_channels.delete_one({"_id": ObjectId(cid)})
