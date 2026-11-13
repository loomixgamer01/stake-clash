# Iteration 28 UI fixtures: `setup` creates TEST UPI channel + TEST user + stuck pending payment; `cleanup` removes them.
import os, sys, json, uuid
from datetime import datetime, timezone, timedelta
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv
load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = "/tmp/iter28_ui_state.json"
a = requests.Session()
a.headers["Authorization"] = "Bearer " + a.post(f"{API}/auth/login", json={"email": "admin@coinclash.io", "password": "admin123"}).json()["token"]

if sys.argv[1] == "setup":
    c = a.post(f"{API}/admin/payment-channels", json={"name": "TEST_UPI_UI", "type": "manual_upi", "enabled": True,
               "upi_id": "testmerchant@upi", "account_name": "TEST", "min_amount": 100, "max_amount": 5000,
               "fixed_amounts": [100, 500]}).json()
    cid = c.get("id") or c.get("channel", {}).get("id")
    u = "TEST_s" + uuid.uuid4().hex[:6]
    r = requests.post(f"{API}/auth/register", json={"email": f"{u.lower()}@example.com", "username": u, "password": "Passw0rd123"})
    uid = str(mdb.users.find_one({"username": u})["_id"])
    p = mdb.manual_payments.insert_one({"user_id": uid, "username": u, "channel_id": cid, "channel_name": "TEST_UPI_UI",
        "amount": 250, "currency": "inr", "network": None, "utr": "TEST" + uuid.uuid4().hex[:8], "status": "pending",
        "created_at": datetime.now(timezone.utc) - timedelta(minutes=47)})
    json.dump({"cid": cid, "uid": uid, "pid": str(p.inserted_id), "user": u}, open(STATE, "w"))
    print(json.load(open(STATE)))
else:
    s = json.load(open(STATE))
    print(a.delete(f"{API}/admin/payment-channels/{s['cid']}").status_code)
    mdb.manual_payments.delete_many({"user_id": s["uid"]})
    print("cleaned", s)
