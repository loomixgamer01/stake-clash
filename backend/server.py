from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import json
import asyncio
import logging
import secrets
import random
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Literal

import bcrypt
import jwt
from bson import ObjectId
from fastapi import FastAPI, APIRouter, Request, Response, HTTPException, Depends
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

from emergentintegrations.payments.stripe.checkout import (
    StripeCheckout,
    CheckoutSessionRequest,
)

# ---------------------------------------------------------------------------
# Setup
# ---------------------------------------------------------------------------
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("coinclash")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

JWT_ALGORITHM = "HS256"
STARTER_COINS = 1000
COIN_PACKS = {
    "starter":  {"amount": 5.0,  "coins": 500,  "label": "Starter Pack"},
    "rookie":   {"amount": 10.0, "coins": 1200, "label": "Rookie Pack"},
    "pro":      {"amount": 20.0, "coins": 2700, "label": "Pro Pack"},
    "whale":    {"amount": 50.0, "coins": 7500, "label": "Whale Pack"},
}

app = FastAPI(title="CoinClash API")
api = APIRouter(prefix="/api")

# In-memory pub/sub for SSE
event_subscribers: "set[asyncio.Queue]" = set()
# Presence: user_id -> {"count": int, "username": str}
presence: "dict[str, dict]" = {}


def broadcast(event_type: str, payload: dict) -> None:
    """Push an event to all SSE subscribers (non-blocking)."""
    msg = {"type": event_type, "payload": payload, "ts": datetime.now(timezone.utc).isoformat()}
    for q in list(event_subscribers):
        try:
            q.put_nowait(msg)
        except asyncio.QueueFull:
            pass


def presence_add(user: dict) -> None:
    uid = str(user["_id"])
    entry = presence.get(uid)
    if entry:
        entry["count"] += 1
    else:
        presence[uid] = {"count": 1, "username": user["username"]}
        broadcast("presence_join", {"user_id": uid, "username": user["username"]})


def presence_remove(uid: str) -> None:
    entry = presence.get(uid)
    if not entry:
        return
    entry["count"] -= 1
    if entry["count"] <= 0:
        username = entry["username"]
        del presence[uid]
        broadcast("presence_leave", {"user_id": uid, "username": username})


async def create_notification(recipient_id: str, type_: str, message: str, payload: dict | None = None) -> dict:
    doc = {
        "recipient_id": recipient_id,
        "type": type_,
        "message": message,
        "payload": payload or {},
        "read": False,
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.notifications.insert_one(doc)
    doc["_id"] = res.inserted_id
    broadcast("notification", {
        "id": str(doc["_id"]),
        "recipient_id": recipient_id,
        "type": type_,
        "message": message,
        "payload": payload or {},
        "read": False,
        "created_at": doc["created_at"].isoformat(),
    })
    return doc


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))


def get_jwt_secret() -> str:
    return os.environ["JWT_SECRET"]


def create_access_token(user_id: str, email: str) -> str:
    payload = {
        "sub": user_id,
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(days=7),
        "type": "access",
    }
    return jwt.encode(payload, get_jwt_secret(), algorithm=JWT_ALGORITHM)


def set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,
        secure=True,
        samesite="none",
        max_age=60 * 60 * 24 * 7,
        path="/",
    )


def public_user(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "email": doc["email"],
        "username": doc["username"],
        "coins": doc.get("coins", 0),
        "wins": doc.get("wins", 0),
        "losses": doc.get("losses", 0),
        "created_at": doc["created_at"].isoformat() if isinstance(doc.get("created_at"), datetime) else doc.get("created_at"),
    }


def public_bet(doc: dict, users_cache: dict | None = None) -> dict:
    users_cache = users_cache or {}
    out = {
        "id": str(doc["_id"]),
        "game": doc["game"],
        "stake": doc["stake"],
        "status": doc["status"],
        "creator_id": doc["creator_id"],
        "creator_username": users_cache.get(doc["creator_id"], doc.get("creator_username")),
        "creator_choice": doc.get("creator_choice"),
        "opponent_id": doc.get("opponent_id"),
        "opponent_username": users_cache.get(doc.get("opponent_id"), doc.get("opponent_username")),
        "opponent_choice": doc.get("opponent_choice"),
        "invited_username": doc.get("invited_username"),
        "secret": doc.get("secret"),
        "winner_id": doc.get("winner_id"),
        "winner_username": users_cache.get(doc.get("winner_id"), doc.get("winner_username")),
        "payout": doc.get("payout"),
        "is_draw": doc.get("is_draw", False),
        "created_at": doc["created_at"].isoformat() if isinstance(doc.get("created_at"), datetime) else doc.get("created_at"),
        "settled_at": doc["settled_at"].isoformat() if isinstance(doc.get("settled_at"), datetime) else doc.get("settled_at"),
    }
    return out


async def get_current_user(request: Request) -> dict:
    token = request.cookies.get("access_token")
    if not token:
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, get_jwt_secret(), algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"_id": ObjectId(payload["sub"])})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class RegisterIn(BaseModel):
    email: EmailStr
    username: str = Field(min_length=3, max_length=20)
    password: str = Field(min_length=6, max_length=100)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class CreateBetIn(BaseModel):
    game: Literal["coinflip", "numberguess"]
    stake: int = Field(gt=0, le=1000000)
    creator_choice: Optional[str] = None  # "heads"/"tails" for coinflip, "1".."100" for numberguess
    invited_username: Optional[str] = None


class JoinBetIn(BaseModel):
    opponent_choice: Optional[str] = None  # required for numberguess; auto for coinflip


class CheckoutIn(BaseModel):
    pack_id: str
    origin_url: str


# ---------------------------------------------------------------------------
# Auth routes
# ---------------------------------------------------------------------------
@api.post("/auth/register")
async def register(payload: RegisterIn, response: Response):
    email = payload.email.lower().strip()
    username = payload.username.strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    if await db.users.find_one({"username_lower": username.lower()}):
        raise HTTPException(status_code=400, detail="Username already taken")
    doc = {
        "email": email,
        "username": username,
        "username_lower": username.lower(),
        "password_hash": hash_password(payload.password),
        "coins": STARTER_COINS,
        "wins": 0,
        "losses": 0,
        "created_at": datetime.now(timezone.utc),
    }
    result = await db.users.insert_one(doc)
    doc["_id"] = result.inserted_id
    token = create_access_token(str(result.inserted_id), email)
    set_auth_cookie(response, token)
    return {"user": public_user(doc), "token": token}


@api.post("/auth/login")
async def login(payload: LoginIn, response: Response):
    email = payload.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token(str(user["_id"]), email)
    set_auth_cookie(response, token)
    return {"user": public_user(user), "token": token}


@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"ok": True}


@api.get("/auth/me")
async def me(user=Depends(get_current_user)):
    return {"user": public_user(user)}


# ---------------------------------------------------------------------------
# Users (search for invites + leaderboard)
# ---------------------------------------------------------------------------
@api.get("/users/search")
async def search_users(q: str, user=Depends(get_current_user)):
    if not q or len(q) < 2:
        return {"users": []}
    cursor = db.users.find({"username_lower": {"$regex": f"^{q.lower()}"}}).limit(10)
    results = []
    async for u in cursor:
        if str(u["_id"]) == str(user["_id"]):
            continue
        results.append({"id": str(u["_id"]), "username": u["username"]})
    return {"users": results}


@api.get("/leaderboard")
async def leaderboard(user=Depends(get_current_user)):
    cursor = db.users.find({}).sort([("wins", -1), ("coins", -1)]).limit(20)
    out = []
    async for u in cursor:
        out.append({
            "username": u["username"],
            "wins": u.get("wins", 0),
            "losses": u.get("losses", 0),
            "coins": u.get("coins", 0),
        })
    return {"leaderboard": out}


# ---------------------------------------------------------------------------
# Bets
# ---------------------------------------------------------------------------
async def _resolve_username_cache(bet_docs: List[dict]) -> dict:
    ids = set()
    for b in bet_docs:
        for k in ("creator_id", "opponent_id", "winner_id"):
            if b.get(k):
                ids.add(b[k])
    if not ids:
        return {}
    cursor = db.users.find({"_id": {"$in": [ObjectId(i) for i in ids]}})
    cache = {}
    async for u in cursor:
        cache[str(u["_id"])] = u["username"]
    return cache


@api.post("/bets")
async def create_bet(payload: CreateBetIn, user=Depends(get_current_user)):
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")

    if payload.game == "coinflip":
        choice = (payload.creator_choice or "heads").lower()
        if choice not in ("heads", "tails"):
            raise HTTPException(status_code=400, detail="Choice must be heads or tails")
    else:  # numberguess
        try:
            n = int(payload.creator_choice)
            if n < 1 or n > 100:
                raise ValueError
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Pick a number between 1 and 100")
        choice = str(n)

    invited_username = None
    invited_lower = None
    if payload.invited_username:
        invited = (payload.invited_username or "").strip()
        if invited.lower() == user["username"].lower():
            raise HTTPException(status_code=400, detail="Cannot invite yourself")
        target = await db.users.find_one({"username_lower": invited.lower()})
        if not target:
            raise HTTPException(status_code=404, detail="Invited user not found")
        invited_username = target["username"]
        invited_lower = target["username_lower"]

    # Deduct stake (escrow)
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -payload.stake}})

    doc = {
        "game": payload.game,
        "stake": payload.stake,
        "creator_id": str(user["_id"]),
        "creator_username": user["username"],
        "creator_choice": choice,
        "invited_username": invited_username,
        "invited_lower": invited_lower,
        "status": "open",
        "created_at": datetime.now(timezone.utc),
    }
    result = await db.bets.insert_one(doc)
    doc["_id"] = result.inserted_id
    bet_public = public_bet(doc)
    broadcast("bet_created", bet_public)
    if invited_username:
        target = await db.users.find_one({"username_lower": invited_lower})
        if target:
            await create_notification(
                str(target["_id"]),
                "invite",
                f"@{user['username']} invited you to a {payload.game} bet for {payload.stake} coins",
                {"bet_id": str(result.inserted_id)},
            )
    return {"bet": bet_public}


@api.get("/bets")
async def list_bets(scope: str = "open", skip: int = 0, limit: int = 30, user=Depends(get_current_user)):
    limit = max(1, min(100, limit))
    skip = max(0, skip)
    uid = str(user["_id"])
    if scope == "open":
        # open public bets (no invitation) + bets where I'm invited
        query = {
            "status": "open",
            "creator_id": {"$ne": uid},
            "$or": [
                {"invited_lower": None},
                {"invited_lower": user["username"].lower()},
            ],
        }
    elif scope == "mine":
        query = {"$or": [{"creator_id": uid}, {"opponent_id": uid}]}
    elif scope == "history":
        query = {"status": "completed", "$or": [{"creator_id": uid}, {"opponent_id": uid}]}
    elif scope == "invites":
        query = {"status": "open", "invited_lower": user["username"].lower()}
    else:
        raise HTTPException(status_code=400, detail="Invalid scope")

    cursor = db.bets.find(query).sort("created_at", -1).skip(skip).limit(limit)
    docs = [d async for d in cursor]
    cache = await _resolve_username_cache(docs)
    total = await db.bets.count_documents(query)
    bets = [public_bet(d, cache) for d in docs]
    return {"bets": bets, "total": total, "has_more": skip + len(bets) < total}


@api.get("/bets/{bet_id}")
async def get_bet(bet_id: str, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    cache = await _resolve_username_cache([doc])
    return {"bet": public_bet(doc, cache)}


@api.post("/bets/{bet_id}/join")
async def join_bet(bet_id: str, payload: JoinBetIn, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    if doc["status"] != "open":
        raise HTTPException(status_code=400, detail="Bet is not open")
    if doc["creator_id"] == str(user["_id"]):
        raise HTTPException(status_code=400, detail="Cannot join your own bet")
    if doc.get("invited_lower") and doc["invited_lower"] != user["username"].lower():
        raise HTTPException(status_code=403, detail="This bet is private")
    if user.get("coins", 0) < doc["stake"]:
        raise HTTPException(status_code=400, detail="Not enough coins")

    # Determine opponent choice + secret
    if doc["game"] == "coinflip":
        opponent_choice = "tails" if doc["creator_choice"] == "heads" else "heads"
        secret = random.choice(["heads", "tails"])
        creator_wins = secret == doc["creator_choice"]
        is_draw = False
    else:
        try:
            n = int(payload.opponent_choice)
            if n < 1 or n > 100 or str(n) == doc["creator_choice"]:
                raise ValueError
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Pick a different number between 1 and 100")
        opponent_choice = str(n)
        secret = str(random.randint(1, 100))
        d_creator = abs(int(doc["creator_choice"]) - int(secret))
        d_opp = abs(int(opponent_choice) - int(secret))
        if d_creator == d_opp:
            is_draw = True
            creator_wins = False
        else:
            is_draw = False
            creator_wins = d_creator < d_opp

    # Deduct opponent stake
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -doc["stake"]}})

    pot = doc["stake"] * 2
    winner_id = None
    winner_username = None
    payout = 0

    if is_draw:
        # refund both
        await db.users.update_one({"_id": ObjectId(doc["creator_id"])}, {"$inc": {"coins": doc["stake"]}})
        await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": doc["stake"]}})
    else:
        if creator_wins:
            winner_id = doc["creator_id"]
            winner_username = doc["creator_username"]
            await db.users.update_one({"_id": ObjectId(doc["creator_id"])},
                                      {"$inc": {"coins": pot, "wins": 1}})
            await db.users.update_one({"_id": user["_id"]}, {"$inc": {"losses": 1}})
        else:
            winner_id = str(user["_id"])
            winner_username = user["username"]
            await db.users.update_one({"_id": user["_id"]},
                                      {"$inc": {"coins": pot, "wins": 1}})
            await db.users.update_one({"_id": ObjectId(doc["creator_id"])}, {"$inc": {"losses": 1}})
        payout = pot

    update = {
        "opponent_id": str(user["_id"]),
        "opponent_username": user["username"],
        "opponent_choice": opponent_choice,
        "secret": secret,
        "winner_id": winner_id,
        "winner_username": winner_username,
        "payout": payout,
        "is_draw": is_draw,
        "status": "completed",
        "settled_at": datetime.now(timezone.utc),
    }
    await db.bets.update_one({"_id": doc["_id"]}, {"$set": update})
    doc.update(update)
    bet_public = public_bet(doc)
    broadcast("bet_settled", bet_public)

    # Notify creator (the joiner already gets the result via API response)
    creator_id = doc["creator_id"]
    if is_draw:
        msg = f"Your {doc['game']} bet vs @{user['username']} ended in a draw. Stakes refunded."
    elif winner_id == creator_id:
        msg = f"You won {payout} coins! @{user['username']} joined your {doc['game']} bet."
    else:
        msg = f"You lost the {doc['game']} bet vs @{user['username']} (-{doc['stake']})."
    await create_notification(creator_id, "bet_settled", msg, {"bet_id": str(doc['_id'])})

    return {"bet": bet_public}


@api.post("/bets/{bet_id}/cancel")
async def cancel_bet(bet_id: str, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    if doc["creator_id"] != str(user["_id"]):
        raise HTTPException(status_code=403, detail="Not your bet")
    if doc["status"] != "open":
        raise HTTPException(status_code=400, detail="Cannot cancel non-open bet")
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": doc["stake"]}})
    await db.bets.update_one({"_id": doc["_id"]}, {"$set": {"status": "cancelled", "settled_at": datetime.now(timezone.utc)}})
    broadcast("bet_cancelled", {"id": str(doc["_id"])})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Payments (Stripe)
# ---------------------------------------------------------------------------
@api.get("/coin-packs")
async def list_coin_packs():
    return {"packs": [{"id": k, **v} for k, v in COIN_PACKS.items()]}


@api.post("/payments/checkout")
async def create_checkout(payload: CheckoutIn, request: Request, user=Depends(get_current_user)):
    if payload.pack_id not in COIN_PACKS:
        raise HTTPException(status_code=400, detail="Invalid pack")
    pack = COIN_PACKS[payload.pack_id]

    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    stripe_checkout = StripeCheckout(api_key=os.environ["STRIPE_API_KEY"], webhook_url=webhook_url)

    origin = payload.origin_url.rstrip("/")
    success_url = f"{origin}/payment/success?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{origin}/wallet"
    metadata = {
        "user_id": str(user["_id"]),
        "pack_id": payload.pack_id,
        "coins": str(pack["coins"]),
    }
    req = CheckoutSessionRequest(
        amount=float(pack["amount"]),
        currency="usd",
        success_url=success_url,
        cancel_url=cancel_url,
        metadata=metadata,
    )
    session = await stripe_checkout.create_checkout_session(req)

    await db.payment_transactions.insert_one({
        "session_id": session.session_id,
        "user_id": str(user["_id"]),
        "pack_id": payload.pack_id,
        "amount": float(pack["amount"]),
        "currency": "usd",
        "coins": pack["coins"],
        "payment_status": "initiated",
        "status": "pending",
        "credited": False,
        "metadata": metadata,
        "created_at": datetime.now(timezone.utc),
    })
    return {"url": session.url, "session_id": session.session_id}


@api.get("/payments/status/{session_id}")
async def payment_status(session_id: str, request: Request, user=Depends(get_current_user)):
    txn = await db.payment_transactions.find_one({"session_id": session_id})
    if not txn:
        raise HTTPException(status_code=404, detail="Session not found")
    if txn["user_id"] != str(user["_id"]):
        raise HTTPException(status_code=403, detail="Forbidden")

    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    stripe_checkout = StripeCheckout(api_key=os.environ["STRIPE_API_KEY"], webhook_url=webhook_url)
    status = await stripe_checkout.get_checkout_status(session_id)

    update = {
        "payment_status": status.payment_status,
        "status": status.status,
        "updated_at": datetime.now(timezone.utc),
    }
    await db.payment_transactions.update_one({"session_id": session_id}, {"$set": update})

    if status.payment_status == "paid" and not txn.get("credited"):
        # credit only once
        result = await db.payment_transactions.update_one(
            {"session_id": session_id, "credited": {"$ne": True}},
            {"$set": {"credited": True, "credited_at": datetime.now(timezone.utc)}},
        )
        if result.modified_count == 1:
            await db.users.update_one(
                {"_id": ObjectId(txn["user_id"])},
                {"$inc": {"coins": txn["coins"]}},
            )
    refreshed = await db.payment_transactions.find_one({"session_id": session_id})
    return {
        "payment_status": refreshed["payment_status"],
        "status": refreshed["status"],
        "credited": refreshed.get("credited", False),
        "coins": refreshed["coins"],
        "amount": refreshed["amount"],
    }


@api.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    body = await request.body()
    sig = request.headers.get("Stripe-Signature", "")
    host_url = str(request.base_url).rstrip("/")
    webhook_url = f"{host_url}/api/webhook/stripe"
    stripe_checkout = StripeCheckout(api_key=os.environ["STRIPE_API_KEY"], webhook_url=webhook_url)
    try:
        event = await stripe_checkout.handle_webhook(body, sig)
    except Exception as e:
        logger.exception("Webhook error")
        return JSONResponse(status_code=400, content={"error": str(e)})

    if event.session_id:
        txn = await db.payment_transactions.find_one({"session_id": event.session_id})
        if txn:
            await db.payment_transactions.update_one(
                {"session_id": event.session_id},
                {"$set": {"payment_status": event.payment_status, "updated_at": datetime.now(timezone.utc)}},
            )
            if event.payment_status == "paid" and not txn.get("credited"):
                result = await db.payment_transactions.update_one(
                    {"session_id": event.session_id, "credited": {"$ne": True}},
                    {"$set": {"credited": True, "credited_at": datetime.now(timezone.utc)}},
                )
                if result.modified_count == 1:
                    await db.users.update_one(
                        {"_id": ObjectId(txn["user_id"])},
                        {"$inc": {"coins": txn["coins"]}},
                    )
    return {"ok": True}


# ---------------------------------------------------------------------------
# Notifications + SSE
# ---------------------------------------------------------------------------
@api.get("/notifications")
async def list_notifications(skip: int = 0, limit: int = 20, user=Depends(get_current_user)):
    limit = max(1, min(100, limit))
    skip = max(0, skip)
    cursor = db.notifications.find({"recipient_id": str(user["_id"])}).sort("created_at", -1).skip(skip).limit(limit)
    out = []
    async for n in cursor:
        out.append({
            "id": str(n["_id"]),
            "type": n["type"],
            "message": n["message"],
            "payload": n.get("payload", {}),
            "read": n.get("read", False),
            "created_at": n["created_at"].isoformat() if isinstance(n.get("created_at"), datetime) else n.get("created_at"),
        })
    total = await db.notifications.count_documents({"recipient_id": str(user["_id"])})
    unread = await db.notifications.count_documents({"recipient_id": str(user["_id"]), "read": False})
    return {"notifications": out, "unread": unread, "total": total, "has_more": skip + len(out) < total}


@api.post("/notifications/{nid}/read")
async def mark_read(nid: str, user=Depends(get_current_user)):
    await db.notifications.update_one(
        {"_id": ObjectId(nid), "recipient_id": str(user["_id"])},
        {"$set": {"read": True}},
    )
    return {"ok": True}


@api.post("/notifications/read-all")
async def mark_all_read(user=Depends(get_current_user)):
    await db.notifications.update_many(
        {"recipient_id": str(user["_id"]), "read": False},
        {"$set": {"read": True}},
    )
    return {"ok": True}


@api.get("/events")
async def sse_events(request: Request, user=Depends(get_current_user)):
    queue: asyncio.Queue = asyncio.Queue(maxsize=100)
    event_subscribers.add(queue)
    user_id = str(user["_id"])
    presence_add(user)

    async def gen():
        try:
            # Initial snapshot of presence
            snapshot = [{"user_id": uid, "username": v["username"]} for uid, v in presence.items()]
            yield f"data: {json.dumps({'type': 'hello', 'payload': {'online': snapshot}})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    ev = await asyncio.wait_for(queue.get(), timeout=20)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
                    continue
                # Filter notifications to only the recipient
                if ev["type"] == "notification" and ev["payload"].get("recipient_id") != user_id:
                    continue
                yield f"data: {json.dumps(ev)}\n\n"
        finally:
            event_subscribers.discard(queue)
            presence_remove(user_id)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@api.get("/presence")
async def get_presence(user=Depends(get_current_user)):
    return {
        "online": [{"user_id": uid, "username": v["username"]} for uid, v in presence.items()]
    }


# ---------------------------------------------------------------------------
# Mount
# ---------------------------------------------------------------------------
app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.environ.get("FRONTEND_URL", "*")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def on_startup():
    await db.users.create_index("email", unique=True)
    await db.users.create_index("username_lower", unique=True)
    await db.bets.create_index([("status", 1), ("created_at", -1)])
    await db.payment_transactions.create_index("session_id", unique=True)
    await db.notifications.create_index([("recipient_id", 1), ("created_at", -1)])

    # Seed admin
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@coinclash.io").lower()
    admin_password = os.environ.get("ADMIN_PASSWORD", "admin123")
    existing = await db.users.find_one({"email": admin_email})
    if not existing:
        await db.users.insert_one({
            "email": admin_email,
            "username": "admin",
            "username_lower": "admin",
            "password_hash": hash_password(admin_password),
            "coins": 5000,
            "wins": 0,
            "losses": 0,
            "role": "admin",
            "created_at": datetime.now(timezone.utc),
        })
        logger.info("Admin seeded: %s", admin_email)


@app.on_event("shutdown")
async def on_shutdown():
    client.close()
