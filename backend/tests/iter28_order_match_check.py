# Iteration 28: verify exact-amount order auto-matching via server._try_match_incoming (internal).
import os, sys, uuid, secrets, asyncio
from datetime import datetime, timezone
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv
load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
sys.path.insert(0, "/app/backend")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
TRC_CH = "6a3e33d90c4ce5a7b9c02287"

u = "TEST_m" + uuid.uuid4().hex[:8]
s = requests.Session()
r = s.post(f"{API}/auth/register", json={"email": f"{u.lower()}@example.com", "username": u, "password": "Passw0rd123"})
s.headers["Authorization"] = f"Bearer {r.json()['token']}"
uid = mdb.users.find_one({"username": u})["_id"]
mdb.users.update_one({"_id": uid}, {"$set": {"first_deposit_bonus_received": True}})
o1 = s.post(f"{API}/payments/usdt/order", json={"channel_id": TRC_CH, "amount": 10}).json()
o2 = s.post(f"{API}/payments/usdt/order", json={"channel_id": TRC_CH, "amount": 10}).json()
ch = mdb.payment_channels.find_one({"_id": ObjectId(TRC_CH)})
txids = []

async def main():
    import server
    results = {}
    for label, order in (("expired_order", o1), ("awaiting_order", o2)):
        p = mdb.manual_payments.find_one({"_id": ObjectId(order["id"])})
        tx = secrets.token_hex(32); txids.append(tx)
        mdb.usdt_incoming.insert_one({"txid": tx, "network": "TRC-20", "address": ch["usdt_address"],
            "channel_id": TRC_CH, "amount_raw": p["pay_micro"], "amount_usdt": p["pay_micro"] / 1e6,
            "from": "Ttest", "block_timestamp": 0, "matched_payment_id": None,
            "created_at": datetime.now(timezone.utc)})
        before = mdb.users.find_one({"_id": uid}).get("coins", 0)
        ok = await server._try_match_incoming(tx)
        after = mdb.users.find_one({"_id": uid}).get("coins", 0)
        st = mdb.manual_payments.find_one({"_id": p["_id"]})["status"]
        results[label] = (ok, st, after - before)
    # wrong amount -> unmatched
    tx = secrets.token_hex(32); txids.append(tx)
    mdb.usdt_incoming.insert_one({"txid": tx, "network": "TRC-20", "address": ch["usdt_address"],
        "channel_id": TRC_CH, "amount_raw": 10_123_456, "amount_usdt": 10.123456, "from": "Ttest",
        "block_timestamp": 0, "matched_payment_id": None, "created_at": datetime.now(timezone.utc)})
    results["wrong_amount"] = await server._try_match_incoming(tx)
    return results

try:
    print(asyncio.run(main()))
    print("o1 pay", o1["pay_amount"], "o2 pay", o2["pay_amount"])
finally:
    for t in txids:
        mdb.usdt_incoming.delete_one({"txid": t})
    mdb.manual_payments.delete_many({"user_id": str(uid)})
    mdb.audit_logs.count_documents({})
