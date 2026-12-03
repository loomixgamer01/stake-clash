# Helper (iteration 31): seed / cleanup a TEST member deposit + pending withdrawal for player agent.
import os, sys, uuid, json
from datetime import datetime, timezone
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
mdb = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
STATE = "/tmp/iter31_seed.json"

if sys.argv[1] == "seed":
    p = mdb.users.find_one({"email": "player@coinclash.io"})
    tag = uuid.uuid4().hex[:8]
    r = requests.post(f"{API}/auth/register", json={"email": f"test_{tag}@example.com", "username": f"TEST_{tag}",
                                                   "password": "Testpass123!", "referral_code": p["referral_code"]})
    uid = r.json()["user"]["id"]
    pay = mdb.manual_payments.insert_one({"user_id": uid, "username": f"TEST_{tag}", "channel_id": "test", "channel_name": "TEST",
                                          "amount": 50, "currency": "inr", "utr": f"TEST{tag}", "status": "approved",
                                          "created_at": datetime.now(timezone.utc)}).inserted_id
    w = mdb.withdrawals.insert_one({"user_id": str(p["_id"]), "username": p["username"], "amount": 123, "currency": "inr",
                                    "method": "upi", "upi_id": "test@okaxis", "account_name": "Test User", "status": "pending",
                                    "is_demo": False, "created_at": datetime.now(timezone.utc)}).inserted_id
    json.dump({"user": uid, "pay": str(pay), "wd": str(w)}, open(STATE, "w"))
    print(json.dumps({"user": uid, "pay": str(pay), "wd": str(w)}))
else:
    s = json.load(open(STATE))
    print("wd status", mdb.withdrawals.find_one({"_id": ObjectId(s["wd"])}, {"status": 1}))
    mdb.withdrawals.delete_one({"_id": ObjectId(s["wd"])})
    mdb.manual_payments.delete_one({"_id": ObjectId(s["pay"])})
    mdb.users.delete_one({"_id": ObjectId(s["user"])})
    mdb.notifications.delete_many({"user_id": s["user"]})
    print("cleaned")
