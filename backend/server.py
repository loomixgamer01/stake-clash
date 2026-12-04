from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import json
import uuid
import re
import asyncio
import httpx
import logging
import secrets
import random
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Literal, Dict, Any

import bcrypt
import jwt
from bson import ObjectId
from fastapi import FastAPI, APIRouter, Request, Response, HTTPException, Depends
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel, Field, EmailStr, field_validator, model_validator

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
    "starter":  {"amount": 100.0,  "coins": 100,  "label": "Starter Pack"},
    "rookie":   {"amount": 500.0,  "coins": 525,  "label": "Rookie Pack (+5%)"},
    "pro":      {"amount": 1000.0, "coins": 1100, "label": "Pro Pack (+10%)"},
    "whale":    {"amount": 5000.0, "coins": 5750, "label": "Whale Pack (+15%)"},
}
CURRENCY = "inr"
DEFAULT_RTP = 0.98
_rng = secrets.SystemRandom()
AVIATOR_HOUSE_EDGE = 0.03
MINES_HOUSE_EDGE = 0.03
# Per-game RTP (same for every player, published on /fairness). Admin-editable 70%-99%.
GAME_RTP_DEFAULTS = {"quick": 0.98, "mines": 0.97, "plinko": 0.97, "color": 0.90, "number": 0.90, "aviator": 0.97}
GAME_RTP_LABELS = {"quick": "Coin Flip / Dice / Number vs House", "mines": "Mines", "plinko": "BeadFall (Plinko)",
                   "color": "Color Lottery", "number": "Number Lottery", "aviator": "Aviator"}
GAME_RTP_MIN, GAME_RTP_MAX = 0.70, 0.99
GAME_RTP: dict = dict(GAME_RTP_DEFAULTS)


async def load_game_rtp() -> dict:
    doc = await db.settings.find_one({"_id": "game_rtp"}) or {}
    for k, v in (doc.get("values") or {}).items():
        if k in GAME_RTP_DEFAULTS:
            GAME_RTP[k] = float(v)
    return GAME_RTP


def lottery_payouts(game: str) -> dict:
    r = GAME_RTP["color" if game == "color" else "number"]
    return {"red": round(r / 0.4, 2), "green": round(r / 0.4, 2), "violet": round(r / 0.2, 2),
            "big": round(r / 0.5, 2), "small": round(r / 0.5, 2), "digit": round(r / 0.1, 2)}
BOT_USERNAME = "house"
BOT_EMAIL = "house@coinclash.io"

app = FastAPI(title="Loomix API")
api = APIRouter(prefix="/api")

# In-memory pub/sub for SSE
event_subscribers: "set[asyncio.Queue]" = set()
# Presence: user_id -> {"count": int, "username": str}
presence: "dict[str, dict]" = {}


INSTANCE_ID = uuid.uuid4().hex


def _deliver_local(msg: dict) -> None:
    for q in list(event_subscribers):
        try:
            q.put_nowait(msg)
        except asyncio.QueueFull:
            pass


def broadcast(event_type: str, payload: dict) -> None:
    """Push an event to SSE subscribers on this replica and relay it to the others via Mongo."""
    msg = {"type": event_type, "payload": payload, "ts": datetime.now(timezone.utc).isoformat()}
    _deliver_local(msg)
    try:
        asyncio.get_running_loop()
        asyncio.ensure_future(_relay_write(json.loads(json.dumps(msg, default=str))))
    except RuntimeError:
        pass


EVENT_RING_SLOTS = 1000


async def _relay_write(msg: dict) -> None:
    """Fixed-size ring of recent events (slots are overwritten, nothing is deleted)."""
    try:
        c = await db.counters.find_one_and_update({"_id": "event_seq"}, {"$inc": {"seq": 1}},
                                                  upsert=True, return_document=ReturnDocument.AFTER)
        await db.event_ring.update_one({"_id": c["seq"] % EVENT_RING_SLOTS},
                                       {"$set": {"seq": c["seq"], "origin": INSTANCE_ID, "msg": msg}}, upsert=True)
    except Exception:
        logger.exception("Event relay write failed")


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
# Settings (RTP) helpers
# ---------------------------------------------------------------------------
async def get_rtp() -> float:
    doc = await db.settings.find_one({"_id": "rtp"})
    if doc:
        try:
            return float(doc.get("value", DEFAULT_RTP))
        except (TypeError, ValueError):
            return DEFAULT_RTP
    return DEFAULT_RTP


async def set_rtp(value: float) -> float:
    value = max(0.80, min(1.00, float(value)))
    await db.settings.update_one({"_id": "rtp"}, {"$set": {"value": value}}, upsert=True)
    return value




async def get_stripe_key() -> str:
    doc = await db.settings.find_one({"_id": "stripe_api_key"})
    if doc and doc.get("value"):
        return str(doc["value"])
    return os.environ.get("STRIPE_API_KEY", "")


async def set_stripe_key(value: str) -> bool:
    await db.settings.update_one({"_id": "stripe_api_key"}, {"$set": {"value": value}}, upsert=True)
    return True


# First-deposit bonus settings ----
DEFAULT_FIRST_DEPOSIT_BONUS = {"enabled": True, "percent": 50.0, "min_deposit": 100, "max_bonus": 500}


async def get_first_deposit_bonus() -> dict:
    doc = await db.settings.find_one({"_id": "first_deposit_bonus"})
    if not doc or "value" not in doc:
        return dict(DEFAULT_FIRST_DEPOSIT_BONUS)
    v = doc["value"]
    return {
        "enabled": bool(v.get("enabled", True)),
        "percent": float(v.get("percent", 50)),
        "min_deposit": int(v.get("min_deposit", 100)),
        "max_bonus": int(v.get("max_bonus", 500)),
    }


async def set_first_deposit_bonus(payload: dict) -> dict:
    await db.settings.update_one({"_id": "first_deposit_bonus"}, {"$set": {"value": payload}}, upsert=True)
    return payload


async def get_bot_user() -> dict:
    bot = await db.users.find_one({"email": BOT_EMAIL})
    if not bot:
        bot_doc = {
            "email": BOT_EMAIL,
            "username": BOT_USERNAME,
            "username_lower": BOT_USERNAME.lower(),
            "password_hash": hash_password(secrets.token_hex(16)),
            "coins": 10_000_000,
            "wins": 0,
            "losses": 0,
            "role": "bot",
            "created_at": datetime.now(timezone.utc),
        }
        res = await db.users.insert_one(bot_doc)
        bot_doc["_id"] = res.inserted_id
        bot = bot_doc
    return bot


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
        "role": doc.get("role", "user"),
        "referral_code": doc.get("referral_code"),
        "referred_by": doc.get("referred_by_username"),
        "telegram_username": doc.get("telegram_username"),
        "created_at": doc["created_at"].isoformat() if isinstance(doc.get("created_at"), datetime) else doc.get("created_at"),
    }


SIM_USERNAMES = [
    "rohan_x", "neha22", "arjun.k", "priya_77", "vikram", "sara_p",
    "amitr", "kiara99", "dev_singh", "tanya", "rahulm", "isha",
    "manish", "kavya", "siddharth", "anya42", "rishabh", "meera",
]


def _mask_house(username: str | None, seed: str | None = None) -> str | None:
    """Replace the internal 'house' bot username with a deterministic
    believable name. Players never see '@house' in any user-facing output."""
    if not username:
        return username
    if str(username).lower() in ("house", "@house"):
        return "Loomix House"
    return username


def public_bet(doc: dict, users_cache: dict | None = None, viewer_id: str | None = None) -> dict:
    users_cache = users_cache or {}
    creator_choice = doc.get("creator_choice")
    opponent_choice = doc.get("opponent_choice")
    if doc.get("status") == "picking":
        if viewer_id != doc.get("creator_id"):
            creator_choice = None
        if viewer_id != doc.get("opponent_id"):
            opponent_choice = None
    seed_id = str(doc.get("_id", ""))
    raw_creator = users_cache.get(doc["creator_id"], doc.get("creator_username"))
    raw_opponent = users_cache.get(doc.get("opponent_id"), doc.get("opponent_username"))
    raw_winner = users_cache.get(doc.get("winner_id"), doc.get("winner_username"))
    out = {
        "id": str(doc["_id"]),
        "game": doc["game"],
        "stake": doc["stake"],
        "status": doc["status"],
        "creator_id": doc["creator_id"],
        "creator_username": _mask_house(raw_creator, seed_id + "C"),
        "creator_choice": creator_choice,
        "opponent_id": doc.get("opponent_id"),
        "opponent_username": _mask_house(raw_opponent, seed_id + "O"),
        "opponent_choice": opponent_choice,
        "invited_username": _mask_house(doc.get("invited_username"), seed_id + "I"),
        "secret": doc.get("secret"),
        "winner_id": doc.get("winner_id"),
        "winner_username": _mask_house(raw_winner, seed_id + "W"),
        "payout": doc.get("payout"),
        "is_draw": doc.get("is_draw", False),
        "is_quickplay": doc.get("is_quickplay", False),
        "house_rake": doc.get("house_rake"),
        "creator_pick_locked": doc.get("creator_choice") is not None,
        "opponent_pick_locked": doc.get("opponent_choice") is not None,
        "created_at": doc["created_at"].isoformat() if isinstance(doc.get("created_at"), datetime) else doc.get("created_at"),
        "settled_at": doc["settled_at"].isoformat() if isinstance(doc.get("settled_at"), datetime) else doc.get("settled_at"),
    }
    return out


async def get_current_user(request: Request) -> dict:
    candidates = []
    if request.cookies.get("access_token"):
        candidates.append(request.cookies["access_token"])
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        candidates.append(auth[7:])
    if request.headers.get("X-Auth-Token"):
        candidates.append(request.headers["X-Auth-Token"])
    if request.url.path.endswith("/events") and request.query_params.get("token"):
        candidates.append(request.query_params["token"])  # EventSource cannot send headers
    if not candidates:
        raise HTTPException(status_code=401, detail="Not authenticated")
    payload, err = None, "Invalid token"
    for token in candidates:
        try:
            payload = jwt.decode(token, get_jwt_secret(), algorithms=[JWT_ALGORITHM])
            break
        except jwt.ExpiredSignatureError:
            err = "Token expired"
        except jwt.InvalidTokenError:
            pass
    if not payload:
        raise HTTPException(status_code=401, detail=err)
    user = await db.users.find_one({"_id": ObjectId(payload["sub"])})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    if user.get("banned"):
        raise HTTPException(status_code=403, detail="Account suspended. Contact support.")
    return user


async def get_admin_user(user=Depends(get_current_user)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Admin only")
    return user


async def get_manager_or_admin(user=Depends(get_current_user)) -> dict:
    """Allow either an admin OR a manager. Managers see only their team's data."""
    if user.get("role") not in ("admin", "manager"):
        raise HTTPException(status_code=403, detail="Manager or admin only")
    return user


async def _team_user_ids_of(manager_id: str, max_depth: int = 5) -> List[str]:
    """Return all user_ids in this manager's downline (any depth, capped)."""
    out = set()
    frontier = {manager_id}
    for _ in range(max_depth):
        if not frontier:
            break
        cursor = db.users.find({"referred_by_user_id": {"$in": list(frontier)}, "role": {"$ne": "manager"}}, {"_id": 1})
        next_frontier = set()
        async for u in cursor:
            uid = str(u["_id"])
            if uid not in out:
                out.add(uid)
                next_frontier.add(uid)
        frontier = next_frontier
    return list(out)


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class RegisterIn(BaseModel):
    email: EmailStr
    username: str = Field(min_length=3, max_length=24, pattern=r"^[A-Za-z0-9_]+$")
    password: str = Field(min_length=8, max_length=128)
    referral_code: Optional[str] = Field(default=None, max_length=12, pattern=r"^[A-Za-z0-9]{0,12}$")
    manager_invite: Optional[str] = Field(default=None, max_length=32, pattern=r"^[A-Za-z0-9]{0,32}$")

    @field_validator("password")
    @classmethod
    def password_strength(cls, v):
        # At least one letter and one digit; reject obviously weak passwords.
        if not re.search(r"[A-Za-z]", v) or not re.search(r"\d", v):
            raise ValueError("Password must contain at least one letter and one digit")
        weak = {"password", "12345678", "qwerty12", "admin123", "letmein1", "abc12345"}
        if v.lower() in weak:
            raise ValueError("Password is too common, please choose a stronger one")
        return v

    @field_validator("username")
    @classmethod
    def clean_username(cls, v):
        v = v.strip()
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class PasswordResetRequestIn(BaseModel):
    email: EmailStr


class PasswordResetVerifyIn(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=4, max_length=10, pattern=r"^\d+$")
    new_password: str = Field(min_length=8, max_length=128)


class CreateBetIn(BaseModel):
    game: Literal["coinflip", "numberguess"]
    stake: int = Field(gt=0, le=1000000)
    creator_choice: Optional[str] = None  # heads/tails for coinflip only; numberguess picks later
    invited_username: Optional[str] = None


class JoinBetIn(BaseModel):
    opponent_choice: Optional[str] = None  # ignored for coinflip; numberguess uses /pick


class PickIn(BaseModel):
    number: int = Field(ge=1, le=100)


class QuickplayIn(BaseModel):
    game: Literal["coinflip", "numberguess", "dice"]
    stake: int = Field(gt=0, le=1000000)
    choice: str  # heads/tails | 1..100 | high/low


class SettingsIn(BaseModel):
    rtp: float = Field(ge=0.80, le=1.00)


class LotteryBetIn(BaseModel):
    game: Literal["color", "number"] = "color"
    pick: str  # color game: red|green|violet|big|small|0..9 ; number game: 0..9
    stake: int = Field(gt=0, le=1000000)


class StripeKeyIn(BaseModel):
    stripe_api_key: str = Field(min_length=8, max_length=400)


# Email settings — supports two providers: SMTP and Resend (HTTP API)
class EmailSettingsIn(BaseModel):
    enabled: bool = True
    provider: Literal["smtp", "resend"] = "smtp"
    # SMTP fields (used when provider == "smtp")
    smtp_host: str = Field(default="", max_length=200)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_user: str = Field(default="", max_length=200)
    smtp_pass: str = Field(default="", max_length=300)
    use_tls: bool = True
    # Resend fields (used when provider == "resend")
    resend_api_key: str = Field(default="", max_length=200)
    # Shared
    from_addr: str = Field(min_length=3, max_length=200)
    from_name: str = Field(default="Loomix", max_length=80)


class EmailTestIn(BaseModel):
    to: str = Field(min_length=3, max_length=200)


# Admin per-user updates
class AdminUserUpdateIn(BaseModel):
    coins_delta: Optional[int] = None  # signed; positive credit, negative debit
    role: Optional[Literal["user", "admin", "bot"]] = None
    banned: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=600)
    reason: Optional[str] = Field(default=None, max_length=300)
    is_demo: Optional[bool] = None
    demo_credit: Optional[int] = Field(default=None, ge=0, le=100000000)  # add demo coins, no turnover
    custom_commission_pct: Optional[Dict[Literal["1", "2", "3"], float]] = None  # per-member override; empty dict clears


# Payment channels & manual recharge
class PaymentChannelIn(BaseModel):
    name: str = Field(min_length=2, max_length=40)
    type: Literal["manual_upi", "manual_usdt", "nowpayments", "razorpay", "stripe", "custom"] = "manual_upi"
    enabled: bool = True
    display_order: int = 0
    qr_image_url: Optional[str] = Field(default=None, max_length=2000)
    upi_id: Optional[str] = Field(default=None, max_length=120)
    account_name: Optional[str] = Field(default=None, max_length=120)
    instructions: Optional[str] = Field(default=None, max_length=600)
    min_amount: int = Field(default=100, ge=1)
    max_amount: int = Field(default=100000, ge=1)
    fixed_amounts: List[int] = Field(default_factory=lambda: [100, 500, 1000, 2000, 5000])
    gateway_config: Optional[dict] = None
    usdt_address: Optional[str] = Field(default=None, max_length=80)
    usdt_network: Literal["TRC-20", "BEP-20"] = "TRC-20"

    @field_validator("usdt_address")
    @classmethod
    def _check_usdt_address(cls, v, info):
        if not v:
            return v
        v = v.strip()
        if not (re.fullmatch(r"T[1-9A-HJ-NP-Za-km-z]{33}", v) or re.fullmatch(r"0x[0-9a-fA-F]{40}", v)):
            raise ValueError("USDT address must be a TRC-20 (T…) or BEP-20 (0x…) address")
        return v

    @model_validator(mode="after")
    def _check_network_match(self):
        if self.type == "manual_usdt":
            if not self.usdt_address:
                raise ValueError("USDT address is required for USDT channels")
            is_bep = self.usdt_address.startswith("0x")
            if is_bep != (self.usdt_network == "BEP-20"):
                raise ValueError(f"Address doesn't match network {self.usdt_network}")
        return self


class ManualPaymentIn(BaseModel):
    channel_id: str
    amount: int = Field(ge=1, le=10000000)
    utr: str = Field(min_length=4, max_length=80)
    note: Optional[str] = Field(default=None, max_length=400)
    screenshot_url: Optional[str] = Field(default=None, max_length=2000)


class UsdtOrderIn(BaseModel):
    channel_id: str
    amount: int = Field(ge=1, le=1000000)


class ManualPaymentDecisionIn(BaseModel):
    note: Optional[str] = Field(default=None, max_length=400)


# Withdrawals
class WithdrawalIn(BaseModel):
    amount: int = Field(ge=1, le=10000000)
    upi_id: Optional[str] = Field(default=None, max_length=120)
    account_name: str = Field(min_length=2, max_length=120)
    note: Optional[str] = Field(default=None, max_length=400)
    # New fields for bank + USDT withdrawals
    method: Optional[str] = Field(default="upi", pattern=r"^(upi|bank|usdt)$")
    bank_account_id: Optional[str] = Field(default=None, max_length=64)
    usdt_address: Optional[str] = Field(default=None, max_length=64)
    currency: Optional[str] = Field(default="inr", pattern=r"^(inr|usdt)$")


class WithdrawalDecisionIn(BaseModel):
    note: Optional[str] = Field(default=None, max_length=400)
    paid_utr: Optional[str] = Field(default=None, max_length=64)


class FirstDepositBonusIn(BaseModel):
    enabled: bool = True
    percent: float = Field(default=50, ge=0, le=500)
    min_deposit: int = Field(default=100, ge=1)
    max_bonus: int = Field(default=500, ge=1)


# ---------------------------------------------------------------------------
# Fair outcomes: every result comes from a CSPRNG, identical odds for every player.
# House edge is only in the published payout tables (see /api/fairness).
# ---------------------------------------------------------------------------


class CheckoutIn(BaseModel):
    pack_id: str
    origin_url: str


# ---------------------------------------------------------------------------
# Auth routes
# ---------------------------------------------------------------------------
def _generate_referral_code() -> str:
    return secrets.token_hex(4).upper()  # 8 chars


async def _unique_referral_code() -> str:
    for _ in range(8):
        code = _generate_referral_code()
        if not await db.users.find_one({"referral_code": code}):
            return code
    # extremely unlikely
    return _generate_referral_code() + secrets.token_hex(1).upper()


@api.post("/auth/register")
async def register(payload: RegisterIn, response: Response):
    email = payload.email.lower().strip()
    username = payload.username.strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    if await db.users.find_one({"username_lower": username.lower()}):
        raise HTTPException(status_code=400, detail="Username already taken")

    # Resolve referrer chain (L1 -> L2 -> L3)
    referred_by_id = None
    referred_by_username = None
    upline_l2 = None
    upline_l3 = None
    if payload.referral_code:
        code = payload.referral_code.strip().upper()
        ref = await db.users.find_one({"referral_code": code})
        if not ref:
            raise HTTPException(status_code=400, detail="Invalid referral code")
        referred_by_id = str(ref["_id"])
        referred_by_username = ref["username"]
        upline_l2 = ref.get("referred_by_user_id")
        if upline_l2:
            l2 = await db.users.find_one({"_id": ObjectId(upline_l2)})
            upline_l3 = l2.get("referred_by_user_id") if l2 else None
    elif not payload.manager_invite:
        raise HTTPException(status_code=400, detail="Referral code is required")

    doc = {
        "email": email,
        "username": username,
        "username_lower": username.lower(),
        "password_hash": hash_password(payload.password),
        "coins": STARTER_COINS,
        "wins": 0,
        "losses": 0,
        "referral_code": await _unique_referral_code(),
        "referred_by_user_id": referred_by_id,
        "referred_by_username": referred_by_username,
        "upline_l2_user_id": upline_l2,
        "upline_l3_user_id": upline_l3,
        "created_at": datetime.now(timezone.utc),
        "first_deposit_bonus_expires_at": datetime.now(timezone.utc) + timedelta(days=30),
        **(await _consume_manager_invite(payload.manager_invite, username)),
        # Wager-progress lock: must wager STARTER_COINS × 2 before withdrawing
        "wager_progress": 0,
        "withdraw_unlock_required": SIGNUP_BONUS_TURNOVER_REQUIRED,
        "bonus_edge_required": STARTER_COINS * float((await get_referral_program())["bonus_edge_factor"]),
        "edge_generated": 0.0,
        "hedge_bet_count": 0,
        "hedge_wager_total": 0,
        "daily_wagered": 0,
        "daily_wagered_date": _today_ist_str(),
    }
    result = await db.users.insert_one(doc)
    doc["_id"] = result.inserted_id
    if doc.get("manager_invite_code"):
        claimed = await db.manager_invites.find_one_and_update(
            {"code": doc["manager_invite_code"], "used": False},
            {"$set": {"used": True, "used_by_username": username, "used_at": datetime.now(timezone.utc)}})
        if not claimed:  # lost a race for the same invite
            await db.users.update_one({"_id": result.inserted_id}, {"$set": {"role": "user"}, "$unset": {"salary_pct": ""}})
            doc["role"] = "user"
    # Welcome bonus notification (always created so the in-app daily banner has a reminder)
    try:
        fdb = await get_first_deposit_bonus()
        if fdb.get("enabled"):
            await create_notification(
                str(result.inserted_id), "welcome_bonus",
                f"🎁 Welcome! Get +{int(fdb['percent'])}% bonus on your first recharge (up to ₹{fdb['max_bonus']}). Expires in 30 days.",
                {"percent": fdb["percent"], "max_bonus": fdb["max_bonus"], "min_deposit": fdb["min_deposit"]},
            )
    except Exception:
        logger.exception("welcome bonus notification failed")
    if referred_by_id:
        # Notify the upline that a new referral joined
        await create_notification(
            referred_by_id, "referral_joined",
            f"@{username} joined using your referral code!",
            {"new_user_id": str(result.inserted_id), "username": username},
        )
    token = create_access_token(str(result.inserted_id), email)
    set_auth_cookie(response, token)
    return {"user": public_user(doc), "token": token}


# ---------------------------------------------------------------------------
# Login brute-force protection (per-IP)
# ---------------------------------------------------------------------------
LOGIN_MAX_ATTEMPTS = int(os.environ.get("LOGIN_MAX_ATTEMPTS", "5"))
LOGIN_COOLDOWN_MINUTES = int(os.environ.get("LOGIN_COOLDOWN_MINUTES", "10"))


def _client_ip(request: Request) -> str:
    # Honour X-Forwarded-For when behind a proxy (Cloudflare / nginx)
    fwd = request.headers.get("x-forwarded-for") or request.headers.get("cf-connecting-ip")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


async def _login_throttle_check(ip: str) -> None:
    now = datetime.now(timezone.utc)
    rec = await db.login_attempts.find_one({"_id": ip})
    if not rec:
        return
    blocked_until = rec.get("blocked_until")
    if blocked_until:
        # MongoDB strips tzinfo on read — re-attach UTC for safe comparison
        if blocked_until.tzinfo is None:
            blocked_until = blocked_until.replace(tzinfo=timezone.utc)
        if blocked_until > now:
            wait = int((blocked_until - now).total_seconds())
            raise HTTPException(
                status_code=429,
                detail=f"Too many failed attempts. Try again in {max(1, wait // 60) if wait >= 60 else wait} {'minutes' if wait >= 60 else 'seconds'}.",
            )


async def _login_record_failure(ip: str) -> None:
    now = datetime.now(timezone.utc)
    rec = await db.login_attempts.find_one({"_id": ip})
    count = (rec or {}).get("count", 0) + 1
    update = {"_id": ip, "count": count, "last_at": now}
    if count >= LOGIN_MAX_ATTEMPTS:
        update["blocked_until"] = now + timedelta(minutes=LOGIN_COOLDOWN_MINUTES)
        update["count"] = 0  # reset window after blocking
        logger.warning("login throttle: ip=%s blocked for %s min after %s fails",
                       ip, LOGIN_COOLDOWN_MINUTES, LOGIN_MAX_ATTEMPTS)
    await db.login_attempts.update_one({"_id": ip}, {"$set": update}, upsert=True)


async def _login_record_success(ip: str) -> None:
    await db.login_attempts.delete_one({"_id": ip})


@api.post("/auth/login")
async def login(payload: LoginIn, request: Request, response: Response):
    ip = _client_ip(request)
    await _login_throttle_check(ip)
    email = payload.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(payload.password, user["password_hash"]):
        await _login_record_failure(ip)
        # Standardised message — never leak whether the email exists
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    if user.get("banned"):
        raise HTTPException(status_code=403, detail="Account suspended. Please contact support.")
    await _login_record_success(ip)
    token = create_access_token(str(user["_id"]), email)
    set_auth_cookie(response, token)
    return {"user": public_user(user), "token": token}


# ---------------------------------------------------------------------------
# Password reset via email OTP
# ---------------------------------------------------------------------------
PWD_RESET_OTP_LIFETIME = int(os.environ.get("PWD_RESET_OTP_LIFETIME_MINUTES", "10"))
PWD_RESET_MAX_PER_HOUR = int(os.environ.get("PWD_RESET_MAX_PER_HOUR", "5"))


@api.post("/auth/forgot-password/request")
async def forgot_password_request(payload: PasswordResetRequestIn, request: Request):
    """Generate a 6-digit OTP and email it to the user. We DO NOT reveal whether
    the email exists — return ok=true regardless to prevent account enumeration."""
    email = payload.email.lower().strip()
    ip = _client_ip(request)
    now = datetime.now(timezone.utc)
    # IP-based throttle counts EVERY request (existent or not) to prevent
    # email-enumeration via rate-limit bypass.
    since = now - timedelta(hours=1)
    recent = await db.password_reset_ip_log.count_documents({"ip": ip, "created_at": {"$gte": since}})
    if recent >= PWD_RESET_MAX_PER_HOUR:
        raise HTTPException(status_code=429, detail="Too many password-reset attempts from this network. Try later.")
    await db.password_reset_ip_log.insert_one({"ip": ip, "created_at": now, "email_attempted": email})
    user = await db.users.find_one({"email": email})
    if user:
        otp = f"{secrets.randbelow(1000000):06d}"
        otp_hash = hash_password(otp)
        await db.password_resets.insert_one({
            "user_id": str(user["_id"]),
            "email": email,
            "otp_hash": otp_hash,
            "ip": ip,
            "consumed": False,
            "attempts": 0,
            "expires_at": now + timedelta(minutes=PWD_RESET_OTP_LIFETIME),
            "created_at": now,
        })
        asyncio.create_task(send_email(
            email, "Your Loomix password reset code",
            f"Your password reset code is {otp}. It expires in {PWD_RESET_OTP_LIFETIME} minutes. "
            f"If you did not request this, ignore this email.",
            _email_html(
                "Reset your password",
                f"Hi @{user.get('username')}, use the code below to reset your Loomix password.<br/><br/>"
                f"<div style='font-size:32px;font-weight:900;letter-spacing:8px;color:#facc15;padding:16px 0;'>{otp}</div>"
                f"This code expires in <b>{PWD_RESET_OTP_LIFETIME} minutes</b>. If you didn't request this, ignore this email.",
            ),
        ))
        logger.info("password reset OTP sent to %s (ip=%s)", email, ip)
    # Always return ok=true
    return {"ok": True, "message": "If that email is registered, a 6-digit code has been sent."}


@api.post("/auth/forgot-password/verify")
async def forgot_password_verify(payload: PasswordResetVerifyIn, request: Request):
    email = payload.email.lower().strip()
    now = datetime.now(timezone.utc)
    rec = await db.password_resets.find_one(
        {"email": email, "consumed": False, "expires_at": {"$gt": now}},
        sort=[("created_at", -1)],
    )
    if not rec:
        raise HTTPException(status_code=400, detail="Code is invalid or expired. Request a new one.")
    if rec.get("attempts", 0) >= 5:
        raise HTTPException(status_code=429, detail="Too many incorrect attempts. Request a new code.")
    if not verify_password(payload.otp, rec["otp_hash"]):
        await db.password_resets.update_one({"_id": rec["_id"]}, {"$inc": {"attempts": 1}})
        raise HTTPException(status_code=400, detail="Code is invalid or expired.")
    user = await db.users.find_one({"email": email})
    if not user:
        raise HTTPException(status_code=400, detail="Code is invalid or expired.")
    new_hash = hash_password(payload.new_password)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"password_hash": new_hash}})
    await db.password_resets.update_one({"_id": rec["_id"]}, {"$set": {"consumed": True, "used_at": now}})
    # Clear any login throttle for this IP after a successful reset
    await db.login_attempts.delete_one({"_id": _client_ip(request)})
    return {"ok": True, "message": "Password updated. Please log in with your new password."}


@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"ok": True}


@api.get("/auth/me")
async def me(user=Depends(get_current_user)):
    return {"user": public_user(user)}


class ProfileUpdateIn(BaseModel):
    telegram_username: Optional[str] = Field(default=None, max_length=64)


@api.put("/users/me/profile")
async def update_my_profile(payload: ProfileUpdateIn, user=Depends(get_current_user)):
    """Allow users to set their Telegram username so admin / top-referrer agents
    can be contacted directly via Telegram."""
    set_doc: Dict[str, Any] = {}
    if payload.telegram_username is not None:
        tg = payload.telegram_username.strip().lstrip("@")
        if tg and not re.fullmatch(r"[A-Za-z0-9_]{3,32}", tg):
            raise HTTPException(status_code=400, detail="Telegram username: 3-32 chars, letters/digits/underscore only")
        set_doc["telegram_username"] = tg or None
    if not set_doc:
        return {"ok": True, "updated": False}
    await db.users.update_one({"_id": user["_id"]}, {"$set": set_doc})
    fresh = await db.users.find_one({"_id": user["_id"]})
    return {"ok": True, "user": public_user(fresh), "telegram_username": fresh.get("telegram_username")}


@api.get("/users/me/profile")
async def my_profile(user=Depends(get_current_user)):
    return {
        "telegram_username": user.get("telegram_username"),
        "referral_code": user.get("referral_code"),
    }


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
    cursor = db.users.find({"role": {"$ne": "bot"}}).sort([("wins", -1), ("coins", -1)]).limit(20)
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

    choice = None
    if payload.game == "coinflip":
        c = (payload.creator_choice or "heads").lower()
        if c not in ("heads", "tails"):
            raise HTTPException(status_code=400, detail="Choice must be heads or tails")
        choice = c
    # numberguess: no creator_choice at creation; chosen later in picking phase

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

    if payload.game == "numberguess" and not invited_username:
        raise HTTPException(status_code=400, detail="Number Guess requires inviting a specific player")

    # Deduct stake (escrow)
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -payload.stake}})

    rtp = await get_rtp()
    doc = {
        "game": payload.game,
        "stake": payload.stake,
        "creator_id": str(user["_id"]),
        "creator_username": user["username"],
        "creator_choice": choice,
        "invited_username": invited_username,
        "invited_lower": invited_lower,
        "status": "open",
        "rtp": rtp,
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
                f"@{user['username']} invited you to a {payload.game} bet for ₹{payload.stake}",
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
    bets = [public_bet(d, cache, viewer_id=uid) for d in docs]
    return {"bets": bets, "total": total, "has_more": skip + len(bets) < total}


@api.get("/bets/{bet_id}")
async def get_bet(bet_id: str, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    cache = await _resolve_username_cache([doc])
    return {"bet": public_bet(doc, cache, viewer_id=str(user["_id"]))}


async def _settle_bet(doc: dict, opponent_user: dict, opponent_choice: str, secret: str):
    """Compute winner, apply RTP, distribute payout, update DB, broadcast. Returns (public_bet, winner_id, payout, is_draw)."""
    creator_id = doc["creator_id"]
    opponent_id = str(opponent_user["_id"])
    stake = doc["stake"]
    rtp = float(doc.get("rtp") or await get_rtp())

    if doc["game"] == "coinflip":
        creator_wins = secret == doc["creator_choice"]
        is_draw = False
    elif doc["game"] == "dice":
        # secret is the dice face 1-6; choice is high/low
        roll = int(secret)
        side = "high" if roll >= 4 else "low"
        creator_wins = doc["creator_choice"] == side
        is_draw = False
    else:
        d_creator = abs(int(doc["creator_choice"]) - int(secret))
        d_opp = abs(int(opponent_choice) - int(secret))
        is_draw = d_creator == d_opp
        creator_wins = (not is_draw) and (d_creator < d_opp)

    pot = stake * 2
    payout = int(round(pot * rtp))
    house_rake = pot - payout

    winner_id = None
    winner_username = None

    if is_draw:
        # refund both fully (no rake on draws)
        await db.users.update_one({"_id": ObjectId(creator_id)}, {"$inc": {"coins": stake}})
        await db.users.update_one({"_id": ObjectId(opponent_id)}, {"$inc": {"coins": stake}})
        payout = 0
        house_rake = 0
    elif creator_wins:
        winner_id = creator_id
        winner_username = doc["creator_username"]
        await db.users.update_one({"_id": ObjectId(creator_id)}, {"$inc": {"coins": payout, "wins": 1}})
        await db.users.update_one({"_id": ObjectId(opponent_id)}, {"$inc": {"losses": 1}})
    else:
        winner_id = opponent_id
        winner_username = opponent_user["username"]
        await db.users.update_one({"_id": ObjectId(opponent_id)}, {"$inc": {"coins": payout, "wins": 1}})
        await db.users.update_one({"_id": ObjectId(creator_id)}, {"$inc": {"losses": 1}})

    update = {
        "opponent_id": opponent_id,
        "opponent_username": opponent_user["username"],
        "opponent_choice": opponent_choice,
        "secret": secret,
        "winner_id": winner_id,
        "winner_username": winner_username,
        "payout": payout,
        "house_rake": house_rake,
        "is_draw": is_draw,
        "status": "completed",
        "settled_at": datetime.now(timezone.utc),
    }
    await db.bets.update_one({"_id": doc["_id"]}, {"$set": update})
    doc.update(update)
    bet_public = public_bet(doc)
    broadcast("bet_settled", bet_public)
    return bet_public, winner_id, payout, is_draw


@api.post("/bets/{bet_id}/join")
async def join_bet(bet_id: str, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    if doc["status"] != "open":
        raise HTTPException(status_code=400, detail="Bet is not open")
    if doc["game"] != "coinflip":
        raise HTTPException(status_code=400, detail="Number Guess uses accept + pick flow")
    if doc["creator_id"] == str(user["_id"]):
        raise HTTPException(status_code=400, detail="Cannot join your own bet")
    if doc.get("invited_lower") and doc["invited_lower"] != user["username"].lower():
        raise HTTPException(status_code=403, detail="This bet is private")
    if user.get("coins", 0) < doc["stake"]:
        raise HTTPException(status_code=400, detail="Not enough coins")

    # Deduct opponent stake
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -doc["stake"]}})

    opponent_choice = "tails" if doc["creator_choice"] == "heads" else "heads"
    secret = _rng.choice(["heads", "tails"])
    bet_public, winner_id, payout, is_draw = await _settle_bet(doc, user, opponent_choice, secret)

    if is_draw:
        msg = f"Your coin flip vs @{user['username']} ended in a draw. Stakes refunded."
    elif winner_id == doc["creator_id"]:
        msg = f"You won ₹{payout}! @{user['username']} joined your coin flip."
    else:
        msg = f"You lost the coin flip vs @{user['username']} (-₹{doc['stake']})."
    await create_notification(doc["creator_id"], "bet_settled", msg, {"bet_id": str(doc["_id"])})

    # Replenish bot bet if creator was bot
    try:
        creator = await db.users.find_one({"_id": ObjectId(doc["creator_id"])})
        if creator and creator.get("role") == "bot":
            await _seed_bot_bet(creator, stake=doc["stake"])
    except Exception:
        logger.exception("Bot replenish failed")

    return {"bet": bet_public}


@api.post("/bets/{bet_id}/accept")
async def accept_bet(bet_id: str, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    if doc["status"] != "open":
        raise HTTPException(status_code=400, detail="Bet is not open")
    if doc["game"] != "numberguess":
        raise HTTPException(status_code=400, detail="Use /join for coin flip")
    if doc["creator_id"] == str(user["_id"]):
        raise HTTPException(status_code=400, detail="Cannot accept your own bet")
    if doc.get("invited_lower") != user["username"].lower():
        raise HTTPException(status_code=403, detail="This bet is private")
    if user.get("coins", 0) < doc["stake"]:
        raise HTTPException(status_code=400, detail="Not enough coins")

    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -doc["stake"]}})
    update = {
        "opponent_id": str(user["_id"]),
        "opponent_username": user["username"],
        "status": "picking",
        "accepted_at": datetime.now(timezone.utc),
    }
    await db.bets.update_one({"_id": doc["_id"]}, {"$set": update})
    doc.update(update)
    bet_public = public_bet(doc)
    broadcast("bet_updated", bet_public)
    await create_notification(
        doc["creator_id"], "bet_accepted",
        f"@{user['username']} accepted your number guess — pick your number now!",
        {"bet_id": str(doc["_id"])},
    )
    return {"bet": bet_public}


@api.post("/bets/{bet_id}/pick")
async def pick_bet(bet_id: str, payload: PickIn, user=Depends(get_current_user)):
    doc = await db.bets.find_one({"_id": ObjectId(bet_id)})
    if not doc:
        raise HTTPException(status_code=404, detail="Bet not found")
    if doc["game"] != "numberguess" or doc["status"] != "picking":
        raise HTTPException(status_code=400, detail="Not in picking phase")
    uid = str(user["_id"])
    if uid not in (doc["creator_id"], doc.get("opponent_id")):
        raise HTTPException(status_code=403, detail="Not your bet")
    is_creator = uid == doc["creator_id"]
    field = "creator_choice" if is_creator else "opponent_choice"
    if doc.get(field):
        raise HTTPException(status_code=400, detail="Already picked")

    pick = str(payload.number)
    await db.bets.update_one({"_id": doc["_id"]}, {"$set": {field: pick}})
    doc[field] = pick

    if doc.get("creator_choice") and doc.get("opponent_choice"):
        secret = str(_rng.randint(1, 100))
        opponent = await db.users.find_one({"_id": ObjectId(doc["opponent_id"])})
        bet_public, winner_id, payout, is_draw = await _settle_bet(
            doc, opponent, doc["opponent_choice"], secret
        )
        other_id = doc["opponent_id"] if is_creator else doc["creator_id"]
        if is_draw:
            msg = "Number guess ended in a draw. Stakes refunded."
        elif winner_id == other_id:
            msg = f"You won ₹{payout} in the number guess!"
        else:
            msg = f"You lost ₹{doc['stake']} in the number guess."
        await create_notification(other_id, "bet_settled", msg, {"bet_id": str(doc["_id"])})
        return {"bet": bet_public}
    else:
        bet_public = public_bet(doc)
        broadcast("bet_updated", bet_public)
        other_id = doc.get("opponent_id") if is_creator else doc["creator_id"]
        if other_id:
            await create_notification(
                other_id, "pick_pending",
                f"@{user['username']} locked in their pick — your turn!",
                {"bet_id": str(doc["_id"])},
            )
        return {"bet": bet_public}


@api.post("/bets/quickplay")
async def quickplay(payload: QuickplayIn, user=Depends(get_current_user)):
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")

    bot = await get_bot_user()

    if payload.game == "coinflip":
        c = payload.choice.lower()
        if c not in ("heads", "tails"):
            raise HTTPException(status_code=400, detail="Pick heads or tails")
        creator_choice = c
        opponent_choice = "tails" if c == "heads" else "heads"
        secret = _rng.choice(["heads", "tails"])
    elif payload.game == "dice":
        c = payload.choice.lower()
        if c not in ("high", "low"):
            raise HTTPException(status_code=400, detail="Pick high (4-6) or low (1-3)")
        creator_choice = c
        opponent_choice = "low" if c == "high" else "high"
        secret = str(_rng.randint(1, 6))
    else:  # numberguess
        try:
            n = int(payload.choice)
            if n < 1 or n > 100:
                raise ValueError
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Pick a number between 1 and 100")
        creator_choice = str(n)
        bot_n = n
        while bot_n == n:
            bot_n = _rng.randint(1, 100)
        opponent_choice = str(bot_n)
        secret = str(_rng.randint(1, 100))

    # Both stakes go into escrow
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -payload.stake}})
    await db.users.update_one({"_id": bot["_id"]}, {"$inc": {"coins": -payload.stake}})

    rtp = GAME_RTP["quick"]
    doc = {
        "game": payload.game,
        "stake": payload.stake,
        "creator_id": str(user["_id"]),
        "creator_username": user["username"],
        "creator_choice": creator_choice,
        "invited_username": None,
        "invited_lower": None,
        "is_quickplay": True,
        "rtp": rtp,
        "status": "open",
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.bets.insert_one(doc)
    doc["_id"] = res.inserted_id
    bet_public, winner_id, payout, is_draw = await _settle_bet(doc, bot, opponent_choice, secret)

    # VIP wager tracking (also handles tier-upgrade notification/email)
    await _record_wager(str(user["_id"]), payload.stake)
    # 3-level commission accrual for uplines
    await _record_commission(user, payload.stake, f"quickplay:{payload.game}", 1 - rtp)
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
# NEW GAMES: Aviator, Mines, Plinko  (instant-play, rigged, wager-tracked)
# ---------------------------------------------------------------------------
class AviatorPlayIn(BaseModel):
    stake: int = Field(gt=0, le=100000)
    auto_cashout: float = Field(gt=1.00, le=100.0)


class MinesStartIn(BaseModel):
    stake: int = Field(gt=0, le=100000)
    mines: int = Field(ge=1, le=24)


class MinesRevealIn(BaseModel):
    session_id: str
    index: int = Field(ge=0, le=24)


class PlinkoPlayIn(BaseModel):
    stake: int = Field(gt=0, le=100000)
    rows: Literal[8, 12, 16] = 12
    risk: Literal["low", "medium", "high"] = "medium"


# --- Aviator ---------------------------------------------------------------
def _pick_aviator_crash() -> float:
    """Fair crash point: P(crash >= m) = (1 - edge) / m, same for every player."""
    u = _rng.random()
    crash = GAME_RTP["aviator"] / (1.0 - u)
    return max(1.0, min(1000.0, int(crash * 100) / 100))


@api.post("/games/aviator/play")
async def aviator_play(payload: AviatorPlayIn, user=Depends(get_current_user)):
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")
    crash = _pick_aviator_crash()
    won = crash >= payload.auto_cashout
    payout = int(round(payload.stake * payload.auto_cashout)) if won else 0
    net = payout - payload.stake
    # Coin update
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": net}})
    # Log
    doc = {
        "user_id": str(user["_id"]),
        "username": user["username"],
        "game": "aviator",
        "stake": payload.stake,
        "auto_cashout": payload.auto_cashout,
        "crash": crash,
        "won": won,
        "payout": payout,
        "created_at": datetime.now(timezone.utc),
    }
    await db.game_plays.insert_one(doc)
    await _record_wager(str(user["_id"]), payload.stake)
    await _record_commission(user, payload.stake, "aviator", 1 - GAME_RTP["aviator"])
    return {"crash": crash, "won": won, "payout": payout, "auto_cashout": payload.auto_cashout, "stake": payload.stake}


# --- Mines -----------------------------------------------------------------
BOARD = 25  # 5x5


def _mines_multiplier(safe_picks: int, mines: int) -> float:
    """Fair-ish incremental multiplier: product of (25/(25-mines)) style, with 3% house edge."""
    if safe_picks == 0:
        return 1.0
    total = BOARD
    m = 1.0
    for k in range(safe_picks):
        m *= (total - k) / (total - k - mines)
    return round(m * GAME_RTP["mines"], 4)


def _fair_mine_positions(mines: int) -> list[int]:
    return sorted(_rng.sample(range(BOARD), mines))


@api.post("/games/mines/start")
async def mines_start(payload: MinesStartIn, user=Depends(get_current_user)):
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")
    # Debit stake up-front
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -payload.stake}})
    mines_positions = _fair_mine_positions(payload.mines)
    doc = {
        "user_id": str(user["_id"]),
        "username": user["username"],
        "game": "mines",
        "stake": payload.stake,
        "mines_count": payload.mines,
        "mines_positions": mines_positions,
        "revealed": [],
        "status": "active",
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.mines_sessions.insert_one(doc)
    return {
        "session_id": str(res.inserted_id),
        "mines": payload.mines,
        "board_size": BOARD,
        "multiplier": 1.0,
    }


@api.post("/games/mines/reveal")
async def mines_reveal(payload: MinesRevealIn, user=Depends(get_current_user)):
    try:
        oid = ObjectId(payload.session_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Session not found")
    s = await db.mines_sessions.find_one({"_id": oid})
    if not s or s["user_id"] != str(user["_id"]):
        raise HTTPException(status_code=404, detail="Session not found")
    if s["status"] != "active":
        raise HTTPException(status_code=400, detail=f"Session {s['status']}")
    if payload.index in s["revealed"]:
        raise HTTPException(status_code=400, detail="Tile already revealed")

    is_mine = payload.index in s["mines_positions"]

    if is_mine:
        await db.mines_sessions.update_one({"_id": oid}, {"$set": {
            "status": "busted",
            "revealed": s["revealed"] + [payload.index],
            "settled_at": datetime.now(timezone.utc),
            "payout": 0,
        }})
        await _record_wager(str(user["_id"]), s["stake"])
        await _record_commission(user, s["stake"], "mines", 1 - GAME_RTP["mines"])
        return {
            "safe": False,
            "index": payload.index,
            "multiplier": 0.0,
            "status": "busted",
            "mines_positions": s["mines_positions"],
            "stake_lost": s["stake"],
        }
    new_revealed = s["revealed"] + [payload.index]
    m = _mines_multiplier(len(new_revealed), s["mines_count"])
    await db.mines_sessions.update_one({"_id": oid}, {"$set": {"revealed": new_revealed}})
    return {
        "safe": True,
        "index": payload.index,
        "safe_picks": len(new_revealed),
        "multiplier": m,
        "status": "active",
    }


@api.post("/games/mines/cashout/{session_id}")
async def mines_cashout(session_id: str, user=Depends(get_current_user)):
    try:
        oid = ObjectId(session_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Session not found")
    s = await db.mines_sessions.find_one({"_id": oid})
    if not s or s["user_id"] != str(user["_id"]):
        raise HTTPException(status_code=404, detail="Session not found")
    if s["status"] != "active":
        raise HTTPException(status_code=400, detail=f"Session {s['status']}")
    picks = len(s["revealed"])
    if picks == 0:
        raise HTTPException(status_code=400, detail="Reveal at least one tile before cashing out")
    m = _mines_multiplier(picks, s["mines_count"])
    payout = int(round(s["stake"] * m))
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": payout}})
    await db.mines_sessions.update_one({"_id": oid}, {"$set": {
        "status": "cashed_out",
        "multiplier": m,
        "payout": payout,
        "settled_at": datetime.now(timezone.utc),
    }})
    await _record_wager(str(user["_id"]), s["stake"])
    await _record_commission(user, s["stake"], "mines", 1 - GAME_RTP["mines"])
    return {
        "status": "cashed_out",
        "multiplier": m,
        "payout": payout,
        "stake": s["stake"],
        "mines_positions": s["mines_positions"],
    }


# --- Plinko ----------------------------------------------------------------
# Multiplier tables per (rows, risk). Symmetric around center.
PLINKO_MULTIPLIERS: dict[tuple[int, str], list[float]] = {
    (8, "low"):     [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
    (8, "medium"):  [13,  3,   1.3, 0.7, 0.4, 0.7, 1.3, 3,   13],
    (8, "high"):    [29,  4,   1.5, 0.3, 0.2, 0.3, 1.5, 4,   29],
    (12, "low"):    [10,  3,   1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3,   10],
    (12, "medium"): [33,  11,  4,   2,   1.1, 0.6, 0.3, 0.6, 1.1, 2,   4,   11,  33],
    (12, "high"):   [170, 24,  8.1, 2,   0.7, 0.2, 0.2, 0.2, 0.7, 2,   8.1, 24,  170],
    (16, "low"):    [16,  9,   2,   1.4, 1.4, 1.2, 1.1, 1.0, 0.5, 1.0, 1.1, 1.2, 1.4, 1.4, 2,   9,   16],
    (16, "medium"): [110, 41,  10,  5,   3,   1.5, 1.0, 0.5, 0.3, 0.5, 1.0, 1.5, 3,   5,   10,  41,  110],
    (16, "high"):   [1000,130, 26,  9,   4,   2,   0.2, 0.2, 0.2, 0.2, 0.2, 2,   4,   9,   26,  130, 1000],
}


def _plinko_table(rows: int, risk: str) -> list[float]:
    """Base table scaled so its expected return equals the admin Plinko RTP."""
    k = GAME_RTP["plinko"] / _plinko_base_rtp(rows, risk)
    return [_nice_mult(m * k) for m in PLINKO_MULTIPLIERS[(rows, risk)]]


def _nice_mult(m: float) -> float:
    return float(round(m)) if m >= 10 else round(m, 1) if m >= 1 else round(m, 2)


def _plinko_pick_multiplier(rows: int, risk: str) -> tuple[int, float]:
    """Fair Plinko: `rows` independent 50/50 bounces from a CSPRNG."""
    table = _plinko_table(rows, risk)
    idx = sum(_rng.randint(0, 1) for _ in range(rows))
    return idx, float(table[idx])


def _plinko_path(rows: int, target_slot: int) -> list[int]:
    """Return a right/left sequence (0=left, 1=right) that lands the ball at target_slot.
    Each row adds +0 or +1 to the slot index. Final slot = sum of moves.
    """
    moves = [0] * rows
    right_needed = target_slot
    if right_needed < 0:
        right_needed = 0
    if right_needed > rows:
        right_needed = rows
    indices = list(range(rows))
    random.shuffle(indices)
    for i in indices[:right_needed]:
        moves[i] = 1
    return moves


@api.post("/games/plinko/play")
async def plinko_play(payload: PlinkoPlayIn, user=Depends(get_current_user)):
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")
    slot, mult = _plinko_pick_multiplier(payload.rows, payload.risk)
    path = _plinko_path(payload.rows, slot)
    payout = int(round(payload.stake * mult))
    net = payout - payload.stake
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": net}})
    await db.game_plays.insert_one({
        "user_id": str(user["_id"]),
        "username": user["username"],
        "game": "plinko",
        "stake": payload.stake,
        "rows": payload.rows,
        "risk": payload.risk,
        "slot": slot,
        "multiplier": mult,
        "payout": payout,
        "path": path,
        "created_at": datetime.now(timezone.utc),
    })
    await _record_wager(str(user["_id"]), payload.stake)
    await _record_commission(user, payload.stake, "plinko", 1 - _plinko_rtp(payload.rows, payload.risk))
    return {
        "path": path,
        "slot": slot,
        "multiplier": mult,
        "payout": payout,
        "stake": payload.stake,
        "table": _plinko_table(payload.rows, payload.risk),
        "won": mult >= 1.0,
    }


@api.get("/games/plinko/table")
async def plinko_table(rows: int = 12, risk: str = "medium"):
    if (rows, risk) not in PLINKO_MULTIPLIERS:
        raise HTTPException(status_code=400, detail="Invalid rows or risk")
    return {"rows": rows, "risk": risk, "table": _plinko_table(rows, risk)}


@api.get("/games/payouts")
async def games_payouts():
    return {"quick": round(2 * GAME_RTP["quick"], 2), "color": lottery_payouts("color"),
            "number": lottery_payouts("number"), "rtp": GAME_RTP}


class GameRtpIn(BaseModel):
    values: Dict[str, float]


@api.get("/admin/game-rtp")
async def admin_get_game_rtp(admin=Depends(get_admin_user)):
    return {"values": GAME_RTP, "defaults": GAME_RTP_DEFAULTS, "labels": GAME_RTP_LABELS,
            "min": GAME_RTP_MIN, "max": GAME_RTP_MAX}


@api.put("/admin/game-rtp")
async def admin_set_game_rtp(payload: GameRtpIn, admin=Depends(get_admin_user)):
    clean = {}
    for k, v in payload.values.items():
        if k not in GAME_RTP_DEFAULTS:
            raise HTTPException(status_code=400, detail=f"Unknown game: {k}")
        if not (GAME_RTP_MIN <= float(v) <= GAME_RTP_MAX):
            raise HTTPException(status_code=400, detail=f"{GAME_RTP_LABELS[k]} RTP must be between 70% and 99%")
        clean[k] = round(float(v), 4)
    before = dict(GAME_RTP)
    await db.settings.update_one({"_id": "game_rtp"}, {"$set": {**{f"values.{k}": v for k, v in clean.items()},
                                                                "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    GAME_RTP.update(clean)
    await _audit_log(admin, "game_rtp_update", {"before": {k: before[k] for k in clean}, "after": clean})
    return {"values": GAME_RTP}


@api.get("/fairness")
async def fairness():
    """Public, published odds & return-to-player for every game."""
    cp, npay = lottery_payouts("color"), lottery_payouts("number")

    pct = lambda x: round(x * 100, 2)  # noqa: E731
    return {
        "rng": "Python secrets.SystemRandom (OS cryptographic RNG). Same odds for every player; results never depend on who bets or how much.",
        "games": [
            {"game": "Coin Flip / Dice (High-Low) vs House", "win_chance_pct": 50, "payout": f"{2 * GAME_RTP['quick']:.2f}x", "rtp_pct": pct(GAME_RTP["quick"])},
            {"game": "Number Guess vs House (closest wins, ties refunded)", "win_chance_pct": None, "payout": f"{2 * GAME_RTP['quick']:.2f}x", "rtp_pct": pct(GAME_RTP["quick"])},
            {"game": "Color · Red / Green (digits 2,4,6,8 / 1,3,7,9)", "win_chance_pct": 40, "payout": f"{cp['red']}x", "rtp_pct": pct(0.4 * cp["red"])},
            {"game": "Color · Violet (digits 0,5)", "win_chance_pct": 20, "payout": f"{cp['violet']}x", "rtp_pct": pct(0.2 * cp["violet"])},
            {"game": "Color · Big / Small", "win_chance_pct": 50, "payout": f"{cp['big']}x", "rtp_pct": pct(0.5 * cp["big"])},
            {"game": "Color · Single digit", "win_chance_pct": 10, "payout": f"{cp['digit']}x", "rtp_pct": pct(0.1 * cp["digit"])},
            {"game": "Number Lottery · Single digit", "win_chance_pct": 10, "payout": f"{npay['digit']}x", "rtp_pct": pct(0.1 * npay["digit"])},
            {"game": "Aviator (any cash-out target)", "win_chance_pct": None, "payout": "target x", "rtp_pct": pct(GAME_RTP["aviator"])},
            {"game": "Mines (any number of mines)", "win_chance_pct": None, "payout": f"fair odds x {GAME_RTP['mines']:.2f}", "rtp_pct": pct(GAME_RTP["mines"])},
            *[{"game": f"BeadFall / Plinko · {r} rows · {k}", "win_chance_pct": None, "payout": "table", "rtp_pct": pct(_plinko_rtp(r, k))}
              for (r, k) in PLINKO_MULTIPLIERS],
        ],
        "spin_wheel": {"jackpot_500_pct": SPIN_ODDS["jackpot"] * 100, "near_490_498_pct": SPIN_ODDS["near"] * 100,
                       "small_1_15_pct": 100 - (SPIN_ODDS["jackpot"] + SPIN_ODDS["near"]) * 100,
                       "note": f"₹500 segment only active after {JACKPOT_QUALIFIED_THRESHOLD} qualified referrals; otherwise that 1% lands on a small prize."},
    }


@api.get("/games/history")
async def games_history(game: str = "", limit: int = 30, user=Depends(get_current_user)):
    """Per-user history for the new instant games (aviator/plinko/mines).
    - aviator/plinko rows live in game_plays.
    - mines rows live in mines_sessions.
    """
    limit = max(1, min(100, int(limit)))
    rows = []
    if game == "mines":
        async for s in db.mines_sessions.find({"user_id": str(user["_id"])}).sort([("_id", -1)]).limit(limit):
            stake = int(s.get("stake", 0))
            payout = int(s.get("payout", 0))
            rows.append({
                "id": str(s["_id"]),
                "game": "mines",
                "stake": stake,
                "payout": payout,
                "net": payout - stake,
                "multiplier": float(s.get("multiplier", 0.0)) if s.get("status") == "cashed_out" else 0.0,
                "status": s.get("status"),
                "mines_count": s.get("mines_count"),
                "created_at": (s["created_at"].isoformat() if isinstance(s.get("created_at"), datetime) else None),
            })
        return {"rows": rows, "count": len(rows), "game": "mines"}
    query: Dict[str, Any] = {"user_id": str(user["_id"])}
    if game:
        query["game"] = game
    async for p in db.game_plays.find(query).sort([("_id", -1)]).limit(limit):
        stake = int(p.get("stake", 0))
        payout = int(p.get("payout", 0))
        rows.append({
            "id": str(p["_id"]),
            "game": p.get("game"),
            "stake": stake,
            "payout": payout,
            "net": payout - stake,
            "multiplier": float(p.get("multiplier") if p.get("game") == "plinko" else (p.get("auto_cashout") if p.get("won") else p.get("crash", 0))),
            "status": "won" if payout >= stake and p.get("won", payout > 0) else "lost",
            "created_at": (p["created_at"].isoformat() if isinstance(p.get("created_at"), datetime) else None),
        })
    return {"rows": rows, "count": len(rows), "game": game or "all"}




# ---------------------------------------------------------------------------
# Bot bet seeding (keeps lobby populated)
# ---------------------------------------------------------------------------
BOT_BET_STAKES = [10, 50, 100, 500]


async def _seed_bot_bet(bot: dict, stake: int) -> None:
    """Create a single coin-flip bet from the house bot."""
    if bot.get("coins", 0) < stake:
        return
    choice = random.choice(["heads", "tails"])
    await db.users.update_one({"_id": bot["_id"]}, {"$inc": {"coins": -stake}})
    rtp = await get_rtp()
    doc = {
        "game": "coinflip",
        "stake": stake,
        "creator_id": str(bot["_id"]),
        "creator_username": bot["username"],
        "creator_choice": choice,
        "invited_username": None,
        "invited_lower": None,
        "is_bot_seed": True,
        "rtp": rtp,
        "status": "open",
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.bets.insert_one(doc)
    doc["_id"] = res.inserted_id
    broadcast("bet_created", public_bet(doc))


async def ensure_demo_bets() -> None:
    bot = await get_bot_user()
    open_bot_bets = await db.bets.count_documents({"creator_id": str(bot["_id"]), "status": "open"})
    for stake in BOT_BET_STAKES[open_bot_bets:]:
        await _seed_bot_bet(bot, stake)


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
    stripe_key = await get_stripe_key()
    if not stripe_key:
        raise HTTPException(status_code=503, detail="Payments not configured. Please contact support.")
    stripe_checkout = StripeCheckout(api_key=stripe_key, webhook_url=webhook_url)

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
        currency=CURRENCY,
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
        "currency": CURRENCY,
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
    stripe_key = await get_stripe_key()
    if not stripe_key:
        raise HTTPException(status_code=503, detail="Payments not configured")
    stripe_checkout = StripeCheckout(api_key=stripe_key, webhook_url=webhook_url)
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
    stripe_key = await get_stripe_key()
    if not stripe_key:
        return JSONResponse(status_code=503, content={"error": "Payments not configured"})
    stripe_checkout = StripeCheckout(api_key=stripe_key, webhook_url=webhook_url)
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
                    ev = await asyncio.wait_for(queue.get(), timeout=5)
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
    real_online = list(presence.items())
    return {
        "online": [{"user_id": uid, "username": v["username"]} for uid, v in real_online],
        "real_count": len(real_online),
        "total_count": len(real_online),
    }


# ---------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------
@api.get("/admin/settings")
async def admin_get_settings(user=Depends(get_admin_user)):
    stripe_key = await get_stripe_key()
    return {
        "rtp": await get_rtp(),
        "default_rtp": DEFAULT_RTP,
        "currency": CURRENCY,
        "stripe_configured": bool(stripe_key),
        "stripe_key_masked": (stripe_key[:7] + "…" + stripe_key[-4:]) if stripe_key else "",
    }


@api.put("/admin/settings")
async def admin_set_settings(payload: SettingsIn, user=Depends(get_admin_user)):
    rtp = await set_rtp(payload.rtp)
    return {"rtp": rtp}



@api.put("/admin/stripe-key")
async def admin_set_stripe_key(payload: StripeKeyIn, user=Depends(get_admin_user)):
    await set_stripe_key(payload.stripe_api_key.strip())
    return {"ok": True, "stripe_configured": True}


@api.get("/promotions/first-deposit-bonus")
async def public_first_deposit_bonus(user=Depends(get_current_user)):
    """Show banner + estimate to users on the wallet page."""
    cfg = await get_first_deposit_bonus()
    already = bool(user.get("first_deposit_bonus_received"))
    expired = bool(user.get("first_deposit_bonus_expired"))
    exp_at = user.get("first_deposit_bonus_expires_at")
    if exp_at and not isinstance(exp_at, datetime):
        try:
            exp_at = datetime.fromisoformat(str(exp_at))
        except Exception:
            exp_at = None
    if exp_at and exp_at.tzinfo is None:
        exp_at = exp_at.replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    seconds_left = max(0, int((exp_at - now).total_seconds())) if exp_at else None
    days_left = max(0, (seconds_left // 86400)) if seconds_left is not None else None
    if exp_at and now >= exp_at:
        expired = True
    return {
        **cfg,
        "already_received": already,
        "expired": expired,
        "seconds_left": seconds_left,
        "days_left": days_left,
    }


@api.get("/admin/first-deposit-bonus")
async def admin_get_first_deposit_bonus(admin=Depends(get_admin_user)):
    return await get_first_deposit_bonus()


@api.put("/admin/first-deposit-bonus")
async def admin_set_first_deposit_bonus(payload: FirstDepositBonusIn, admin=Depends(get_admin_user)):
    return await set_first_deposit_bonus(payload.model_dump())


@api.get("/admin/stats")
async def admin_stats(user=Depends(get_admin_user)):
    real = {"role": {"$ne": "bot"}, "is_demo": {"$ne": True}}
    total_users = await db.users.count_documents(real)
    demo_users = await db.users.count_documents({"is_demo": True})
    demo_ids = [str(d["_id"]) async for d in db.users.find({"is_demo": True}, {"_id": 1})]
    nd = {"creator_id": {"$nin": demo_ids}} if demo_ids else {}
    total_bets = await db.bets.count_documents(nd)
    open_bets = await db.bets.count_documents({**nd, "status": "open"})
    picking_bets = await db.bets.count_documents({**nd, "status": "picking"})
    completed_bets = await db.bets.count_documents({**nd, "status": "completed"})
    quickplay_bets = await db.bets.count_documents({**nd, "is_quickplay": True})

    rake_agg = await db.bets.aggregate([
        {"$match": {"status": "completed", "creator_id": {"$nin": demo_ids}}},
        {"$group": {"_id": None, "rake": {"$sum": "$house_rake"}, "wagered": {"$sum": "$stake"}}},
    ]).to_list(length=1)
    total_rake = int(rake_agg[0]["rake"]) if rake_agg else 0
    total_wagered = int(rake_agg[0]["wagered"]) * 2 if rake_agg else 0

    coins_agg = await db.users.aggregate([
        {"$match": real},
        {"$group": {"_id": None, "total": {"$sum": "$coins"}}},
    ]).to_list(length=1)
    total_coins = int(coins_agg[0]["total"]) if coins_agg else 0

    recent_cursor = db.bets.find(nd).sort("created_at", -1).limit(10)
    recent = []
    async for b in recent_cursor:
        recent.append({
            "id": str(b["_id"]),
            "game": b["game"],
            "stake": b["stake"],
            "status": b["status"],
            "creator": b.get("creator_username"),
            "opponent": b.get("opponent_username"),
            "winner": b.get("winner_username"),
            "payout": b.get("payout"),
            "house_rake": b.get("house_rake"),
            "created_at": b["created_at"].isoformat() if isinstance(b.get("created_at"), datetime) else None,
        })

    return {
        "stats": {
            "users": total_users,
            "demo_users": demo_users,
            "bets_total": total_bets,
            "bets_open": open_bets,
            "bets_picking": picking_bets,
            "bets_completed": completed_bets,
            "bets_quickplay": quickplay_bets,
            "house_rake_total": total_rake,
            "wagered_total": total_wagered,
            "coins_in_circulation": total_coins,
            "rtp": await get_rtp(),
        },
        "recent_bets": recent,
    }


@api.post("/admin/seed-demos")
async def admin_seed_demos(user=Depends(get_admin_user)):
    await ensure_demo_bets()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Lottery / Period engine (color-prediction style)
# Two games run independently:
#   - "color" : 30s rounds, 5s lock, picks = red|green|violet|big|small|0..9
#   - "number": 15s rounds, 5s lock, picks = 0..9 (digit only)
# ---------------------------------------------------------------------------
LOTTERY_GAMES = {
    "color":  {"duration": 30, "lock": 5},
    "number": {"duration": 15, "lock": 5},
}

# IST (UTC+5:30) — period IDs reset at 00:00 IST every day
IST = timezone(timedelta(hours=5, minutes=30))

# Color groupings (classic Wingo-style)
COLOR_RED    = {2, 4, 6, 8}
COLOR_GREEN  = {1, 3, 7, 9}
COLOR_VIOLET = {0, 5}

# Payout multipliers (payout = stake * multiplier, total returned to user)
COLOR_PAYOUT = {
    "red": 2.0,
    "green": 2.0,
    "violet": 4.5,
    "big": 1.96,
    "small": 1.96,
    # digit 0-9 → 9x
}
DIGIT_PAYOUT = 9.0  # for any digit pick in either game


def _color_payout(pick: str, secret: int, table: dict | None = None) -> float:
    """Return multiplier for a color-lottery pick (table locked at bet time). 0 if lose."""
    pay = table or lottery_payouts("color")
    if pick.isdigit():
        return pay["digit"] if int(pick) == secret else 0.0
    if pick == "red":
        return pay["red"] if secret in COLOR_RED else 0.0
    if pick == "green":
        return pay["green"] if secret in COLOR_GREEN else 0.0
    if pick == "violet":
        return pay["violet"] if secret in COLOR_VIOLET else 0.0
    if pick == "big":
        return pay["big"] if secret >= 5 else 0.0
    if pick == "small":
        return pay["small"] if secret < 5 else 0.0
    return 0.0


def _digit_payout(pick: str, secret: int, table: dict | None = None) -> float:
    if pick.isdigit() and int(pick) == secret:
        return (table or lottery_payouts("number"))["digit"]
    return 0.0


def _validate_pick(game: str, pick: str) -> str:
    pick = (pick or "").strip().lower()
    if game == "color":
        if pick in ("red", "green", "violet", "big", "small"):
            return pick
        if pick.isdigit() and 0 <= int(pick) <= 9:
            return pick
        raise HTTPException(status_code=400, detail="Invalid pick for color game")
    if game == "number":
        if pick.isdigit() and 0 <= int(pick) <= 9:
            return pick
        raise HTTPException(status_code=400, detail="Pick must be a digit 0-9")
    raise HTTPException(status_code=400, detail="Unknown game")


def _make_period_id(start_at: datetime, game: str) -> str:
    """
    Period ID = <prefix><YYYYMMDD><4-digit sequence>.
    Sequence resets to 0001 at 00:00:00 IST every day.
    Color (30s) goes 0001..2880 across a day; Number (15s) goes 0001..5760.
    """
    prefix = "C" if game == "color" else "N"
    cfg = LOTTERY_GAMES[game]
    start_ist = start_at.astimezone(IST)
    midnight_ist = start_ist.replace(hour=0, minute=0, second=0, microsecond=0)
    seconds_into_day = int((start_ist - midnight_ist).total_seconds())
    seq = (seconds_into_day // cfg["duration"]) + 1
    return f"{prefix}{start_ist.strftime('%Y%m%d')}{seq:04d}"


async def _ensure_current_period(game: str, now: datetime | None = None) -> dict:
    if game not in LOTTERY_GAMES:
        raise HTTPException(status_code=400, detail="Unknown lottery game")
    cfg = LOTTERY_GAMES[game]
    now = now or datetime.now(timezone.utc)
    epoch_sec = int(now.timestamp())
    bucket_start = epoch_sec - (epoch_sec % cfg["duration"])
    start_at = datetime.fromtimestamp(bucket_start, tz=timezone.utc)
    end_at = datetime.fromtimestamp(bucket_start + cfg["duration"], tz=timezone.utc)
    lock_at = datetime.fromtimestamp(bucket_start + cfg["duration"] - cfg["lock"], tz=timezone.utc)
    period_id = _make_period_id(start_at, game)

    doc = await db.periods.find_one({"period_id": period_id})
    if doc:
        return doc
    doc = {
        "period_id": period_id,
        "game": game,
        "started_at": start_at,
        "lock_at": lock_at,
        "ends_at": end_at,
        "status": "open",
        "secret": None,
        "total_bets": 0,
        "total_stake": 0,
        "settled_at": None,
    }
    try:
        await db.periods.insert_one(doc)
    except Exception:
        doc = await db.periods.find_one({"period_id": period_id})
    return doc


def _tzify(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _serialize_period(p: dict) -> dict:
    now = datetime.now(timezone.utc)
    ends_at = _tzify(p["ends_at"])
    lock_at = _tzify(p["lock_at"])
    started_at = _tzify(p["started_at"])
    return {
        "period_id": p["period_id"],
        "game": p.get("game", "color"),
        "started_at": started_at.isoformat(),
        "lock_at": lock_at.isoformat(),
        "ends_at": ends_at.isoformat(),
        "status": p["status"],
        "secret": p.get("secret") if p["status"] == "settled" else None,
        "total_bets": p.get("total_bets", 0),
        "total_stake": p.get("total_stake", 0),
        "seconds_left": max(0, int((ends_at - now).total_seconds())),
        "seconds_to_lock": max(0, int((lock_at - now).total_seconds())),
        "locked": now >= lock_at,
    }


async def _pick_settle_secret(period: dict) -> int:
    """Uniform, unbiased 0-9 result from a CSPRNG — independent of bets placed."""
    return _rng.randint(0, 9)


async def _settle_period(period: dict) -> dict:
    """Settle every bet for this period (claimed atomically so it can never run twice)."""
    game = period.get("game", "color")
    secret = await _pick_settle_secret(period)
    claimed = await db.periods.find_one_and_update(
        {"period_id": period["period_id"], "status": {"$ne": "settled"}},
        {"$set": {"status": "settled", "secret": secret, "settled_at": datetime.now(timezone.utc)}})
    if not claimed:
        return await db.periods.find_one({"period_id": period["period_id"]})
    return await _settle_period_bets(period, game, secret)


async def _settle_period_bets(period: dict, game: str, secret: int) -> dict:
    """Pay every still-unsettled bet of a settled period (each bet claimed once)."""

    bets_cursor = db.lottery_bets.find({"period_id": period["period_id"], "settled": False})
    settled_bets = []
    async for b in bets_cursor:
        pick = str(b["pick"])
        mult = (_color_payout(pick, secret, b.get("pay_table")) if game == "color"
                else _digit_payout(pick, secret, b.get("pay_table")))
        won = mult > 0
        base_payout = int(b["stake"] * mult) if won else 0
        payout = base_payout
        vip_bonus = 0
        # VIP daily-tier win bonus — adds %% on top of the base payout (real users only)
        if won and not b.get("is_bot"):
            winner = await db.users.find_one({"_id": ObjectId(b["user_id"])})
            if winner:
                daily = _daily_wagered_of(winner)
                tier = _compute_vip_tier(daily)
                pct = int(tier["perks"].get("win_bonus_pct", 0))
                if pct > 0:
                    vip_bonus = int(base_payout * pct / 100)
                    payout = base_payout + vip_bonus
        res = await db.lottery_bets.update_one(
            {"_id": b["_id"], "settled": False},
            {"$set": {"settled": True, "won": won, "payout": payout, "base_payout": base_payout,
                      "vip_bonus": vip_bonus, "secret": secret}},
        )
        if res.modified_count == 0:
            continue
        if won:
            await db.users.update_one({"_id": ObjectId(b["user_id"])}, {"$inc": {"coins": payout, "wins": 1}})
            if not b.get("is_bot"):
                vip_suffix = f" (incl. +₹{vip_bonus} VIP bonus)" if vip_bonus > 0 else ""
                await create_notification(
                    b["user_id"], "lottery_win",
                    f"You won ₹{payout}{vip_suffix} on period {period['period_id']} (result {secret})!",
                    {"period_id": period["period_id"], "vip_bonus": vip_bonus},
                )
        else:
            await db.users.update_one({"_id": ObjectId(b["user_id"])}, {"$inc": {"losses": 1}})
        settled_bets.append({"user_id": b["user_id"], "won": won, "payout": payout, "pick": pick, "stake": b["stake"]})

    broadcast("period_settled", {
        "period_id": period["period_id"],
        "game": game,
        "secret": secret,
        "bets": settled_bets,
    })
    return await db.periods.find_one({"period_id": period["period_id"]})


async def _period_engine_for(game: str):
    """Background loop for one lottery game."""
    logger.info("Period engine started for %s", game)
    while True:
        try:
            now = datetime.now(timezone.utc)
            period = await _ensure_current_period(game, now)
            lock_at = _tzify(period["lock_at"])
            if period["status"] == "open" and now < lock_at:
                seeded = await db.periods.find_one({"period_id": period["period_id"], "bot_seeded": True})
                if not seeded:
                    await db.periods.update_one({"period_id": period["period_id"]}, {"$set": {"bot_seeded": True}})
                    broadcast("period_open", _serialize_period(period))
            if period["status"] == "open" and now >= lock_at:
                await db.periods.update_one({"period_id": period["period_id"]}, {"$set": {"status": "locked"}})
                broadcast("period_locked", {"period_id": period["period_id"], "game": game})

            # Settle ANY past periods of this game that have ended but aren't settled yet
            cursor = db.periods.find({
                "game": game,
                "status": {"$in": ["open", "locked"]},
                "ends_at": {"$lte": now},
            })
            async for past in cursor:
                await _settle_period(past)
            # Recovery: settled periods whose bets were interrupted mid-settlement
            if int(now.timestamp()) % 30 == 0:
                async for orphan in db.lottery_bets.aggregate([
                        {"$match": {"game": game, "settled": False, "created_at": {"$gte": now - timedelta(days=2)}}},
                        {"$group": {"_id": "$period_id"}}]):
                    pdoc = await db.periods.find_one({"period_id": orphan["_id"], "status": "settled"})
                    if pdoc and pdoc.get("secret") is not None:
                        await _settle_period_bets(pdoc, game, pdoc["secret"])

            await asyncio.sleep(0.5)
        except Exception:
            logger.exception("Period engine error (%s)", game)
            await asyncio.sleep(2)


def _public_lottery_bet(b: dict) -> dict:
    return {
        "username": b.get("username", "player"),
        "pick": str(b["pick"]),
        "stake": int(b["stake"]),
        "created_at": b["created_at"].isoformat() if isinstance(b.get("created_at"), datetime) else b.get("created_at"),
        "is_bot": bool(b.get("is_bot")),
    }


@api.get("/lottery/current")
async def lottery_current(game: str = "color", user=Depends(get_current_user)):
    if game not in LOTTERY_GAMES:
        raise HTTPException(status_code=400, detail="Unknown lottery game")
    p = await _ensure_current_period(game)
    # Aggregate picks count (for color game digit panel)
    picks_agg = await db.lottery_bets.aggregate([
        {"$match": {"period_id": p["period_id"]}},
        {"$group": {"_id": "$pick", "count": {"$sum": 1}, "stake": {"$sum": "$stake"}}},
    ]).to_list(length=50)
    picks = {}
    for a in picks_agg:
        picks[str(a["_id"])] = {"count": a["count"], "stake": int(a["stake"])}

    # Live picks (recent, for ticker)
    live_cursor = db.lottery_bets.find({"period_id": p["period_id"]}).sort("created_at", -1).limit(20)
    live_bets = [_public_lottery_bet(b) async for b in live_cursor]

    # My bets in this period
    mine_cursor = db.lottery_bets.find({"period_id": p["period_id"], "user_id": str(user["_id"])}).sort("created_at", -1)
    my_bets = []
    async for b in mine_cursor:
        my_bets.append({"pick": str(b["pick"]), "stake": b["stake"], "created_at": b["created_at"].isoformat()})

    return {"period": _serialize_period(p), "picks": picks, "live_bets": live_bets, "my_bets": my_bets}


@api.post("/lottery/bet")
async def lottery_bet(payload: LotteryBetIn, user=Depends(get_current_user)):
    if payload.game not in LOTTERY_GAMES:
        raise HTTPException(status_code=400, detail="Unknown lottery game")
    pick = _validate_pick(payload.game, payload.pick)

    p = await _ensure_current_period(payload.game)
    now = datetime.now(timezone.utc)
    lock_at = _tzify(p["lock_at"])
    if now >= lock_at or p["status"] != "open":
        raise HTTPException(status_code=400, detail="Bets are locked — wait for the next round")
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")

    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -payload.stake}})
    bet_doc = {
        "period_id": p["period_id"],
        "game": payload.game,
        "user_id": str(user["_id"]),
        "username": user["username"],
        "pick": pick,
        "stake": payload.stake,
        "pay_table": lottery_payouts(payload.game),
        "settled": False,
        "is_bot": False,
        "created_at": now,
    }
    res = await db.lottery_bets.insert_one(bet_doc)
    await db.periods.update_one({"period_id": p["period_id"]},
                                {"$inc": {"total_bets": 1, "total_stake": payload.stake}})
    # 3-level commission accrual
    await _record_commission(user, payload.stake, f"lottery:{payload.game}", _lottery_edge(payload.game, pick))
    # VIP wager tracking + hedge-bet detection
    await _record_wager(str(user["_id"]), payload.stake,
                        game=payload.game, pick=pick, period_id=p["period_id"])
    broadcast("lottery_bet_placed", {
        "period_id": p["period_id"],
        "game": payload.game,
        "pick": pick,
        "stake": payload.stake,
        "username": user["username"],
    })
    return {"ok": True, "bet_id": str(res.inserted_id), "period": _serialize_period(p)}


@api.get("/lottery/history")
async def lottery_history(game: str = "color", limit: int = 20, user=Depends(get_current_user)):
    if game not in LOTTERY_GAMES:
        raise HTTPException(status_code=400, detail="Unknown lottery game")
    limit = max(1, min(50, limit))
    cursor = db.periods.find({"status": "settled", "game": game, "secret": {"$ne": None}}).sort("ends_at", -1).limit(limit)
    out = []
    async for p in cursor:
        secret = p["secret"]
        color = "red" if secret in COLOR_RED else "green" if secret in COLOR_GREEN else "violet"
        size = "big" if secret >= 5 else "small"
        out.append({
            "period_id": p["period_id"],
            "secret": secret,
            "color": color,
            "size": size,
            "total_bets": p.get("total_bets", 0),
            "total_stake": p.get("total_stake", 0),
            "ended_at": p["ends_at"].isoformat() if isinstance(p.get("ends_at"), datetime) else p.get("ends_at"),
        })
    # My bets recent (this game)
    mine = []
    cursor = db.lottery_bets.find({"user_id": str(user["_id"]), "settled": True, "game": game}).sort("created_at", -1).limit(20)
    async for b in cursor:
        mine.append({
            "period_id": b["period_id"],
            "pick": str(b["pick"]),
            "secret": b.get("secret"),
            "stake": b["stake"],
            "won": b.get("won"),
            "payout": b.get("payout", 0),
            "created_at": b["created_at"].isoformat(),
        })
    return {"periods": out, "my_bets": mine}


# ---------------------------------------------------------------------------
# Mount
# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Referral & Commission system — revenue share on HOUSE EDGE (bet × game edge × share)
# ---------------------------------------------------------------------------
DEFAULT_REFERRAL_PROGRAM = {
    "commission_pct": {"1": 0.7, "2": 0.5, "3": 0.3},
    "milestones": [
        {"friends": 1, "reward": 30}, {"friends": 3, "reward": 100}, {"friends": 10, "reward": 400},
        {"friends": 30, "reward": 1300}, {"friends": 100, "reward": 4800},
    ],
    "valid_min_deposit": 300,
    "valid_min_edge": 250,
    "withdraw_min_deposit": 300,
    "bonus_edge_factor": 1.0,
}
MAX_LEVEL_COMMISSION = 10.0
ROOT_MANAGER_CODE = "000000009"


async def get_referral_program() -> dict:
    doc = await db.settings.find_one({"_id": "referral_program"})
    cfg = json.loads(json.dumps(DEFAULT_REFERRAL_PROGRAM))
    if doc and isinstance(doc.get("value"), dict):
        cfg.update({k: v for k, v in doc["value"].items() if k in cfg})
    return cfg


def _validate_referral_program(cfg: dict) -> None:
    for lv, v in cfg["commission_pct"].items():
        if float(v) < 0 or float(v) > MAX_LEVEL_COMMISSION:
            raise HTTPException(status_code=400, detail=f"Level {lv} commission must be 0–{MAX_LEVEL_COMMISSION}% of turnover")
    last = 0
    for m in cfg["milestones"]:
        if m["friends"] <= last or m["reward"] < 0:
            raise HTTPException(status_code=400, detail="Milestones must have increasing friend counts and non-negative rewards")
        last = m["friends"]


def _lottery_edge(game: str, pick: str) -> float:
    pay = _color_payout if game == "color" else _digit_payout
    return 1 - sum(pay(pick, d) for d in range(10)) / 10


def _plinko_base_rtp(rows: int, risk: str) -> float:
    from math import comb
    t = PLINKO_MULTIPLIERS[(rows, risk)]
    return sum(comb(rows, k) * t[k] for k in range(rows + 1)) / (2 ** rows)


def _plinko_rtp(rows: int, risk: str) -> float:
    from math import comb
    t = _plinko_table(rows, risk)
    return sum(comb(rows, k) * t[k] for k in range(rows + 1)) / (2 ** rows)


def _date_key(dt: datetime | None = None) -> str:
    """YYYY-MM-DD in IST (midnight credits cycle on IST)."""
    dt = dt or datetime.now(timezone.utc)
    return dt.astimezone(IST).strftime("%Y-%m-%d")


async def _record_commission(player: dict, wager: int, source: str, edge: float) -> None:
    """Accrue upline commission = wager × level commission % (flat on turnover).
    `edge` is only used to grow the player's edge_generated (valid-referral gate).
    Demo accounts never generate commission or affect any counters."""
    if wager <= 0 or player.get("is_demo"):
        return
    after = await db.users.find_one_and_update(
        {"_id": player["_id"]}, {"$inc": {"edge_generated": wager * max(0.0, edge)}},
        return_document=ReturnDocument.AFTER,
    )
    cfg = await get_referral_program()
    upline_ids = [
        (1, player.get("referred_by_user_id")),
        (2, player.get("upline_l2_user_id")),
        (3, player.get("upline_l3_user_id")),
    ]
    now = datetime.now(timezone.utc)
    dk = _date_key(now)
    for level, uid in upline_ids:
        if not uid:
            continue
        try:
            uid_obj = ObjectId(uid) if isinstance(uid, str) else uid
        except Exception:
            continue
        upline = await db.users.find_one({"_id": uid_obj}, {"role": 1, "is_demo": 1, "custom_commission_pct": 1})
        if not upline or upline.get("role") == "bot" or upline.get("is_demo"):
            continue
        custom = upline.get("custom_commission_pct") or {}
        rate = float(custom.get(str(level), cfg["commission_pct"].get(str(level), 0)))
        if rate <= 0:
            continue
        amount_float = wager * rate / 100
        await db.commission_ledger.insert_one({
            "user_id": str(uid_obj),
            "from_user_id": str(player["_id"]),
            "from_username": player["username"],
            "level": level,
            "wager": int(wager),
            "rate_pct": rate,
            "amount": int(amount_float),
            "amount_float": float(amount_float),
            "source": source,
            "date_key": dk,
            "credited": False,
            "created_at": now,
        })
    if after:
        await _check_valid_referral(after, cfg)


async def _check_valid_referral(friend: dict, cfg: dict | None = None) -> None:
    """Mark `friend` as a valid referral once they hit min deposit + min house edge,
    then pay any invite milestones their L1 referrer has newly reached."""
    ref_id = friend.get("referred_by_user_id")
    if not ref_id or friend.get("valid_referral") or friend.get("is_demo"):
        return
    cfg = cfg or await get_referral_program()
    if (float(friend.get("edge_generated", 0)) < cfg["valid_min_edge"]
            or int(friend.get("deposit_total", 0)) < cfg["valid_min_deposit"]):
        return
    res = await db.users.update_one({"_id": friend["_id"], "valid_referral": {"$ne": True}},
                                    {"$set": {"valid_referral": True, "valid_referral_at": datetime.now(timezone.utc)}})
    if not res.modified_count:
        return
    referrer = await db.users.find_one_and_update(
        {"_id": ObjectId(ref_id)}, {"$inc": {"valid_referrals_count": 1}}, return_document=ReturnDocument.AFTER)
    if not referrer or referrer.get("referral_code") == ROOT_MANAGER_CODE or referrer.get("role") == "bot":
        return
    count = int(referrer.get("valid_referrals_count", 0))
    await create_notification(ref_id, "valid_referral",
                              f"@{friend['username']} is now a valid invite ({count} total)!", {"friend": friend["username"]})
    for m in cfg["milestones"]:
        if count < m["friends"]:
            break
        paid = await db.users.update_one({"_id": referrer["_id"], "referral_milestones_paid": {"$ne": m["friends"]}},
                                         {"$addToSet": {"referral_milestones_paid": m["friends"]}})
        if paid.modified_count and m["reward"] > 0:
            await _credit_bonus_with_turnover(referrer["_id"], int(m["reward"]),
                                              extra_inc={"referral_milestone_earned": int(m["reward"])})
            await db.referral_milestone_log.insert_one({
                "user_id": ref_id, "friends": m["friends"], "reward": int(m["reward"]),
                "created_at": datetime.now(timezone.utc)})
            await create_notification(ref_id, "referral_milestone",
                                      f"Invite milestone reached: {m['friends']} valid friends — +₹{m['reward']} bonus!",
                                      {"friends": m["friends"], "reward": m["reward"]})


async def _maybe_first_deposit_bonus(uid, amount_inr: int) -> int:
    """Grant the one-time first-deposit bonus (if enabled, unexpired, not yet received)."""
    u = await db.users.find_one({"_id": uid})
    if not u or u.get("first_deposit_bonus_received") or u.get("first_deposit_bonus_expired") or u.get("is_demo"):
        return 0
    exp = u.get("first_deposit_bonus_expires_at")
    if isinstance(exp, datetime):
        exp = exp if exp.tzinfo else exp.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) >= exp:
            await db.users.update_one({"_id": uid}, {"$set": {"first_deposit_bonus_expired": True}})
            return 0
    elif not exp:
        return 0
    cfg = await get_first_deposit_bonus()
    if not cfg["enabled"] or amount_inr < cfg["min_deposit"]:
        return 0
    bonus = min(int(round(amount_inr * cfg["percent"] / 100)), cfg["max_bonus"])
    if bonus <= 0:
        return 0
    await _credit_bonus_with_turnover(uid, bonus, extra_set={"first_deposit_bonus_received": True,
                                                             "first_deposit_bonus_amount": bonus})
    await create_notification(str(uid), "first_deposit_bonus",
                              f"First-deposit bonus credited: +₹{bonus} ({int(cfg['percent'])}% on ₹{amount_inr})",
                              {"amount": bonus, "percent": cfg["percent"]})
    return bonus


async def _on_deposit_credited(uid, coins: int) -> None:
    """Every real deposit adds 1× turnover and counts toward deposit_total."""
    if coins <= 0:
        return
    after = await db.users.find_one_and_update(
        {"_id": uid}, {"$inc": {"deposit_total": int(coins), "withdraw_unlock_required": int(coins)}},
        return_document=ReturnDocument.AFTER)
    if after:
        await _check_valid_referral(after)


async def _backfill_deposit_totals() -> None:
    """One-time: set deposit_total for users created before it was tracked."""
    ids = [u["_id"] async for u in db.users.find({"deposit_total": {"$exists": False}}, {"_id": 1})]
    if not ids:
        return
    totals = {r["_id"]: int(r["t"]) async for r in db.manual_payments.aggregate([
        {"$match": {"user_id": {"$in": [str(i) for i in ids]}, "status": "approved"}},
        {"$group": {"_id": "$user_id", "t": {"$sum": {"$ifNull": ["$credited_coins", "$amount"]}}}}])}
    from pymongo import UpdateOne
    ops = [UpdateOne({"_id": i, "deposit_total": {"$exists": False}}, {"$set": {"deposit_total": totals.get(str(i), 0)}}) for i in ids]
    for k in range(0, len(ops), 500):
        await db.users.bulk_write(ops[k:k + 500], ordered=False)


async def _credit_commissions_for_date(date_key: str) -> dict:
    """Aggregate uncredited commissions for a date and credit them to wallets."""
    pipeline = [
        {"$match": {"date_key": date_key, "credited": False}},
        {"$group": {
            "_id": "$user_id",
            "total_float": {"$sum": "$amount_float"},
            "entries": {"$push": "$_id"},
            "wagers": {"$sum": "$wager"},
            "count": {"$sum": 1},
        }},
    ]
    summary = {"date_key": date_key, "users_paid": 0, "total_credited": 0}
    async for row in db.commission_ledger.aggregate(pipeline):
        uid = row["_id"]
        total = int(round(row["total_float"]))
        if total <= 0:
            # still mark as credited to clear ledger
            await db.commission_ledger.update_many(
                {"_id": {"$in": row["entries"]}},
                {"$set": {"credited": True, "credited_at": datetime.now(timezone.utc), "credited_amount": 0}},
            )
            continue
        try:
            uid_obj = ObjectId(uid)
        except Exception:
            continue
        await _credit_bonus_with_turnover(uid_obj, total, extra_inc={"commission_earned_total": total}, edge_lock=False)
        await db.commission_ledger.update_many(
            {"_id": {"$in": row["entries"]}},
            {"$set": {"credited": True, "credited_at": datetime.now(timezone.utc), "credited_amount": total}},
        )
        await create_notification(
            uid, "commission_credited",
            f"Daily commission credited: ₹{total} from {row['count']} team plays.",
            {"amount": total, "date_key": date_key, "wagers": int(row["wagers"])},
        )
        summary["users_paid"] += 1
        summary["total_credited"] += total
    return summary


async def _midnight_commission_scheduler():
    """Background task: every IST midnight, credit yesterday's commissions."""
    logger.info("Commission scheduler started (IST midnight)")
    while True:
        try:
            now_ist = datetime.now(IST)
            tomorrow = (now_ist + timedelta(days=1)).replace(hour=0, minute=0, second=5, microsecond=0)
            sleep_s = max(5, (tomorrow - now_ist).total_seconds())
            await asyncio.sleep(sleep_s)
            yesterday = (datetime.now(IST) - timedelta(days=1)).strftime("%Y-%m-%d")
            result = await _credit_commissions_for_date(yesterday)
            logger.info("Midnight commission credit: %s", result)
        except Exception:
            logger.exception("Midnight commission scheduler error")
            await asyncio.sleep(60)


@api.get("/promotions/summary")
async def promotions_summary(user=Depends(get_current_user)):
    uid = str(user["_id"])
    # Team counts by level
    l1_count = await db.users.count_documents({"referred_by_user_id": uid})
    l2_count = await db.users.count_documents({"upline_l2_user_id": uid})
    l3_count = await db.users.count_documents({"upline_l3_user_id": uid})

    # Today (IST) earnings (pending)
    today = _date_key()
    todays = await db.commission_ledger.aggregate([
        {"$match": {"user_id": uid, "date_key": today}},
        {"$group": {"_id": None, "total": {"$sum": "$amount_float"}, "count": {"$sum": 1}}},
    ]).to_list(length=1)
    today_pending = int(round(todays[0]["total"])) if todays else 0
    today_count = todays[0]["count"] if todays else 0

    # All-time credited
    lifetime = user.get("commission_earned_total", 0)

    return {
        "referral_code": user.get("referral_code"),
        "referred_by": user.get("referred_by_username"),
        "team": {"l1": l1_count, "l2": l2_count, "l3": l3_count, "total": l1_count + l2_count + l3_count},
        "today": {"pending_amount": today_pending, "entries": today_count, "date_key": today},
        "lifetime_credited": int(lifetime),
        "rates": {"l1": "0.6%", "l2": "0.2%", "l3": "0.08%"},
    }


@api.get("/promotions/team")
async def promotions_team(user=Depends(get_current_user)):
    uid = str(user["_id"])
    out = {"l1": [], "l2": [], "l3": []}

    async def _userlist(query):
        result = []
        async for u in db.users.find(query).sort("created_at", -1).limit(200):
            result.append({
                "id": str(u["_id"]),
                "username": u["username"],
                "joined_at": u["created_at"].isoformat() if isinstance(u.get("created_at"), datetime) else u.get("created_at"),
                "bets_played": u.get("bets_played", 0),
                "total_wagered": u.get("total_wagered", 0),
            })
        return result

    out["l1"] = await _userlist({"referred_by_user_id": uid})
    out["l2"] = await _userlist({"upline_l2_user_id": uid})
    out["l3"] = await _userlist({"upline_l3_user_id": uid})
    return out


@api.get("/promotions/earnings")
async def promotions_earnings(limit: int = 30, user=Depends(get_current_user)):
    uid = str(user["_id"])
    limit = max(1, min(60, limit))
    pipeline = [
        {"$match": {"user_id": uid}},
        {"$group": {
            "_id": "$date_key",
            "total_float": {"$sum": "$amount_float"},
            "count": {"$sum": 1},
            "credited": {"$sum": {"$cond": ["$credited", 1, 0]}},
            "credited_amount": {"$sum": {"$ifNull": ["$credited_amount", 0]}},
        }},
        {"$sort": {"_id": -1}},
        {"$limit": limit},
    ]
    rows = []
    async for r in db.commission_ledger.aggregate(pipeline):
        rows.append({
            "date_key": r["_id"],
            "amount": int(round(r["total_float"])),
            "entries": r["count"],
            "credited": r["credited"] == r["count"],
            "credited_amount": int(r["credited_amount"]),
        })
    return {"days": rows}


@api.get("/promotions/recent")
async def promotions_recent(limit: int = 30, user=Depends(get_current_user)):
    uid = str(user["_id"])
    limit = max(1, min(50, limit))
    cursor = db.commission_ledger.find({"user_id": uid}).sort("created_at", -1).limit(limit)
    rows = []
    async for r in cursor:
        rows.append({
            "from_username": r.get("from_username"),
            "level": r["level"],
            "wager": r["wager"],
            "amount": r["amount"],
            "amount_float": r.get("amount_float", r["amount"]),
            "source": r.get("source"),
            "date_key": r["date_key"],
            "credited": r["credited"],
            "created_at": r["created_at"].isoformat() if isinstance(r.get("created_at"), datetime) else r.get("created_at"),
        })
    return {"items": rows}


# ---------------------------------------------------------------------------
# Agency (BDG-style) promotion analytics
# ---------------------------------------------------------------------------

async def _sum_recharges(user_ids: list[str]) -> tuple[int, int, int]:
    """Return (approved_count, total_amount, unique_depositors_count) for a list of user ids."""
    if not user_ids:
        return 0, 0, 0
    pipe = [
        {"$match": {"user_id": {"$in": user_ids}, "status": "approved"}},
        {"$group": {"_id": "$user_id", "cnt": {"$sum": 1}, "total": {"$sum": "$amount"}}},
    ]
    per_user = [r async for r in db.manual_payments.aggregate(pipe)]
    total_amount = sum(r["total"] for r in per_user)
    total_count = sum(r["cnt"] for r in per_user)
    depositors = len(per_user)
    return total_count, int(total_amount), depositors


@api.get("/promotions/agency-overview")
async def promotions_agency_overview(user=Depends(get_current_user)):
    """BDG-style agency dashboard: yesterday commission, direct vs team stats,
    lifetime rollups. Everything is computed live from ledgers/payments."""
    uid = str(user["_id"])
    IST = timezone(timedelta(hours=5, minutes=30))
    today = _date_key()
    yesterday = (datetime.now(timezone.utc).astimezone(IST) - timedelta(days=1)).strftime("%Y-%m-%d")
    week_start = (datetime.now(timezone.utc).astimezone(IST) - timedelta(days=6)).strftime("%Y-%m-%d")

    # Fetch direct (L1) and deep (L2+L3) subordinate ids
    l1_ids = [str(u["_id"]) async for u in db.users.find({"referred_by_user_id": uid}, {"_id": 1})]
    l2_ids = [str(u["_id"]) async for u in db.users.find({"upline_l2_user_id": uid}, {"_id": 1})]
    l3_ids = [str(u["_id"]) async for u in db.users.find({"upline_l3_user_id": uid}, {"_id": 1})]
    team_ids = l2_ids + l3_ids

    l1_dep_count, l1_dep_amount, l1_first_depositors = await _sum_recharges(l1_ids)
    team_dep_count, team_dep_amount, team_first_depositors = await _sum_recharges(team_ids)

    # Commission rollups (from ledger)
    async def _sum_by_dates(match_extra=None):
        pipe = [{"$match": {"user_id": uid}}]
        if match_extra:
            pipe[0]["$match"].update(match_extra)
        pipe.append({"$group": {"_id": None, "total": {"$sum": "$amount_float"}, "cnt": {"$sum": 1}}})
        r = await db.commission_ledger.aggregate(pipe).to_list(length=1)
        return (int(round(r[0]["total"])) if r else 0), (r[0]["cnt"] if r else 0)

    yday_total, yday_entries = await _sum_by_dates({"date_key": yesterday})
    week_total, week_entries = await _sum_by_dates({"date_key": {"$gte": week_start, "$lte": today}})
    today_total, today_entries = await _sum_by_dates({"date_key": today})
    lifetime_total = int(user.get("commission_earned_total", 0))

    return {
        "referral_code": user.get("referral_code"),
        "yesterday": {"date_key": yesterday, "amount": yday_total, "entries": yday_entries},
        "today": {"date_key": today, "amount": today_total, "entries": today_entries},
        "week": {"amount": week_total, "entries": week_entries, "since": week_start},
        "lifetime": {"amount": lifetime_total},
        "direct": {
            "registered": len(l1_ids),
            "deposit_count": l1_dep_count,
            "deposit_amount": l1_dep_amount,
            "first_deposit_count": l1_first_depositors,
        },
        "team": {
            "registered": len(team_ids),
            "deposit_count": team_dep_count,
            "deposit_amount": team_dep_amount,
            "first_deposit_count": team_first_depositors,
            "l2": len(l2_ids),
            "l3": len(l3_ids),
        },
        "rates": {"l1": 0.6, "l2": 0.2, "l3": 0.08},
    }


@api.get("/promotions/subordinates")
async def promotions_subordinates(
    scope: str = "direct",  # 'direct' | 'team' | 'all'
    skip: int = 0,
    limit: int = 20,
    user=Depends(get_current_user),
):
    """Paginated per-player analytics — each row has turnover, recharge, bets, first-deposit."""
    uid = str(user["_id"])
    skip = max(0, skip)
    limit = max(1, min(100, limit))

    if scope == "direct":
        query = {"referred_by_user_id": uid}
    elif scope == "team":
        query = {"$or": [{"upline_l2_user_id": uid}, {"upline_l3_user_id": uid}]}
    else:
        query = {"$or": [
            {"referred_by_user_id": uid},
            {"upline_l2_user_id": uid},
            {"upline_l3_user_id": uid},
        ]}

    total = await db.users.count_documents(query)
    rows = []
    page_users = await db.users.find(query, {"password_hash": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    page_ids = [str(x["_id"]) for x in page_users]
    money_map = await _money_stats_bulk(page_ids)
    comm_map = {r["_id"]: r["total"] async for r in db.commission_ledger.aggregate([
        {"$match": {"user_id": uid, "from_user_id": {"$in": page_ids}}},
        {"$group": {"_id": "$from_user_id", "total": {"$sum": "$amount_float"}}}])}
    for u in page_users:
        uid_s = str(u["_id"])
        # Level relative to viewer
        if u.get("referred_by_user_id") == uid:
            lvl = 1
        elif u.get("upline_l2_user_id") == uid:
            lvl = 2
        else:
            lvl = 3
        stats = money_map[uid_s]
        commission_from = int(round(comm_map.get(uid_s, 0) or 0))
        rows.append({
            "id": uid_s,
            "username": u.get("username"),
            "level": lvl,
            "joined_at": u["created_at"].isoformat() if isinstance(u.get("created_at"), datetime) else u.get("created_at"),
            "bets_played": u.get("bets_played", 0),
            "total_wagered": u.get("total_wagered", 0),
            "total_recharge": stats["deposited"],
            "total_withdrawn": stats["withdrawn"],
            "first_deposit_received": bool(u.get("first_deposit_bonus_received") or stats["deposited"] > 0),
            "commission_from": commission_from,
        })
    return {"items": rows, "total": total, "skip": skip, "limit": limit}


@api.get("/promotions/commission-detail")
async def promotions_commission_detail(
    skip: int = 0,
    limit: int = 30,
    level: int = 0,  # 0 = all levels
    user=Depends(get_current_user),
):
    """Detailed per-entry commission ledger (with source game and from_user)."""
    uid = str(user["_id"])
    skip = max(0, skip)
    limit = max(1, min(100, limit))
    q = {"user_id": uid}
    if level in (1, 2, 3):
        q["level"] = level

    total = await db.commission_ledger.count_documents(q)
    rows = []
    async for r in db.commission_ledger.find(q).sort("created_at", -1).skip(skip).limit(limit):
        rows.append({
            "from_username": r.get("from_username"),
            "level": r.get("level"),
            "wager": r.get("wager"),
            "amount": r.get("amount"),
            "amount_float": r.get("amount_float", r.get("amount")),
            "source": r.get("source"),
            "date_key": r.get("date_key"),
            "credited": r.get("credited"),
            "created_at": r["created_at"].isoformat() if isinstance(r.get("created_at"), datetime) else r.get("created_at"),
        })
    return {"items": rows, "total": total, "skip": skip, "limit": limit}


def _rate_label(cfg: dict, level: int) -> str:
    return f"{cfg['commission_pct'].get(str(level), 0):g}%"


@api.get("/promotions/rebate-ratios")
async def promotions_rebate_ratios(user=Depends(get_current_user)):
    cfg = await get_referral_program()
    custom = user.get("custom_commission_pct") or {}
    def rate(lv):
        return float(custom.get(str(lv), cfg["commission_pct"].get(str(lv), 0)))
    l1 = rate(1)
    return {
        "levels": [
            {"level": 1, "label": "Direct (L1)", "rate": f"{rate(1):g}%", "hint": "Of total bets by users who register with your code"},
            {"level": 2, "label": "Sub (L2)", "rate": f"{rate(2):g}%", "hint": "Of total bets by users your direct referrals bring in"},
            {"level": 3, "label": "Tail (L3)", "rate": f"{rate(3):g}%", "hint": "Of total bets by your third-level network"},
        ],
        "custom": bool(custom),
        "examples": [
            {"game": "Any game", "wager": 10000, "you_earn": round(10000 * l1 / 100)},
            {"game": "Any game", "wager": 50000, "you_earn": round(50000 * l1 / 100)},
            {"game": "Any game", "wager": 100000, "you_earn": round(100000 * l1 / 100)},
        ],
        "note": "Commission = your friend's total bets × your level rate. Paid on every bet, win or lose, auto-credited daily at 00:00 IST.",
    }


@api.get("/promotions/program")
async def promotions_program(user=Depends(get_current_user)):
    cfg = await get_referral_program()
    custom = user.get("custom_commission_pct") or {}
    count = int(user.get("valid_referrals_count", 0))
    paid = set(user.get("referral_milestones_paid") or [])
    pending = await db.users.count_documents({"referred_by_user_id": str(user["_id"]),
                                              "valid_referral": {"$ne": True}, "is_demo": {"$ne": True}})
    rates = {lv: float(custom.get(lv, cfg["commission_pct"].get(lv, 0))) for lv in ("1", "2", "3")}
    return {
        "commission_pct": rates,
        "custom_rate": bool(custom),
        "valid_referrals": count,
        "pending_referrals": pending,
        "valid_min_deposit": cfg["valid_min_deposit"],
        "valid_min_edge": cfg["valid_min_edge"],
        "milestone_earned": int(user.get("referral_milestone_earned", 0)),
        "milestones": [{**m, "reached": count >= m["friends"], "paid": m["friends"] in paid} for m in cfg["milestones"]],
    }


@api.get("/promotions/invitation-rules")
async def promotions_invitation_rules(user=Depends(get_current_user)):
    cfg = await get_referral_program()
    ms = " · ".join(f"{m['friends']} → ₹{m['reward']:,}" for m in cfg["milestones"])
    return {
        "code": user.get("referral_code"),
        "rules": [
            "Share your referral code or invitation link with friends.",
            "When a friend registers using your code, they join your Level 1 team.",
            f"You earn {_rate_label(cfg, 1)} of every bet they place — for life, win or lose.",
            f"Their referrals become your Level 2 ({_rate_label(cfg, 2)}) and Level 3 ({_rate_label(cfg, 3)}) team.",
            f"A friend becomes a valid invite after recharging ₹{cfg['valid_min_deposit']}+ and playing actively.",
            f"Invite milestone bonuses (valid friends): {ms}.",
            "Commission is credited automatically to your wallet every day at 00:00 IST. Bonuses need 1× turnover before withdrawal.",
            "Fake, duplicate or self-referred accounts will be excluded and may result in ban.",
        ],
    }


class MilestoneIn(BaseModel):
    friends: int = Field(ge=1)
    reward: int = Field(ge=0)


class ReferralProgramIn(BaseModel):
    commission_pct: Dict[Literal["1", "2", "3"], float]
    milestones: List[MilestoneIn]
    valid_min_deposit: int = Field(ge=0)
    valid_min_edge: int = Field(ge=1)
    withdraw_min_deposit: int = Field(ge=0)
    bonus_edge_factor: float = Field(default=1.0, ge=0, le=5)


@api.get("/admin/referral-program")
async def admin_get_referral_program(admin=Depends(get_admin_user)):
    return await get_referral_program()


@api.put("/admin/referral-program")
async def admin_set_referral_program(payload: ReferralProgramIn, admin=Depends(get_admin_user), request: Request = None):
    cfg = payload.model_dump()
    cfg["commission_pct"] = {lv: max(0.0, float(cfg["commission_pct"].get(lv, 0))) for lv in ("1", "2", "3")}
    _validate_referral_program(cfg)
    await db.settings.update_one({"_id": "referral_program"}, {"$set": {"value": cfg}}, upsert=True)
    await _audit_log(admin, "referral_program_update", cfg,
                     ip=(request.client.host if request and request.client else None))
    return cfg




# ---------------------------------------------------------------------------
# Daily Bonus / login streak
# ---------------------------------------------------------------------------
DAILY_BONUS_LADDER = [5, 10, 20, 40, 80, 150, 300]  # 7-day cycle — total ₹605/wk (bonus is turnover-locked 1×)


# ---------------------------------------------------------------------------
# Bonus turnover locking
# ---------------------------------------------------------------------------
async def _credit_bonus_with_turnover(user_id, amount: int, *, extra_inc: dict | None = None,
                                      extra_set: dict | None = None, edge_lock: bool = True):
    """Credit `amount` free coins, add 1× raw turnover, and (unless edge_lock=False,
    used for earned referral commission) add edge-weighted bonus play-through."""
    if not amount or amount <= 0:
        return
    if isinstance(user_id, str):
        try:
            uid = ObjectId(user_id)
        except Exception:
            return
    else:
        uid = user_id
    inc = {"coins": int(amount), "withdraw_unlock_required": int(amount)}
    if extra_inc:
        for k, v in extra_inc.items():
            inc[k] = inc.get(k, 0) + int(v) if isinstance(v, (int, float)) else v
    update = {"$inc": inc}
    if extra_set:
        update["$set"] = extra_set
    await db.users.update_one({"_id": uid}, update)
    if edge_lock:
        await _add_bonus_playthrough(uid, int(amount))


async def _add_bonus_playthrough(uid, amount: int) -> None:
    """Bonus play-through: the player must generate `amount × factor` of house edge
    (bet × game margin) after this credit before withdrawing. Higher-margin games clear faster."""
    factor = float((await get_referral_program())["bonus_edge_factor"])
    await db.users.update_one({"_id": uid}, [{"$set": {"bonus_edge_required": {"$add": [
        {"$max": [{"$ifNull": ["$bonus_edge_required", 0]}, {"$ifNull": ["$edge_generated", 0]}]},
        amount * factor,
    ]}}}])


def _bonus_playthrough(user: dict) -> dict:
    req = float(user.get("bonus_edge_required", 0) or 0)
    got = float(user.get("edge_generated", 0) or 0)
    pct = 100 if req <= 0 else min(100, int(got / req * 100))
    return {"required": round(req, 2), "progress": round(min(got, req), 2), "pct": pct,
            "met": got >= req or bool(user.get("is_demo"))}




@api.get("/daily-bonus/status")
async def daily_bonus_status(user=Depends(get_current_user)):
    rec = await db.daily_bonus.find_one({"user_id": str(user["_id"])})
    today = _date_key()
    last_day = rec.get("last_claim_date") if rec else None
    streak = rec.get("streak", 0) if rec else 0
    # If they missed yesterday, the streak will reset on next claim
    if last_day and last_day != today:
        yesterday = (datetime.now(IST) - timedelta(days=1)).strftime("%Y-%m-%d")
        if last_day != yesterday:
            streak = 0  # reset due to miss
    claimable = last_day != today
    next_day = (streak % 7) + 1  # day position in current cycle
    base_amount = DAILY_BONUS_LADDER[(next_day - 1) % 7]
    # VIP multiplier applied to the daily bonus
    tier = _compute_vip_tier(int(user.get("total_wagered", 0)))
    vip_mult = float(tier["perks"]["daily_bonus_multiplier"])
    next_amount = int(round(base_amount * vip_mult))
    # Apply VIP boost to the visible ladder too
    boosted_ladder = [int(round(amt * vip_mult)) for amt in DAILY_BONUS_LADDER]
    return {
        "streak": streak,
        "last_claim_date": last_day,
        "claimable": claimable,
        "next_day": next_day,
        "next_amount": next_amount,
        "base_amount": base_amount,
        "vip_multiplier": vip_mult,
        "vip_tier_name": tier["name"],
        "ladder": boosted_ladder,
        "base_ladder": DAILY_BONUS_LADDER,
    }


@api.post("/daily-bonus/claim")
async def daily_bonus_claim(user=Depends(get_current_user)):
    uid = str(user["_id"])
    today = _date_key()
    yesterday = (datetime.now(IST) - timedelta(days=1)).strftime("%Y-%m-%d")
    rec = await db.daily_bonus.find_one({"user_id": uid})
    if rec and rec.get("last_claim_date") == today:
        raise HTTPException(status_code=400, detail="Daily bonus already claimed today")
    prev_streak = rec.get("streak", 0) if rec else 0
    last_day = rec.get("last_claim_date") if rec else None
    new_streak = prev_streak + 1 if last_day == yesterday else 1
    day_pos = ((new_streak - 1) % 7) + 1
    base_amount = DAILY_BONUS_LADDER[day_pos - 1]
    tier = _compute_vip_tier(int(user.get("total_wagered", 0)))
    vip_mult = float(tier["perks"]["daily_bonus_multiplier"])
    amount = int(round(base_amount * vip_mult))
    await db.daily_bonus.update_one(
        {"user_id": uid},
        {"$set": {
            "user_id": uid, "last_claim_date": today, "streak": new_streak,
            "last_amount": amount, "updated_at": datetime.now(timezone.utc),
        }},
        upsert=True,
    )
    await _credit_bonus_with_turnover(user["_id"], amount)
    return {
        "ok": True, "amount": amount, "base_amount": base_amount,
        "vip_multiplier": vip_mult, "vip_tier_name": tier["name"],
        "streak": new_streak, "day": day_pos,
    }


# ---------------------------------------------------------------------------
# Friends list + private 1v1 invites
# ---------------------------------------------------------------------------
class FriendRequestIn(BaseModel):
    username: str = Field(min_length=3, max_length=20)


class FriendActionIn(BaseModel):
    request_id: str


class FriendChallengeIn(BaseModel):
    username: str
    game: Literal["coinflip", "dice", "numberguess"]
    stake: int = Field(gt=0, le=1000000)


def _pair(a: str, b: str) -> tuple[str, str]:
    return tuple(sorted([a, b]))


async def _are_friends(a: str, b: str) -> bool:
    pa, pb = _pair(a, b)
    doc = await db.friendships.find_one({"a": pa, "b": pb})
    return bool(doc)


@api.post("/friends/request")
async def friend_request(payload: FriendRequestIn, user=Depends(get_current_user)):
    other = await db.users.find_one({"username_lower": payload.username.lower().strip()})
    if not other:
        raise HTTPException(status_code=404, detail="User not found")
    if str(other["_id"]) == str(user["_id"]):
        raise HTTPException(status_code=400, detail="Cannot add yourself")
    if other.get("role") == "bot":
        raise HTTPException(status_code=400, detail="Cannot friend the house bot")
    if await _are_friends(str(user["_id"]), str(other["_id"])):
        raise HTTPException(status_code=400, detail="Already friends")
    existing = await db.friend_requests.find_one({
        "from_user_id": str(user["_id"]),
        "to_user_id": str(other["_id"]),
        "status": "pending",
    })
    if existing:
        raise HTTPException(status_code=400, detail="Request already sent")
    # Auto-accept if there's a pending reverse request
    reverse = await db.friend_requests.find_one({
        "from_user_id": str(other["_id"]),
        "to_user_id": str(user["_id"]),
        "status": "pending",
    })
    if reverse:
        await db.friend_requests.update_one({"_id": reverse["_id"]}, {"$set": {"status": "accepted"}})
        pa, pb = _pair(str(user["_id"]), str(other["_id"]))
        await db.friendships.insert_one({"a": pa, "b": pb, "created_at": datetime.now(timezone.utc)})
        return {"ok": True, "accepted": True}
    doc = {
        "from_user_id": str(user["_id"]),
        "from_username": user["username"],
        "to_user_id": str(other["_id"]),
        "to_username": other["username"],
        "status": "pending",
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.friend_requests.insert_one(doc)
    await create_notification(
        str(other["_id"]), "friend_request",
        f"@{user['username']} wants to be friends",
        {"request_id": str(res.inserted_id), "from_username": user["username"]},
    )
    return {"ok": True, "request_id": str(res.inserted_id)}


@api.post("/friends/accept")
async def friend_accept(payload: FriendActionIn, user=Depends(get_current_user)):
    req = await db.friend_requests.find_one({"_id": ObjectId(payload.request_id)})
    if not req or req["to_user_id"] != str(user["_id"]) or req["status"] != "pending":
        raise HTTPException(status_code=404, detail="Request not found")
    await db.friend_requests.update_one({"_id": req["_id"]}, {"$set": {"status": "accepted"}})
    pa, pb = _pair(req["from_user_id"], req["to_user_id"])
    try:
        await db.friendships.insert_one({"a": pa, "b": pb, "created_at": datetime.now(timezone.utc)})
    except Exception:
        pass  # already friends
    await create_notification(
        req["from_user_id"], "friend_accepted",
        f"@{user['username']} accepted your friend request",
        {"username": user["username"]},
    )
    return {"ok": True}


@api.post("/friends/reject")
async def friend_reject(payload: FriendActionIn, user=Depends(get_current_user)):
    req = await db.friend_requests.find_one({"_id": ObjectId(payload.request_id)})
    if not req or req["to_user_id"] != str(user["_id"]):
        raise HTTPException(status_code=404, detail="Request not found")
    await db.friend_requests.update_one({"_id": req["_id"]}, {"$set": {"status": "rejected"}})
    return {"ok": True}


@api.get("/friends")
async def friends_list(user=Depends(get_current_user)):
    uid = str(user["_id"])
    # All friendships involving me
    friends = []
    cursor = db.friendships.find({"$or": [{"a": uid}, {"b": uid}]})
    async for f in cursor:
        other_id = f["b"] if f["a"] == uid else f["a"]
        try:
            other = await db.users.find_one({"_id": ObjectId(other_id)})
        except Exception:
            continue
        if not other:
            continue
        friends.append({
            "id": str(other["_id"]),
            "username": other["username"],
            "online": other_id in presence,
            "wins": other.get("wins", 0),
            "losses": other.get("losses", 0),
        })
    # Pending requests (received)
    pending = []
    cursor = db.friend_requests.find({"to_user_id": uid, "status": "pending"}).sort("created_at", -1)
    async for r in cursor:
        pending.append({
            "id": str(r["_id"]),
            "from_username": r["from_username"],
            "created_at": r["created_at"].isoformat(),
        })
    # Sent (outgoing) pending
    sent = []
    cursor = db.friend_requests.find({"from_user_id": uid, "status": "pending"}).sort("created_at", -1)
    async for r in cursor:
        sent.append({
            "id": str(r["_id"]),
            "to_username": r["to_username"],
            "created_at": r["created_at"].isoformat(),
        })
    return {"friends": friends, "pending": pending, "sent": sent}


@api.post("/friends/challenge")
async def friend_challenge(payload: FriendChallengeIn, user=Depends(get_current_user)):
    other = await db.users.find_one({"username_lower": payload.username.lower().strip()})
    if not other:
        raise HTTPException(status_code=404, detail="User not found")
    if str(other["_id"]) == str(user["_id"]):
        raise HTTPException(status_code=400, detail="Cannot challenge yourself")
    if not await _are_friends(str(user["_id"]), str(other["_id"])):
        raise HTTPException(status_code=400, detail="Only friends can be challenged privately")
    if user.get("coins", 0) < payload.stake:
        raise HTTPException(status_code=400, detail="Not enough coins")
    # Stake locked into escrow on create
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -payload.stake}})
    doc = {
        "game": payload.game,
        "stake": payload.stake,
        "creator_id": str(user["_id"]),
        "creator_username": user["username"],
        "creator_choice": None,
        "invited_username": other["username"],
        "invited_lower": other["username_lower"],
        "is_quickplay": False,
        "is_private": True,
        "status": "open",
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.bets.insert_one(doc)
    doc["_id"] = res.inserted_id
    await create_notification(
        str(other["_id"]), "challenge",
        f"@{user['username']} challenged you to {payload.game} for ₹{payload.stake}",
        {"bet_id": str(res.inserted_id), "game": payload.game, "stake": payload.stake, "from": user["username"]},
    )
    broadcast("bet_created", public_bet(doc))
    return {"ok": True, "bet_id": str(res.inserted_id)}


# ---------------------------------------------------------------------------
# Admin: invite tree + commission inspection
# ---------------------------------------------------------------------------
@api.get("/admin/users/{user_id}/tree")
async def admin_invite_tree(user_id: str, admin=Depends(get_admin_user)):
    try:
        u = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        u = None
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    async def _children(parent_id, level_field):
        out = []
        cursor = db.users.find({level_field: parent_id}).sort("created_at", -1).limit(200)
        async for c in cursor:
            out.append({
                "id": str(c["_id"]),
                "username": c["username"],
                "joined_at": c["created_at"].isoformat() if isinstance(c.get("created_at"), datetime) else c.get("created_at"),
                "bets_played": c.get("bets_played", 0),
                "total_wagered": c.get("total_wagered", 0),
                "coins": c.get("coins", 0),
            })
        return out
    uid = str(u["_id"])
    return {
        "user": {
            "id": uid, "username": u["username"], "email": u["email"],
            "referral_code": u.get("referral_code"),
            "referred_by": u.get("referred_by_username"),
            "commission_earned_total": u.get("commission_earned_total", 0),
        },
        "l1": await _children(uid, "referred_by_user_id"),
        "l2": await _children(uid, "upline_l2_user_id"),
        "l3": await _children(uid, "upline_l3_user_id"),
    }


@api.get("/admin/top-referrers")
async def admin_top_referrers(limit: int = 100, admin=Depends(get_admin_user)):
    """Top 100 referrers by direct-invite count. Each row includes the user's
    referral_code, invite link, Telegram username (if set), and totals."""
    # Aggregate count of direct invites per upline
    pipeline = [
        {"$match": {"referred_by_user_id": {"$ne": None}, "role": {"$ne": "bot"}}},
        {"$group": {"_id": "$referred_by_user_id",
                    "invited_count": {"$sum": 1},
                    "invited_wagered": {"$sum": "$total_wagered"}}},
        {"$sort": {"invited_count": -1}},
        {"$limit": max(1, min(500, limit))},
    ]
    rows = []
    base_url = os.environ["FRONTEND_URL"].rstrip("/")
    groups = await db.users.aggregate(pipeline).to_list(None)
    ref_users = {str(x["_id"]): x async for x in db.users.find(
        {"_id": {"$in": [ObjectId(g["_id"]) for g in groups if ObjectId.is_valid(str(g["_id"]))]}}, {"password_hash": 0})}
    for grp in groups:
        u = ref_users.get(str(grp["_id"]))
        if not u:
            continue
        rows.append({
            "user_id": str(u["_id"]),
            "username": u["username"],
            "email": u.get("email"),
            "referral_code": u.get("referral_code"),
            "telegram_username": u.get("telegram_username"),
            "telegram_url": (f"https://t.me/{u.get('telegram_username')}" if u.get("telegram_username") else None),
            "invite_link": f"{base_url}/register?ref={u.get('referral_code') or ''}",
            "invited_count": int(grp.get("invited_count", 0)),
            "invited_wagered": int(grp.get("invited_wagered", 0)),
            "commission_earned": int(u.get("commission_earned_total", 0)),
            "coins": int(u.get("coins", 0)),
            "daily_wagered": _daily_wagered_of(u),
            "lifetime_wagered": int(u.get("total_wagered", 0)),
        })
    return {"rows": rows, "base_url": base_url}


@api.get("/admin/referral-tree")
async def admin_referral_tree(root_user_id: Optional[str] = None,
                              depth: int = 3,
                              admin=Depends(get_admin_user)):
    """Full referral hierarchy as a nested tree.
    Without `root_user_id`: returns ALL ROOT users (no upline), each with their tree.
    With `root_user_id`: returns just that user's subtree.
    `depth` limits recursion (max 5) to keep payload bounded.
    """
    depth = max(1, min(5, int(depth)))
    base_url = os.environ["FRONTEND_URL"].rstrip("/")
    budget = {"left": 400}

    async def _node(u: dict, d: int) -> dict:
        node = {
            "id": str(u["_id"]),
            "username": u["username"],
            "email": u.get("email"),
            "referral_code": u.get("referral_code"),
            "telegram_username": u.get("telegram_username"),
            "telegram_url": (f"https://t.me/{u.get('telegram_username')}" if u.get("telegram_username") else None),
            "invite_link": f"{base_url}/register?ref={u.get('referral_code') or ''}",
            "coins": int(u.get("coins", 0)),
            "daily_wagered": _daily_wagered_of(u),
            "lifetime_wagered": int(u.get("total_wagered", 0)),
            "commission_earned": int(u.get("commission_earned_total", 0)),
            "joined_at": u["created_at"].isoformat() if isinstance(u.get("created_at"), datetime) else u.get("created_at"),
            "banned": bool(u.get("banned")),
            "children": [],
        }
        budget["left"] -= 1
        if d <= 0 or budget["left"] <= 0:
            return node
        kids = await db.users.find({"referred_by_user_id": str(u["_id"])}, {"password_hash": 0}).sort("created_at", -1).limit(50).to_list(50)
        for ch in kids:
            if budget["left"] <= 0:
                break
            node["children"].append(await _node(ch, d - 1))
        node["invited_count"] = len(node["children"])
        return node

    if root_user_id:
        try:
            root = await db.users.find_one({"_id": ObjectId(root_user_id)})
        except Exception:
            root = None
        if not root:
            raise HTTPException(status_code=404, detail="User not found")
        return {"tree": [await _node(root, depth)], "base_url": base_url}

    # Top-level: ROOT users with no upline AND who have at least 1 invite (avoid 10K-entry payloads)
    pipeline = [
        {"$match": {"referred_by_user_id": {"$ne": None}, "role": {"$ne": "bot"}}},
        {"$group": {"_id": "$referred_by_user_id"}},
    ]
    referrer_ids = {grp["_id"] async for grp in db.users.aggregate(pipeline)}
    if not referrer_ids:
        return {"tree": [], "base_url": base_url}
    # Roots = users who are referrers and whose own upline is null
    try:
        oid_filter = {"$in": [ObjectId(rid) for rid in referrer_ids if rid]}
    except Exception:
        oid_filter = {"$in": []}
    roots_cursor = db.users.find({"_id": oid_filter, "referred_by_user_id": None, "role": {"$ne": "bot"}}).sort("created_at", 1).limit(50)
    tree = []
    async for r in roots_cursor:
        tree.append(await _node(r, depth))
    return {"tree": tree, "base_url": base_url}


@api.get("/admin/users/search")
async def admin_user_search(q: str, admin=Depends(get_admin_user)):
    q = (q or "").strip().lower()
    if len(q) < 1:
        return {"users": []}
    cursor = db.users.find({
        "$or": [
            {"username_lower": {"$regex": f"^{re.escape(q)}"}},
            {"email": {"$regex": f"^{re.escape(q)}"}},
            {"referral_code": q.upper()},
        ]
    }).limit(20)
    out = []
    async for u in cursor:
        out.append({
            "id": str(u["_id"]),
            "username": u["username"],
            "email": u["email"],
            "referral_code": u.get("referral_code"),
            "role": u.get("role", "user"),
        })
    return {"users": out}


@api.post("/admin/commissions/credit-now")
async def admin_credit_commissions_now(payload: dict | None = None, admin=Depends(get_admin_user)):
    """Admin trigger: immediately credit all pending commissions for given date (or yesterday IST)."""
    date_key = (payload or {}).get("date_key") if payload else None
    if not date_key:
        date_key = (datetime.now(IST) - timedelta(days=1)).strftime("%Y-%m-%d")
    result = await _credit_commissions_for_date(date_key)
    return result


# ---------------------------------------------------------------------------
# Payment channels + Manual recharge (UPI / external gateways)
# ---------------------------------------------------------------------------
def _public_channel(c: dict, include_secrets: bool = False) -> dict:
    base = {
        "id": str(c["_id"]),
        "name": c["name"],
        "type": c.get("type", "manual_upi"),
        "currency": "usdt" if c.get("type") == "manual_usdt" else "inr",
        "enabled": bool(c.get("enabled", True)),
        "display_order": c.get("display_order", 0),
        "qr_image_url": c.get("qr_image_url"),
        "upi_id": c.get("upi_id"),
        "account_name": c.get("account_name"),
        "instructions": c.get("instructions"),
        "min_amount": c.get("min_amount", 100),
        "max_amount": c.get("max_amount", 100000),
        "fixed_amounts": c.get("fixed_amounts", []),
        # USDT-specific
        "usdt_address": c.get("usdt_address"),
        "usdt_network": c.get("usdt_network", "TRC-20"),
    }
    if include_secrets:
        base["gateway_config"] = c.get("gateway_config")
    return base


@api.get("/payment-channels")
async def list_payment_channels(user=Depends(get_current_user)):
    """Public list of enabled channels for user-facing wallet."""
    cursor = db.payment_channels.find({"enabled": True}).sort("display_order", 1)
    out = []
    async for c in cursor:
        out.append(_public_channel(c))
    return {"channels": out}


@api.post("/payments/manual/submit")
async def submit_manual_payment(payload: ManualPaymentIn, user=Depends(get_current_user)):
    try:
        channel = await db.payment_channels.find_one({"_id": ObjectId(payload.channel_id)})
    except Exception:
        channel = None
    if not channel or not channel.get("enabled"):
        raise HTTPException(status_code=404, detail="Channel not available")
    if channel.get("type") not in ("manual_upi", "manual_usdt"):
        raise HTTPException(status_code=400, detail="This channel doesn't accept manual submissions")
    if payload.amount < channel.get("min_amount", 1) or payload.amount > channel.get("max_amount", 100000):
        raise HTTPException(status_code=400,
                            detail=f"Amount must be between {channel.get('min_amount')} and {channel.get('max_amount')}")
    utr = payload.utr.strip()
    network = (channel.get("usdt_network") or "TRC-20").upper() if channel.get("type") == "manual_usdt" else None
    if network == "BEP-20":
        utr = utr.lower()
        if not re.fullmatch(r"0x[0-9a-f]{64}", utr):
            raise HTTPException(status_code=400, detail="Enter a valid BEP-20 tx hash (0x + 64 hex characters)")
    elif network == "TRC-20" and not re.fullmatch(r"[0-9a-fA-F]{64}", utr):
        raise HTTPException(status_code=400, detail="Enter a valid TRC-20 txid (64 hex characters)")
    existing = await db.manual_payments.find_one({"utr": {"$regex": f"^{re.escape(utr)}$", "$options": "i"}})
    if existing or await db.usdt_incoming.find_one({"txid": utr.lower(), "matched_payment_id": {"$ne": None}}):
        raise HTTPException(status_code=400, detail="This UTR / txid has already been submitted")

    currency = "usdt" if channel.get("type") == "manual_usdt" else "inr"
    doc = {
        "user_id": str(user["_id"]),
        "username": user["username"],
        "channel_id": str(channel["_id"]),
        "channel_name": channel["name"],
        "amount": int(payload.amount),
        "currency": currency,
        "network": network,
        "utr": utr,
        "note": payload.note,
        "screenshot_url": payload.screenshot_url,
        "status": "pending",
        "reviewer_id": None,
        "reviewed_at": None,
        "review_note": None,
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.manual_payments.insert_one(doc)
    status = "pending"
    if network == "TRC-20" and await _try_match_incoming(utr.lower()):
        status = "approved"
    return {"ok": True, "id": str(res.inserted_id), "status": status}


def _public_manual_payment(p: dict) -> dict:
    return {
        "id": str(p["_id"]),
        "user_id": p.get("user_id"),
        "username": p.get("username"),
        "channel_id": p.get("channel_id"),
        "channel_name": p.get("channel_name"),
        "amount": p.get("amount"),
        "currency": p.get("currency", "inr"),
        "network": p.get("network"),
        "utr": p.get("utr"),
        "note": p.get("note"),
        "screenshot_url": p.get("screenshot_url"),
        "status": p.get("status"),
        "pay_amount": (p["pay_micro"] / 1_000_000) if p.get("pay_micro") else None,
        "expires_at": p["expires_at"].replace(tzinfo=timezone.utc).isoformat() if isinstance(p.get("expires_at"), datetime) else p.get("expires_at"),
        "credited_coins": p.get("credited_coins"),
        "review_note": p.get("review_note"),
        "created_at": p["created_at"].isoformat() if isinstance(p.get("created_at"), datetime) else p.get("created_at"),
        "reviewed_at": p["reviewed_at"].isoformat() if isinstance(p.get("reviewed_at"), datetime) else p.get("reviewed_at"),
    }


@api.get("/payments/manual/mine")
async def my_manual_payments(user=Depends(get_current_user)):
    cursor = db.manual_payments.find({"user_id": str(user["_id"])}).sort("created_at", -1).limit(50)
    items = [_public_manual_payment(p) async for p in cursor]
    return {"items": items}


USDT_ORDER_TTL_MIN = 30


@api.post("/payments/usdt/order")
async def create_usdt_order(payload: UsdtOrderIn, user=Depends(get_current_user)):
    """Create a TRC-20 deposit order with a unique exact amount so it auto-matches on-chain."""
    try:
        channel = await db.payment_channels.find_one({"_id": ObjectId(payload.channel_id)})
    except Exception:
        channel = None
    if not channel or not channel.get("enabled") or channel.get("type") != "manual_usdt":
        raise HTTPException(status_code=404, detail="Channel not available")
    if (channel.get("usdt_network") or "TRC-20") != "TRC-20" or not channel.get("usdt_address"):
        raise HTTPException(status_code=400, detail="Auto orders are available on TRC-20 only")
    if payload.amount < channel.get("min_amount", 1) or payload.amount > channel.get("max_amount", 100000):
        raise HTTPException(status_code=400,
                            detail=f"Amount must be between {channel.get('min_amount')} and {channel.get('max_amount')}")
    now = datetime.now(timezone.utc)
    ch_id = str(channel["_id"])
    await db.manual_payments.update_many(
        {"user_id": str(user["_id"]), "channel_id": ch_id, "status": "awaiting"},
        {"$set": {"status": "expired", "review_note": "Replaced by a newer order"}})
    taken = {d["pay_micro"] async for d in db.manual_payments.find(
        {"channel_id": ch_id, "kind": "usdt_order", "status": {"$in": ["awaiting", "expired"]},
         "created_at": {"$gte": now - timedelta(hours=24)}}, {"pay_micro": 1})}
    free = [k for k in range(1, 1000) if payload.amount * 1_000_000 + k * 100 not in taken]
    if not free:
        raise HTTPException(status_code=429, detail="Too many open orders right now, try again in a minute")
    pay_micro = payload.amount * 1_000_000 + secrets.choice(free) * 100
    ref = "ORD-" + secrets.token_hex(6).upper()
    doc = {
        "user_id": str(user["_id"]), "username": user["username"],
        "channel_id": ch_id, "channel_name": channel["name"],
        "amount": int(payload.amount), "currency": "usdt", "network": "TRC-20",
        "utr": ref, "pay_micro": pay_micro, "kind": "usdt_order",
        "note": None, "screenshot_url": None, "status": "awaiting",
        "reviewer_id": None, "reviewed_at": None, "review_note": None,
        "created_at": now, "expires_at": now + timedelta(minutes=USDT_ORDER_TTL_MIN),
    }
    res = await db.manual_payments.insert_one(doc)
    doc["_id"] = res.inserted_id
    return {**_public_manual_payment(doc), "address": channel["usdt_address"],
            "rate": USDT_INR_RATE, "bonus_percent": CRYPTO_RECHARGE_BONUS_PERCENT}


@api.get("/payments/manual/{payment_id}")
async def get_my_manual_payment(payment_id: str, user=Depends(get_current_user)):
    try:
        p = await db.manual_payments.find_one({"_id": ObjectId(payment_id), "user_id": str(user["_id"])})
    except Exception:
        p = None
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    return _public_manual_payment(p)


# ---------------------------------------------------------------------------
# NOWPayments — hosted crypto checkout integration
# ---------------------------------------------------------------------------
class NowPaymentsCreateIn(BaseModel):
    channel_id: str
    amount: int = Field(ge=1, le=10000000)
    pay_currency: Optional[str] = Field(default="usdttrc20", max_length=20)


@api.post("/payments/nowpayments/create")
async def nowpayments_create(payload: NowPaymentsCreateIn, request: Request, user=Depends(get_current_user)):
    try:
        channel = await db.payment_channels.find_one({"_id": ObjectId(payload.channel_id)})
    except Exception:
        channel = None
    if not channel or not channel.get("enabled"):
        raise HTTPException(status_code=404, detail="Channel not available")
    if channel.get("type") != "nowpayments":
        raise HTTPException(status_code=400, detail="This channel is not a NOWPayments channel")
    cfg = channel.get("gateway_config") or {}
    api_key = cfg.get("api_key")
    if not api_key:
        raise HTTPException(status_code=400,
                            detail="NOWPayments API key not configured by admin yet.")
    if payload.amount < channel.get("min_amount", 1) or payload.amount > channel.get("max_amount", 100000):
        raise HTTPException(status_code=400,
                            detail=f"Amount must be between ${channel.get('min_amount')} and ${channel.get('max_amount')}")

    doc = {
        "user_id": str(user["_id"]), "username": user["username"],
        "channel_id": str(channel["_id"]), "channel_name": channel["name"],
        "amount": int(payload.amount), "currency": "usdt", "utr": None,
        "note": "Created via NOWPayments", "screenshot_url": None,
        "status": "pending", "reviewer_id": None, "reviewed_at": None, "review_note": None,
        "gateway": "nowpayments", "created_at": datetime.now(timezone.utc),
    }
    res = await db.manual_payments.insert_one(doc)
    order_id = str(res.inserted_id)

    base_url = str(request.base_url).rstrip("/")
    body = {
        "price_amount": float(payload.amount), "price_currency": "usd",
        "pay_currency": payload.pay_currency, "order_id": order_id,
        "order_description": f"Loomix recharge for @{user['username']}",
        "ipn_callback_url": f"{base_url}/api/payments/nowpayments/ipn",
        "success_url": cfg.get("success_url") or f"{base_url}/wallet?tab=history",
        "cancel_url": cfg.get("cancel_url") or f"{base_url}/wallet?tab=recharge",
    }
    try:
        async with httpx.AsyncClient(timeout=20.0,
                                     headers={"x-api-key": api_key, "Content-Type": "application/json"}) as cli:
            r = await cli.post(f"{NOWPAYMENTS_BASE_URL}/invoice", json=body)
            if r.status_code not in (200, 201):
                await db.manual_payments.delete_one({"_id": res.inserted_id})
                raise HTTPException(status_code=502, detail=f"NOWPayments: {r.text[:240]}")
            data = r.json()
    except httpx.RequestError as e:
        await db.manual_payments.delete_one({"_id": res.inserted_id})
        raise HTTPException(status_code=502, detail=f"NOWPayments unreachable: {e}")

    invoice_url = data.get("invoice_url") or data.get("hosted_url")
    await db.manual_payments.update_one(
        {"_id": res.inserted_id},
        {"$set": {"nowpayments_invoice_id": data.get("id"), "nowpayments_url": invoice_url}},
    )
    return {"ok": True, "id": order_id, "invoice_url": invoice_url}


@api.post("/payments/nowpayments/ipn")
async def nowpayments_ipn(request: Request):
    """Webhook receiver for NOWPayments. Verifies HMAC-SHA512 against the IPN secret
    stored on the channel and credits the user with 2% crypto bonus on finished state.
    """
    import hashlib
    import hmac
    raw = await request.body()
    try:
        payload = json.loads(raw.decode())
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON")

    order_id = str(payload.get("order_id", ""))
    payment_id_np = payload.get("payment_id")
    payment_status = (payload.get("payment_status") or "").lower()

    try:
        pay = await db.manual_payments.find_one({"_id": ObjectId(order_id)})
    except Exception:
        pay = None
    if not pay:
        raise HTTPException(status_code=404, detail="Order not found")

    channel = None
    try:
        channel = await db.payment_channels.find_one({"_id": ObjectId(pay["channel_id"])})
    except Exception:
        pass
    ipn_secret = (channel or {}).get("gateway_config", {}).get("ipn_secret")
    sig = request.headers.get("x-nowpayments-sig") or ""
    if ipn_secret and sig:
        sorted_body = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
        expected = hmac.new(ipn_secret.encode(), sorted_body, hashlib.sha512).hexdigest()
        if not hmac.compare_digest(expected, sig):
            logger.warning("NOWPayments IPN signature mismatch for order %s", order_id)
            raise HTTPException(status_code=401, detail="Invalid signature")

    await db.manual_payments.update_one(
        {"_id": pay["_id"]},
        {"$set": {"nowpayments_status": payment_status,
                  "nowpayments_payment_id": payment_id_np,
                  "nowpayments_raw": payload}},
    )
    if payment_status in ("finished", "confirmed", "complete"):
        await _credit_approved_usdt(pay, {
            "gateway": "nowpayments", "nowpayments_payment_id": payment_id_np,
            "pay_currency": payload.get("pay_currency"),
            "actually_paid": payload.get("actually_paid"),
            "confirmed_at": datetime.now(timezone.utc).isoformat(),
        })
    return {"ok": True}


# --- Admin: payment channels CRUD ---
@api.get("/admin/payment-channels")
async def admin_list_channels(admin=Depends(get_admin_user)):
    cursor = db.payment_channels.find({}).sort("display_order", 1)
    items = [_public_channel(c, include_secrets=True) async for c in cursor]
    return {"channels": items}


@api.post("/admin/payment-channels")
async def admin_create_channel(payload: PaymentChannelIn, admin=Depends(get_admin_user)):
    doc = payload.model_dump()
    doc["created_at"] = datetime.now(timezone.utc)
    res = await db.payment_channels.insert_one(doc)
    doc["_id"] = res.inserted_id
    await _audit_log(admin, "channel_create", {"channel_id": str(res.inserted_id), "name": payload.name, "type": payload.type})
    return _public_channel(doc, include_secrets=True)


@api.put("/admin/payment-channels/{channel_id}")
async def admin_update_channel(channel_id: str, payload: PaymentChannelIn, admin=Depends(get_admin_user)):
    try:
        oid = ObjectId(channel_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Channel not found")
    res = await db.payment_channels.update_one({"_id": oid}, {"$set": payload.model_dump()})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Channel not found")
    c = await db.payment_channels.find_one({"_id": oid})
    await _audit_log(admin, "channel_update", {"channel_id": channel_id, "name": payload.name,
                                                "enabled": payload.enabled, "type": payload.type})
    return _public_channel(c, include_secrets=True)


@api.delete("/admin/payment-channels/{channel_id}")
async def admin_delete_channel(channel_id: str, admin=Depends(get_admin_user)):
    try:
        oid = ObjectId(channel_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Channel not found")
    await db.payment_channels.delete_one({"_id": oid})
    await _audit_log(admin, "channel_delete", {"channel_id": channel_id})
    return {"ok": True}


# --- Admin: review manual payments ---
@api.get("/admin/payments/manual")
async def admin_list_manual_payments(status: str = "pending", limit: int = 100, admin=Depends(get_admin_user)):
    q = {}
    if status and status != "all":
        q["status"] = status
    cursor = db.manual_payments.find(q).sort("created_at", -1).limit(max(1, min(500, limit)))
    items = [_public_manual_payment(p) async for p in cursor]
    counts = {}
    for st in ("pending", "approved", "rejected", "awaiting"):
        counts[st] = await db.manual_payments.count_documents({"status": st})
    return {"items": items, "counts": counts}


@api.get("/admin/payments/stuck")
async def admin_stuck_deposits(minutes: int = 30, admin=Depends(get_admin_user)):
    now = datetime.now(timezone.utc)
    q = {"status": "pending", "created_at": {"$lt": now - timedelta(minutes=max(1, minutes))}}
    count = await db.manual_payments.count_documents(q)
    items = [_public_manual_payment(p) async for p in db.manual_payments.find(q).sort("created_at", 1).limit(20)]
    unmatched = await db.usdt_incoming.count_documents(
        {"matched_payment_id": None, "created_at": {"$lt": now - timedelta(minutes=10)}})
    return {"count": count, "items": items, "unmatched_transfers": unmatched, "minutes": minutes}


@api.get("/admin/payments/unmatched-transfers")
async def admin_unmatched_transfers(admin=Depends(get_admin_user)):
    out = []
    async for t in db.usdt_incoming.find({"matched_payment_id": None}).sort("block_timestamp", -1).limit(50):
        out.append({"txid": t["txid"], "amount_usdt": t.get("amount_usdt"), "from": t.get("from"),
                    "channel_id": t.get("channel_id"),
                    "seen_at": t["created_at"].isoformat() if isinstance(t.get("created_at"), datetime) else None})
    return {"items": out}


async def _credit_recharge_approval(reviewer: dict, payment_id: str, note: str | None, ip: str | None) -> dict:
    """Shared logic for approving a manual recharge. Used by both admin and manager
    endpoints. If reviewer is a manager, the configured commission percent is
    credited to the manager's wallet as a separate ledger entry.
    Returns: {"ok": True, "bonus_credited": int, "commission_credited": int}
    """
    try:
        oid = ObjectId(payment_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Payment not found")
    p = await db.manual_payments.find_one({"_id": oid})
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    if p["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {p['status']}")
    try:
        uid = ObjectId(p["user_id"])
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user on payment")
    if p.get("currency") == "usdt":
        await _credit_approved_usdt(p, {"manual_review": True, "reviewer": reviewer["username"]}, source="Admin")
        await db.manual_payments.update_one({"_id": oid}, {"$set": {
            "reviewer_id": str(reviewer["_id"]), "reviewer_username": reviewer["username"], "review_note": note}})
        await _audit_log(reviewer, "recharge_approve", {"payment_id": payment_id, "amount": p["amount"],
                                                        "currency": "usdt", "user_id": p["user_id"]}, ip=ip)
        return {"ok": True, "bonus_credited": 0, "commission_credited": 0}
    await db.users.update_one({"_id": uid}, {"$inc": {"coins": int(p["amount"])}})
    await _on_deposit_credited(uid, int(p["amount"]))

    bonus_credited = await _maybe_first_deposit_bonus(uid, int(p["amount"]))
    deposited_user = await db.users.find_one({"_id": uid})

    commission_credited = 0  # replaced by monthly manager salary

    await db.manual_payments.update_one({"_id": oid}, {"$set": {
        "status": "approved",
        "reviewer_id": str(reviewer["_id"]),
        "reviewer_username": reviewer["username"],
        "reviewer_role": reviewer.get("role", "admin"),
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": note,
        "first_deposit_bonus_credited": bonus_credited,
        "manager_commission_credited": commission_credited,
    }})
    await create_notification(
        p["user_id"], "recharge_approved",
        f"Your ₹{p['amount']} recharge was approved!" + (f" Plus ₹{bonus_credited} first-deposit bonus 🎁" if bonus_credited else ""),
        {"amount": p["amount"], "channel": p.get("channel_name"), "utr": p.get("utr"), "bonus": bonus_credited},
    )
    if deposited_user and deposited_user.get("email"):
        asyncio.create_task(send_email(
            deposited_user["email"],
            "Your recharge is in 💰",
            f"₹{p['amount']} has been credited to your Loomix balance." + (f" Plus ₹{bonus_credited} first-deposit bonus." if bonus_credited else ""),
            _email_html(
                "Recharge approved 💰",
                f"Hey @{deposited_user.get('username')}, your <b>₹{p['amount']:,}</b> recharge has been credited to your balance." +
                (f"<br/><br/>🎁 <b>+₹{bonus_credited} first-deposit bonus</b> has also been added on top!" if bonus_credited else ""),
                "Play now",
                "/games",
            ),
        ))
    if deposited_user:
        try:
            await _award_qualified_referral(deposited_user, int(p["amount"]))
        except Exception:
            logger.exception("award qualified referral failed")
    await _audit_log(reviewer, "recharge_approve", {
        "payment_id": payment_id, "amount": p["amount"], "user_id": p["user_id"],
        "bonus": bonus_credited, "manager_commission": commission_credited,
    }, ip=ip)
    return {"ok": True, "bonus_credited": bonus_credited, "commission_credited": commission_credited}


@api.post("/admin/payments/manual/{payment_id}/approve")
async def admin_approve_manual_payment(payment_id: str, payload: ManualPaymentDecisionIn | None = None,
                                       request: Request = None,
                                       admin=Depends(get_admin_user)):
    note = payload.note if payload else None
    ip = request.client.host if request and request.client else None
    return await _credit_recharge_approval(admin, payment_id, note, ip)


@api.post("/admin/payments/manual/{payment_id}/reject")
async def admin_reject_manual_payment(payment_id: str, payload: ManualPaymentDecisionIn | None = None,
                                      admin=Depends(get_admin_user)):
    try:
        oid = ObjectId(payment_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Payment not found")
    p = await db.manual_payments.find_one({"_id": oid})
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    if p["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {p['status']}")
    note = payload.note if payload else None
    await db.manual_payments.update_one({"_id": oid}, {"$set": {
        "status": "rejected",
        "reviewer_id": str(admin["_id"]),
        "reviewer_username": admin["username"],
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": note,
    }})
    await _audit_log(admin, "recharge_reject", {"payment_id": payment_id, "amount": p["amount"],
                                                "user_id": p["user_id"], "note": note})
    await create_notification(
        p["user_id"], "recharge_rejected",
        f"Your ₹{p['amount']} recharge was rejected. Reason: {note or 'check UTR'}",
        {"amount": p["amount"], "channel": p.get("channel_name"), "utr": p.get("utr"), "note": note},
    )
    return {"ok": True}


# ---------------------------------------------------------------------------
# Production prep: audit log + optional admin IP allow-list
# ---------------------------------------------------------------------------
ADMIN_ALLOWED_IPS = {ip.strip() for ip in os.environ.get("ADMIN_ALLOWED_IPS", "").split(",") if ip.strip()}


async def _audit_log(actor: dict, action: str, target: dict | None, ip: str | None = None):
    try:
        await db.audit_logs.insert_one({
            "actor_id": str(actor["_id"]),
            "actor_username": actor.get("username"),
            "actor_role": actor.get("role", "user"),
            "action": action,
            "target": target or {},
            "ip": ip,
            "created_at": datetime.now(timezone.utc),
        })
    except Exception:
        logger.exception("audit log failed")


@app.middleware("http")
async def _admin_ip_guard(request: Request, call_next):
    """Optionally lock /api/admin/* to a list of allow-listed IPs."""
    if ADMIN_ALLOWED_IPS and request.url.path.startswith("/api/admin/"):
        # X-Forwarded-For first value, fallback client host
        fwd = request.headers.get("x-forwarded-for", "")
        ip = (fwd.split(",")[0].strip() if fwd else None) or (request.client.host if request.client else None)
        if ip and ip not in ADMIN_ALLOWED_IPS:
            return JSONResponse(status_code=403, content={"detail": "Admin access blocked from this IP"})
    return await call_next(request)


@api.get("/admin/audit-logs")
async def admin_audit_logs(limit: int = 100, action: str | None = None, actor: str | None = None,
                           admin=Depends(get_admin_user)):
    limit = max(1, min(500, limit))
    q: dict = {}
    if action:
        q["action"] = {"$regex": f"^{re.escape(action)}"}
    if actor:
        q["actor_username"] = {"$regex": f"^{re.escape(actor.lstrip('@'))}", "$options": "i"}
    cursor = db.audit_logs.find(q).sort("created_at", -1).limit(limit)
    out = []
    async for r in cursor:
        out.append({
            "id": str(r["_id"]),
            "actor_username": r.get("actor_username"),
            "actor_role": r.get("actor_role"),
            "action": r.get("action"),
            "target": r.get("target"),
            "ip": r.get("ip"),
            "created_at": r["created_at"].isoformat() if isinstance(r.get("created_at"), datetime) else r.get("created_at"),
        })
    return {"items": out}


# ---------------------------------------------------------------------------
# Withdrawals — mirror of manual recharge but reversed
# ---------------------------------------------------------------------------
WITHDRAW_MIN = int(os.environ.get("WITHDRAW_MIN", "100"))
WITHDRAW_MAX = int(os.environ.get("WITHDRAW_MAX", "100000"))


def _public_withdrawal(w: dict) -> dict:
    return {
        "id": str(w["_id"]),
        "user_id": w.get("user_id"),
        "username": w.get("username"),
        "amount": w.get("amount"),
        "currency": w.get("currency", "inr"),
        "method": w.get("method", "upi"),
        "upi_id": w.get("upi_id"),
        "bank_snapshot": w.get("bank_snapshot"),
        "usdt_address": w.get("usdt_address"),
        "account_name": w.get("account_name"),
        "note": w.get("note"),
        "status": w.get("status"),
        "review_note": w.get("review_note"),
        "paid_utr": w.get("paid_utr"),
        "created_at": w["created_at"].isoformat() if isinstance(w.get("created_at"), datetime) else w.get("created_at"),
        "reviewed_at": w["reviewed_at"].isoformat() if isinstance(w.get("reviewed_at"), datetime) else w.get("reviewed_at"),
    }


@api.get("/withdrawals/limits")
async def withdrawal_limits(user=Depends(get_current_user)):
    # USDT eligibility check
    usdt_paid = await db.manual_payments.count_documents({
        "user_id": str(user["_id"]),
        "status": "approved",
        "currency": "usdt",
    })
    progress = int(user.get("wager_progress", 0))
    required = int(user.get("withdraw_unlock_required", SIGNUP_BONUS_TURNOVER_REQUIRED))
    hedge_count = int(user.get("hedge_bet_count", 0))
    hedge_total = int(user.get("hedge_wager_total", 0))
    min_dep = int((await get_referral_program())["withdraw_min_deposit"])
    dep_total = int(user.get("deposit_total", 0))
    bp = _bonus_playthrough(user)
    unlocked = progress >= required and dep_total >= min_dep and bp["met"]
    return {
        "bonus_playthrough": bp,
        "deposit": {"required": min_dep, "total": dep_total, "met": dep_total >= min_dep},
        "min": WITHDRAW_MIN,
        "max": WITHDRAW_MAX,
        "usdt_enabled": usdt_paid > 0,
        "bank_accounts": user.get("bank_accounts") or [],
        # Wager turnover lock
        "wager": {
            "progress": progress,
            "required": required,
            "remaining": max(0, required - progress),
            "unlocked": unlocked,
            "hedge_bet_count": hedge_count,
            "hedge_wager_total": hedge_total,
            "hedge_notice": (
                f"⚠️ Hedge bets detected: {hedge_count} bets totalling ₹{hedge_total}. "
                "Betting both sides in the same period (e.g. Red+Green or Big+Small) does NOT count "
                "toward your withdrawal turnover — only single-side wagers count."
            ) if hedge_count > 0 else None,
        },
    }


# ---------------------------------------------------------------------------
# Bank accounts (saved profile for withdrawals)
# ---------------------------------------------------------------------------
class BankAccountIn(BaseModel):
    label: Optional[str] = Field(default=None, max_length=60)
    account_name: str = Field(min_length=2, max_length=120)
    account_number: Optional[str] = Field(default=None, max_length=40)
    ifsc: Optional[str] = Field(default=None, max_length=20)
    bank_name: Optional[str] = Field(default=None, max_length=80)
    upi_id: Optional[str] = Field(default=None, max_length=120)


# Validation patterns
_IFSC_RX  = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")           # SBIN0001234
_ACC_RX   = re.compile(r"^\d{9,18}$")                        # 9-18 digits (RBI guideline)
_UPI_RX   = re.compile(r"^[A-Za-z0-9.\-_]{2,256}@[A-Za-z]{2,64}$")
_NAME_RX  = re.compile(r"^[A-Za-z][A-Za-z\s.\-']{1,118}$")   # Must start with letter


@api.get("/account/bank-accounts")
async def list_bank_accounts(user=Depends(get_current_user)):
    return {"items": user.get("bank_accounts") or []}


@api.post("/account/bank-accounts")
async def add_bank_account(payload: BankAccountIn, user=Depends(get_current_user)):
    name = payload.account_name.strip()
    if not _NAME_RX.fullmatch(name):
        raise HTTPException(status_code=400, detail="Account holder name looks invalid — use real letters only, min 2 chars.")
    if " " not in name:
        raise HTTPException(status_code=400, detail="Please enter your FULL name (first + last).")

    acc_no = (payload.account_number or "").strip()
    ifsc = (payload.ifsc or "").strip().upper()
    upi = (payload.upi_id or "").strip().lower()

    if not acc_no and not upi:
        raise HTTPException(status_code=400, detail="Provide either Bank Account + IFSC, or a UPI ID.")

    # Bank validation
    if acc_no:
        if not _ACC_RX.fullmatch(acc_no):
            raise HTTPException(status_code=400, detail="Account number must be 9-18 digits, numbers only.")
        if not ifsc:
            raise HTTPException(status_code=400, detail="IFSC is required when bank account number is provided.")
        if not _IFSC_RX.fullmatch(ifsc):
            raise HTTPException(status_code=400, detail="Invalid IFSC. Format: ABCD0123456 (4 letters, 0, 6 alphanumeric).")

    # UPI validation
    if upi and not _UPI_RX.fullmatch(upi):
        raise HTTPException(status_code=400, detail="Invalid UPI ID. Format: yourname@bankhandle (e.g. raj@okhdfcbank).")

    entry = {
        "id": secrets.token_hex(8),
        "label": payload.label or (payload.bank_name or "Bank account"),
        "account_name": name,
        "account_number": acc_no or None,
        "ifsc": ifsc or None,
        "bank_name": (payload.bank_name or "").strip() or None,
        "upi_id": upi or None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.users.update_one({"_id": user["_id"]}, {"$push": {"bank_accounts": entry}})
    return {"ok": True, "account": entry}


@api.delete("/account/bank-accounts/{acc_id}")
async def delete_bank_account(acc_id: str, user=Depends(get_current_user)):
    await db.users.update_one({"_id": user["_id"]}, {"$pull": {"bank_accounts": {"id": acc_id}}})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Profile changes
# ---------------------------------------------------------------------------
class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=4, max_length=200)
    new_password: str = Field(min_length=6, max_length=200)


@api.post("/account/change-password")
async def change_password(payload: ChangePasswordIn, user=Depends(get_current_user)):
    if not verify_password(payload.current_password, user["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    new_hash = hash_password(payload.new_password)
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"password_hash": new_hash}})
    return {"ok": True}


class ChangeUsernameIn(BaseModel):
    new_username: str = Field(min_length=3, max_length=24)


@api.post("/account/change-username")
async def change_username(payload: ChangeUsernameIn, user=Depends(get_current_user)):
    new = payload.new_username.strip()
    new_lower = new.lower()
    if new_lower == user.get("username_lower"):
        return {"ok": True, "username": user["username"]}
    if not re.match(r"^[a-zA-Z0-9_]{3,24}$", new):
        raise HTTPException(status_code=400, detail="Username must be 3-24 letters / numbers / underscores")
    if await db.users.find_one({"username_lower": new_lower, "_id": {"$ne": user["_id"]}}):
        raise HTTPException(status_code=400, detail="Username already taken")
    await db.users.update_one({"_id": user["_id"]}, {"$set": {"username": new, "username_lower": new_lower}})
    return {"ok": True, "username": new}


@api.post("/withdrawals/submit")
async def submit_withdrawal(payload: WithdrawalIn, user=Depends(get_current_user)):
    method = (payload.method or "upi").lower()
    currency = (payload.currency or "inr").lower()
    if currency not in ("inr", "usdt"):
        raise HTTPException(status_code=400, detail="currency must be inr or usdt")
    if payload.amount < WITHDRAW_MIN or payload.amount > WITHDRAW_MAX:
        raise HTTPException(status_code=400, detail=f"Amount must be between ₹{WITHDRAW_MIN} and ₹{WITHDRAW_MAX}")
    if user.get("coins", 0) < payload.amount:
        raise HTTPException(status_code=400, detail="Not enough coins")

    # Validate account holder name and method-specific destination
    name = (payload.account_name or "").strip() if hasattr(payload, "account_name") else ""
    if name and (not _NAME_RX.fullmatch(name) or " " not in name):
        raise HTTPException(status_code=400, detail="Account holder name looks invalid — use real letters and full name.")
    if method == "upi":
        upi = (payload.upi_id or "").strip().lower()
        if not upi or not _UPI_RX.fullmatch(upi):
            raise HTTPException(status_code=400, detail="Invalid UPI ID. Format: yourname@bankhandle (e.g. raj@okhdfcbank).")
    elif method == "bank":
        acc = (getattr(payload, "account_number", "") or "").strip()
        ifsc = (getattr(payload, "ifsc", "") or "").strip().upper()
        if not _ACC_RX.fullmatch(acc):
            raise HTTPException(status_code=400, detail="Account number must be 9-18 digits only.")
        if not _IFSC_RX.fullmatch(ifsc):
            raise HTTPException(status_code=400, detail="Invalid IFSC. Format: ABCD0123456 (4 letters + 0 + 6 alphanumeric).")

    # Wager turnover lock — signup bonus must be wagered 2× before any withdrawal.
    min_dep = int((await get_referral_program())["withdraw_min_deposit"])
    if not user.get("is_demo") and int(user.get("deposit_total", 0)) < min_dep:
        raise HTTPException(status_code=400, detail=(
            f"Make at least ₹{min_dep} in total recharges before your first withdrawal "
            f"(you have ₹{int(user.get('deposit_total', 0))})."))
    bp = _bonus_playthrough(user)
    if not bp["met"]:
        raise HTTPException(status_code=400, detail=(
            f"Bonus play-through {bp['pct']}% complete. Keep playing to unlock withdrawals — "
            "higher-margin games (Color Red/Green, digits) clear it fastest."))
    # Hedge bets (Red+Green / Big+Small / Heads+Tails in same period) do NOT count.
    progress = int(user.get("wager_progress", 0))
    required = int(user.get("withdraw_unlock_required", SIGNUP_BONUS_TURNOVER_REQUIRED))
    if not user.get("is_demo") and required > 0 and progress < required:
        remaining = required - progress
        hedge_count = int(user.get("hedge_bet_count", 0))
        suffix = ""
        if hedge_count > 0:
            suffix = (
                f" Note: you placed {hedge_count} hedge bet(s) (both sides of the same period) — "
                "those bets don't count toward turnover. Bet only one side per period."
            )
        raise HTTPException(
            status_code=400,
            detail=f"Wager turnover incomplete. Wagered ₹{progress} of ₹{required} required (₹{remaining} to go).{suffix}",
        )

    # USDT withdrawal gate: user must have ever made an approved USDT deposit
    if currency == "usdt":
        if not payload.usdt_address:
            raise HTTPException(status_code=400, detail="USDT TRC-20 address required")
        usdt_paid = await db.manual_payments.count_documents({
            "user_id": str(user["_id"]),
            "status": "approved",
            "currency": "usdt",
        })
        if usdt_paid == 0 and not user.get("is_demo"):
            raise HTTPException(
                status_code=400,
                detail="USDT withdrawals are enabled only after you've made a USDT recharge. Recharge with USDT first.",
            )

    # Resolve target — UPI / Bank / USDT
    bank_snapshot = None
    upi_id_final = None
    if method == "bank":
        if not payload.bank_account_id:
            raise HTTPException(status_code=400, detail="bank_account_id required for bank withdrawal")
        accounts = user.get("bank_accounts") or []
        match = next((a for a in accounts if str(a.get("id")) == payload.bank_account_id), None)
        if not match:
            raise HTTPException(status_code=400, detail="Bank account not found on profile")
        bank_snapshot = {k: match.get(k) for k in ("account_name", "account_number", "ifsc", "bank_name", "upi_id")}
    elif method == "upi":
        if not payload.upi_id:
            raise HTTPException(status_code=400, detail="upi_id required for UPI withdrawal")
        upi_id_final = payload.upi_id.strip()
    elif method == "usdt":
        currency = "usdt"

    # Escrow debit
    await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": -int(payload.amount)}})
    is_demo = bool(user.get("is_demo"))
    doc = {
        "user_id": str(user["_id"]),
        "username": user["username"],
        "amount": int(payload.amount),
        "currency": currency,
        "method": method,
        "upi_id": upi_id_final,
        "bank_snapshot": bank_snapshot,
        "usdt_address": payload.usdt_address,
        "account_name": payload.account_name.strip(),
        "note": payload.note,
        "is_demo": is_demo,
        "status": "approved" if is_demo else "pending",
        "reviewer_id": "system-demo" if is_demo else None,
        "reviewer_username": "auto-demo" if is_demo else None,
        "reviewed_at": datetime.now(timezone.utc) if is_demo else None,
        "review_note": "Demo account — auto-completed, excluded from real payouts" if is_demo else None,
        "paid_utr": None,
        "created_at": datetime.now(timezone.utc),
    }
    res = await db.withdrawals.insert_one(doc)
    return {"ok": True, "id": str(res.inserted_id), "status": doc["status"]}


@api.get("/withdrawals/mine")
async def my_withdrawals(user=Depends(get_current_user)):
    cursor = db.withdrawals.find({"user_id": str(user["_id"])}).sort("created_at", -1).limit(50)
    items = [_public_withdrawal(w) async for w in cursor]
    return {"items": items}


@api.get("/admin/withdrawals")
async def admin_list_withdrawals(status: str = "pending", limit: int = 100, admin=Depends(get_admin_user)):
    q = {}
    if status and status != "all":
        q["status"] = status
    cursor = db.withdrawals.find(q).sort("created_at", -1).limit(max(1, min(500, limit)))
    items = [_public_withdrawal(w) async for w in cursor]
    counts = {}
    for st in ("pending", "approved", "rejected"):
        counts[st] = await db.withdrawals.count_documents({"status": st})
    return {"items": items, "counts": counts}


@api.post("/admin/withdrawals/{withdrawal_id}/approve")
async def admin_approve_withdrawal(withdrawal_id: str, payload: WithdrawalDecisionIn | None = None,
                                   request: Request = None, admin=Depends(get_admin_user)):
    try:
        oid = ObjectId(withdrawal_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")
    w = await db.withdrawals.find_one({"_id": oid})
    if not w:
        raise HTTPException(status_code=404, detail="Not found")
    if w["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {w['status']}")
    await db.withdrawals.update_one({"_id": oid}, {"$set": {
        "status": "approved",
        "reviewer_id": str(admin["_id"]),
        "reviewer_username": admin["username"],
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": (payload.note if payload else None),
        "paid_utr": (payload.paid_utr if payload else None),
    }})
    await create_notification(
        w["user_id"], "withdrawal_approved",
        f"Your ₹{w['amount']} withdrawal was paid! UTR: {(payload.paid_utr if payload else '—')}",
        {"amount": w["amount"], "upi_id": w["upi_id"]},
    )
    # Email
    try:
        target_user = await db.users.find_one({"_id": ObjectId(w["user_id"])})
        if target_user and target_user.get("email"):
            utr = (payload.paid_utr if payload else None) or "—"
            asyncio.create_task(send_email(
                target_user["email"],
                "Your withdrawal was paid 💸",
                f"Your ₹{w['amount']} withdrawal to {w['upi_id']} has been paid. UTR: {utr}",
                _email_html(
                    "Withdrawal paid 💸",
                    f"Hey @{target_user.get('username')}, your <b>₹{w['amount']:,}</b> withdrawal to <code style=\"background:#1f1f29;padding:2px 6px;border-radius:4px;\">{w['upi_id']}</code> has been paid.<br/><br/>UTR: <b>{utr}</b>",
                ),
            ))
    except Exception:
        logger.exception("withdrawal email failed")
    await _audit_log(admin, "withdrawal_approve", {"withdrawal_id": withdrawal_id, "amount": w["amount"], "user_id": w["user_id"]},
                     ip=(request.client.host if request and request.client else None))
    return {"ok": True}


@api.post("/admin/withdrawals/{withdrawal_id}/reject")
async def admin_reject_withdrawal(withdrawal_id: str, payload: WithdrawalDecisionIn | None = None,
                                  request: Request = None, admin=Depends(get_admin_user)):
    try:
        oid = ObjectId(withdrawal_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")
    w = await db.withdrawals.find_one({"_id": oid})
    if not w:
        raise HTTPException(status_code=404, detail="Not found")
    if w["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {w['status']}")
    # Refund coins to user
    try:
        uid = ObjectId(w["user_id"])
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user on withdrawal")
    await db.users.update_one({"_id": uid}, {"$inc": {"coins": int(w["amount"])}})
    await db.withdrawals.update_one({"_id": oid}, {"$set": {
        "status": "rejected",
        "reviewer_id": str(admin["_id"]),
        "reviewer_username": admin["username"],
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": (payload.note if payload else None),
    }})
    await create_notification(
        w["user_id"], "withdrawal_rejected",
        f"Your ₹{w['amount']} withdrawal was rejected. Coins refunded.",
        {"amount": w["amount"], "note": (payload.note if payload else None)},
    )
    await _audit_log(admin, "withdrawal_reject", {"withdrawal_id": withdrawal_id, "amount": w["amount"], "user_id": w["user_id"]},
                     ip=(request.client.host if request and request.client else None))
    return {"ok": True}


# ---------------------------------------------------------------------------
# Spin & Win wheel
# ---------------------------------------------------------------------------
QUALIFIED_DEPOSIT_MIN = int(os.environ.get("QUALIFIED_DEPOSIT_MIN", "100"))
JACKPOT_QUALIFIED_THRESHOLD = int(os.environ.get("JACKPOT_QUALIFIED_THRESHOLD", "3"))

# Wheel segments shown to the user. Order matters — frontend uses these as a fixed list.
# Each entry: (label, value_rs, kind)
SPIN_SEGMENTS = [
    {"label": "₹1", "value": 1, "kind": "small"},
    {"label": "₹495", "value": 495, "kind": "near"},
    {"label": "₹3", "value": 3, "kind": "small"},
    {"label": "₹500", "value": 500, "kind": "jackpot"},
    {"label": "₹5", "value": 5, "kind": "small"},
    {"label": "₹498", "value": 498, "kind": "near"},
    {"label": "₹8", "value": 8, "kind": "small"},
    {"label": "₹15", "value": 15, "kind": "small"},
    {"label": "₹490", "value": 490, "kind": "near"},
    {"label": "₹12", "value": 12, "kind": "small"},
]


SPIN_ODDS = {"jackpot": 0.01, "near": 0.02}  # rest = small; jackpot only once unlocked


def _choose_spin_segment(jackpot_unlocked: bool) -> int:
    """Published odds: 1% ₹500 (unlocked only), 2% ₹490–498, otherwise ₹1–₹15."""
    by_kind = {k: [i for i, s in enumerate(SPIN_SEGMENTS) if s["kind"] == k] for k in ("small", "near", "jackpot")}
    r = _rng.random()
    if r < SPIN_ODDS["jackpot"]:
        return _rng.choice(by_kind["jackpot" if jackpot_unlocked else "small"])
    if r < SPIN_ODDS["jackpot"] + SPIN_ODDS["near"]:
        return _rng.choice(by_kind["near"])
    return _rng.choice(by_kind["small"])


async def _ensure_spin_state(user: dict) -> dict:
    """Return current spin state, refreshing the daily free-spin counter if a new IST day."""
    today = _date_key()
    last = user.get("spin_last_day")
    if last != today:
        # 1 free spin per day + extra spins from VIP tier
        tier = _compute_vip_tier(int(user.get("total_wagered", 0)))
        free_today = 1 + int(tier["perks"].get("spin_extra_per_day", 0))
        await db.users.update_one({"_id": user["_id"]}, {"$set": {
            "spin_free_remaining_today": free_today,
            "spin_last_day": today,
        }})
        user["spin_free_remaining_today"] = free_today
        user["spin_last_day"] = today
    return user


def _spin_status_payload(user: dict) -> dict:
    qualified = int(user.get("qualified_referrals_count", 0))
    return {
        "free_spins_today": int(user.get("spin_free_remaining_today", 0)),
        "bonus_spins": int(user.get("bonus_spins", 0)),
        "qualified_referrals": qualified,
        "jackpot_threshold": JACKPOT_QUALIFIED_THRESHOLD,
        "jackpot_unlocked": qualified >= JACKPOT_QUALIFIED_THRESHOLD,
        "qualified_deposit_min": QUALIFIED_DEPOSIT_MIN,
        "segments": SPIN_SEGMENTS,
        "odds": {"jackpot_pct": SPIN_ODDS["jackpot"] * 100 if qualified >= JACKPOT_QUALIFIED_THRESHOLD else 0,
                 "near_pct": SPIN_ODDS["near"] * 100},
    }


@api.get("/spin/status")
async def spin_status(user=Depends(get_current_user)):
    user = await _ensure_spin_state(user)
    return _spin_status_payload(user)


@api.post("/spin/spin")
async def spin_now(user=Depends(get_current_user)):
    user = await _ensure_spin_state(user)
    free = int(user.get("spin_free_remaining_today", 0))
    bonus = int(user.get("bonus_spins", 0))
    if free <= 0 and bonus <= 0:
        raise HTTPException(status_code=400, detail="No spins left. Refer friends to earn more!")
    # Spend one spin (prefer the free daily one first)
    if free > 0:
        await db.users.update_one({"_id": user["_id"]}, {"$inc": {"spin_free_remaining_today": -1}})
    else:
        await db.users.update_one({"_id": user["_id"]}, {"$inc": {"bonus_spins": -1}})

    qualified = int(user.get("qualified_referrals_count", 0))
    jackpot_unlocked = qualified >= JACKPOT_QUALIFIED_THRESHOLD
    idx = _choose_spin_segment(jackpot_unlocked)
    seg = SPIN_SEGMENTS[idx]
    # Credit — bonus wagering rule applies (must be turned over 1× before withdrawal)
    await _credit_bonus_with_turnover(user["_id"], int(seg["value"]))
    # Log
    await db.spin_log.insert_one({
        "user_id": str(user["_id"]),
        "username": user["username"],
        "segment_index": idx,
        "amount": int(seg["value"]),
        "kind": seg["kind"],
        "jackpot_unlocked": jackpot_unlocked,
        "created_at": datetime.now(timezone.utc),
    })
    user_after = await db.users.find_one({"_id": user["_id"]})
    return {
        "ok": True,
        "segment_index": idx,
        "prize": seg,
        "balance": user_after.get("coins", 0),
        "status": _spin_status_payload(user_after),
    }


@api.get("/spin/history")
async def spin_history(limit: int = 20, user=Depends(get_current_user)):
    limit = max(1, min(50, limit))
    cursor = db.spin_log.find({"user_id": str(user["_id"])}).sort("created_at", -1).limit(limit)
    items = []
    async for r in cursor:
        items.append({
            "amount": r["amount"],
            "kind": r.get("kind"),
            "created_at": r["created_at"].isoformat() if isinstance(r.get("created_at"), datetime) else r.get("created_at"),
        })
    return {"items": items}


async def _award_qualified_referral(deposited_user: dict, deposit_amount: int) -> None:
    """When a user makes their first deposit >= QUALIFIED_DEPOSIT_MIN, reward their L1 referrer with +1 spin + qualified count."""
    if deposit_amount < QUALIFIED_DEPOSIT_MIN:
        return
    if deposited_user.get("first_qualified_deposit_done"):
        return
    referrer_id = deposited_user.get("referred_by_user_id")
    if not referrer_id:
        # still mark to prevent double-counting in case they add a referrer later
        await db.users.update_one({"_id": deposited_user["_id"]}, {"$set": {"first_qualified_deposit_done": True}})
        return
    try:
        rid = ObjectId(referrer_id)
    except Exception:
        return
    await db.users.update_one({"_id": rid}, {"$inc": {
        "bonus_spins": 1,
        "qualified_referrals_count": 1,
    }})
    await db.users.update_one({"_id": deposited_user["_id"]}, {"$set": {"first_qualified_deposit_done": True}})
    await create_notification(
        referrer_id, "qualified_referral",
        f"@{deposited_user['username']} made their first deposit! You earned +1 spin. Refer {JACKPOT_QUALIFIED_THRESHOLD} qualified friends to unlock the ₹500 jackpot!",
        {"new_user": deposited_user["username"], "amount": deposit_amount},
    )


# ---------------------------------------------------------------------------
# First-deposit bonus auto-revoke (30 days)
# ---------------------------------------------------------------------------
async def _expire_unused_first_deposit_bonuses():
    """Background: every hour, expire bonus eligibility for users past 30 days."""
    while True:
        try:
            now = datetime.now(timezone.utc)
            await db.users.update_many(
                {
                    "first_deposit_bonus_received": {"$ne": True},
                    "first_deposit_bonus_expired": {"$ne": True},
                    "first_deposit_bonus_expires_at": {"$lte": now},
                },
                {"$set": {"first_deposit_bonus_expired": True}},
            )
            await asyncio.sleep(3600)
        except Exception:
            logger.exception("Expire-bonus scheduler error")
            await asyncio.sleep(120)


# ---------------------------------------------------------------------------
# VIP / Level system
# Tiers triggered by total_wagered (sum across quickplay + lottery).
# ---------------------------------------------------------------------------
VIP_TIERS = [
    # VIP is STATUS ONLY — no cash-costing perks. Every multiplier is 1.0 and every
    # extra-spin/win-bonus is 0. Higher tiers give badge colour + withdraw_priority.
    {"level": 0, "name": "Bronze",   "min_wagered": 0,        "perks": {"daily_bonus_multiplier": 1.0, "spin_extra_per_day": 0, "withdraw_priority": False, "win_bonus_pct": 0, "badge_color": "#a16207"}},
    {"level": 1, "name": "Silver",   "min_wagered": 1000,     "perks": {"daily_bonus_multiplier": 1.0, "spin_extra_per_day": 0, "withdraw_priority": False, "win_bonus_pct": 0, "badge_color": "#94a3b8"}},
    {"level": 2, "name": "Gold",     "min_wagered": 5000,     "perks": {"daily_bonus_multiplier": 1.0, "spin_extra_per_day": 0, "withdraw_priority": False, "win_bonus_pct": 0, "badge_color": "#eab308"}},
    {"level": 3, "name": "Platinum", "min_wagered": 25000,    "perks": {"daily_bonus_multiplier": 1.0, "spin_extra_per_day": 0, "withdraw_priority": True,  "win_bonus_pct": 0, "badge_color": "#60a5fa"}},
    {"level": 4, "name": "Diamond",  "min_wagered": 100000,   "perks": {"daily_bonus_multiplier": 1.0, "spin_extra_per_day": 0, "withdraw_priority": True,  "win_bonus_pct": 0, "badge_color": "#22d3ee"}},
]

# VIP tiers now reset DAILY at midnight IST (resets `daily_wagered` to 0).
# `min_wagered` above is now interpreted as **daily** wager requirement.


def _today_ist_str() -> str:
    """Return today's date in IST as 'YYYY-MM-DD'. Used to detect midnight rollover."""
    return datetime.now(timezone.utc).astimezone(IST).strftime("%Y-%m-%d")


def _daily_wagered_of(user: dict) -> int:
    """Return user's daily wagered, lazy-resetting if their record is from yesterday."""
    today = _today_ist_str()
    if user.get("daily_wagered_date") != today:
        return 0
    return int(user.get("daily_wagered", 0))


def _compute_vip_tier(total_wagered: int) -> dict:
    """Return the highest tier achieved by daily wager (param name kept for backward compat)."""
    tier = VIP_TIERS[0]
    for t in VIP_TIERS:
        if total_wagered >= t["min_wagered"]:
            tier = t
    return tier


def _vip_status_for(user: dict) -> dict:
    daily = _daily_wagered_of(user)
    lifetime = int(user.get("total_wagered", 0))
    current = _compute_vip_tier(daily)
    next_tier = None
    for t in VIP_TIERS:
        if t["min_wagered"] > daily:
            next_tier = t
            break
    progress = None
    if next_tier:
        span = next_tier["min_wagered"] - current["min_wagered"] or 1
        done = daily - current["min_wagered"]
        progress = max(0.0, min(1.0, done / span))
    # Seconds until midnight IST (when daily wager resets)
    now_ist = datetime.now(timezone.utc).astimezone(IST)
    midnight = (now_ist + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    seconds_to_reset = int((midnight - now_ist).total_seconds())
    return {
        "daily_wagered": daily,
        "total_wagered": lifetime,            # kept for backward compat
        "lifetime_wagered": lifetime,
        "current": current,
        "next": next_tier,
        "progress": progress,
        "to_next": (next_tier["min_wagered"] - daily) if next_tier else 0,
        "tiers": VIP_TIERS,
        "resets_in_seconds": seconds_to_reset,
        "resets_at_ist": midnight.strftime("%H:%M IST"),
    }


@api.get("/admin/wager-points")
async def admin_wager_points(
    sort: str = "daily",            # daily | lifetime | hedge | progress
    limit: int = 100,
    q: Optional[str] = None,
    admin=Depends(get_admin_user),
):
    """Admin-only · per-user wager scoreboard with daily reset, hedge-bet count,
    and signup-bonus turnover-lock progress.
    """
    sort_key = {
        "daily":    [("daily_wagered", -1)],
        "lifetime": [("total_wagered", -1)],
        "hedge":    [("hedge_bet_count", -1), ("hedge_wager_total", -1)],
        "progress": [("wager_progress", -1)],
    }.get(sort, [("daily_wagered", -1)])
    query: Dict[str, Any] = {"role": {"$ne": "bot"}}
    if q:
        rx = {"$regex": q.strip(), "$options": "i"}
        query["$or"] = [{"email": rx}, {"username": rx}]
    today = _today_ist_str()
    cursor = db.users.find(query).sort(sort_key).limit(max(1, min(500, limit)))
    rows = []
    async for u in cursor:
        # Lazy daily reset (read-only — surface 0 if stale)
        daily = int(u.get("daily_wagered", 0)) if u.get("daily_wagered_date") == today else 0
        lifetime = int(u.get("total_wagered", 0))
        tier = _compute_vip_tier(daily)
        rows.append({
            "user_id": str(u.get("_id")),
            "username": u.get("username"),
            "email": u.get("email"),
            "coins": int(u.get("coins", 0)),
            "daily_wagered": daily,
            "lifetime_wagered": lifetime,
            "hedge_bet_count": int(u.get("hedge_bet_count", 0)),
            "hedge_wager_total": int(u.get("hedge_wager_total", 0)),
            "wager_progress": int(u.get("wager_progress", 0)),
            "withdraw_unlock_required": int(u.get("withdraw_unlock_required", SIGNUP_BONUS_TURNOVER_REQUIRED)),
            "withdraw_unlocked": int(u.get("wager_progress", 0)) >= int(u.get("withdraw_unlock_required", SIGNUP_BONUS_TURNOVER_REQUIRED)),
            "vip_tier": tier["name"],
            "vip_level": tier["level"],
            "vip_win_bonus_pct": tier["perks"].get("win_bonus_pct", 0),
            "banned": bool(u.get("banned")),
            "flagged": bool(u.get("flagged")),
            "created_at": u.get("created_at"),
        })
    return {
        "rows": rows,
        "today_ist": today,
        "signup_bonus_turnover_required": SIGNUP_BONUS_TURNOVER_REQUIRED,
        "starter_coins": STARTER_COINS,
        "vip_tiers": VIP_TIERS,
    }


class AdminWagerOverrideIn(BaseModel):
    set_progress: Optional[int] = None
    set_required: Optional[int] = None
    reset_hedge: bool = False
    reason: Optional[str] = None


@api.post("/admin/wager-points/{user_id}/override")
async def admin_wager_override(user_id: str, payload: AdminWagerOverrideIn,
                                admin=Depends(get_admin_user), request: Request = None):
    try:
        uid = ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Bad user_id")
    set_doc: Dict[str, Any] = {}
    if payload.set_progress is not None:
        set_doc["wager_progress"] = max(0, int(payload.set_progress))
    if payload.set_required is not None:
        set_doc["withdraw_unlock_required"] = max(0, int(payload.set_required))
    if payload.reset_hedge:
        set_doc["hedge_bet_count"] = 0
        set_doc["hedge_wager_total"] = 0
    if not set_doc:
        raise HTTPException(status_code=400, detail="No changes specified")
    await db.users.update_one({"_id": uid}, {"$set": set_doc})
    await _audit_log(admin, "admin_wager_override", {"user_id": user_id, **set_doc, "reason": payload.reason},
                     ip=(request.client.host if request and request.client else None))
    return {"ok": True, "applied": set_doc}


@api.get("/vip/status")
async def vip_status(user=Depends(get_current_user)):
    return _vip_status_for(user)


@api.get("/vip/tiers")
async def vip_tiers_public():
    return {"tiers": VIP_TIERS}


# Hook VIP into lottery wager tracking (quickplay already updates total_wagered)
# Scaling tier-up rewards: Bronze stays 0, Silver ₹50, Gold ₹200, Platinum ₹500,
# Diamond ₹1000, plus ₹2500 if ever a 5th tier is added.
TIER_UP_REWARDS = {0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0}  # Tier ups grant status only — no cash reward


# Withdrawal turnover lock — signup bonus must be wagered 2× before any withdrawal.
SIGNUP_BONUS_TURNOVER_MULT = 2
SIGNUP_BONUS_TURNOVER_REQUIRED = STARTER_COINS * SIGNUP_BONUS_TURNOVER_MULT  # ₹2000 default


def _opposite_picks(game: str, pick: Any) -> List[Any]:
    """Return picks that are "opposite" to the given one (for hedge-bet detection).
    A hedge bet is when a user bets on logically-opposite sides in the same period
    to artificially inflate wager turnover. Common cases:
      - color: Red ↔ Green (and Violet bridges both — so any 2 of the 3 colors)
      - size:  Big ↔ Small
      - coin:  Heads ↔ Tails
      - oddeven: Odd ↔ Even
    Returns [] when game has no opposite (e.g. specific number picks).
    """
    if pick is None:
        return []
    if not isinstance(pick, str):
        return []
    s = pick.strip().lower()
    if game == "color":
        # Any combo of distinct colors covers >50% of outcomes — count as hedge
        all_colors = {"red", "green", "violet"}
        if s in all_colors:
            return list(all_colors - {s})
    if game in ("size", "bigsmall", "big_small"):
        return [{"big": "small", "small": "big"}.get(s)] if s in ("big", "small") else []
    if game == "coin":
        return [{"heads": "tails", "tails": "heads"}.get(s)] if s in ("heads", "tails") else []
    if game in ("oddeven", "odd_even"):
        return [{"odd": "even", "even": "odd"}.get(s)] if s in ("odd", "even") else []
    return []


async def _record_wager(user_id: str, amount: int, *, game: Optional[str] = None,
                        pick: Optional[Any] = None, period_id: Optional[str] = None) -> None:
    """Increment wager counters. Implements:
      - Lazy DAILY reset (resets `daily_wagered` to 0 at midnight IST per user-read)
      - Hedge-bet detection: if user bets opposite side in same period (Red+Green,
        Big+Small, Heads+Tails, etc.), the bet is marked as a hedge bet and counts
        ZERO toward `wager_progress` (signup-bonus turnover requirement). Also
        increments `hedge_bet_count`. Daily/lifetime wager are still incremented
        so VIP tier still climbs — the penalty is on withdrawal turnover only.
      - `wager_progress` tracks NON-HEDGE wager for unlocking withdrawals.
    """
    try:
        uid = ObjectId(user_id) if isinstance(user_id, str) else user_id
    except Exception:
        return
    before = await db.users.find_one({"_id": uid})
    if not before:
        return

    amount = int(amount)
    today = _today_ist_str()
    prev_daily = _daily_wagered_of(before)            # auto-resets if date changed
    new_daily = prev_daily + amount
    prev_tier = _compute_vip_tier(prev_daily)
    new_tier = _compute_vip_tier(new_daily)

    # ---- Hedge-bet detection -------------------------------------------------
    is_hedge = False
    if period_id and game and pick is not None:
        try:
            opposites = _opposite_picks(game, pick)
            if opposites:
                hedge = await db.lottery_bets.find_one({
                    "user_id": str(uid),
                    "period_id": period_id,
                    "pick": {"$in": opposites},
                    "is_bot": {"$ne": True},
                })
                if hedge:
                    is_hedge = True
        except Exception:
            logger.exception("hedge detection failed")

    # ---- Build the $inc / $set -----------------------------------------------
    inc_fields: Dict[str, int] = {
        "bets_played": 1,
        "total_wagered": amount,
    }
    # Daily wager — reset if rolled over
    set_fields: Dict[str, Any] = {"daily_wagered_date": today}
    if before.get("daily_wagered_date") != today:
        set_fields["daily_wagered"] = amount      # reset + this bet
    else:
        inc_fields["daily_wagered"] = amount

    if is_hedge:
        inc_fields["hedge_bet_count"] = 1
        inc_fields["hedge_wager_total"] = amount
    else:
        inc_fields["wager_progress"] = amount    # counts toward unlock turnover

    update_doc: Dict[str, Any] = {"$inc": inc_fields, "$set": set_fields}
    await db.users.update_one({"_id": uid}, update_doc)

    # ---- VIP tier-up reward (daily basis) ------------------------------------
    if new_tier["level"] > prev_tier["level"]:
        # Daily tier-ups can repeat across days — store claimed dates per level
        claimed_list = list(before.get("vip_tier_rewards_claimed") or [])
        reward = 0
        for lvl in range(prev_tier["level"] + 1, new_tier["level"] + 1):
            key = f"{today}:{lvl}"
            if key in claimed_list:
                continue
            reward += int(TIER_UP_REWARDS.get(lvl, 0))
            claimed_list.append(key)
        # Keep only last 60 keys to avoid unbounded growth
        claimed_list = claimed_list[-60:]
        if reward > 0:
            await _credit_bonus_with_turnover(uid, reward,
                extra_set={"vip_tier_rewards_claimed": claimed_list})
        else:
            await db.users.update_one(
                {"_id": uid},
                {"$set": {"vip_tier_rewards_claimed": claimed_list}},
            )
        msg_suffix = f" +₹{reward} bonus credited!" if reward > 0 else ""
        await create_notification(
            str(uid), "vip_tier_upgrade",
            f"🎉 Tier up! You're now {new_tier['name']} VIP today. Wager more before midnight IST to keep it.{msg_suffix}",
            {"new_tier": new_tier["name"], "level": new_tier["level"], "reward": reward, "daily_wagered": new_daily},
        )
        # Broadcast SSE so the user's open tabs can show full-screen confetti
        broadcast("vip_tier_up", {
            "user_id": str(uid),
            "tier_name": new_tier["name"],
            "tier_level": new_tier["level"],
            "badge_color": new_tier["perks"]["badge_color"],
            "reward": reward,
            "perks": new_tier["perks"],
        })
        if before.get("email"):
            asyncio.create_task(send_email(
                before["email"],
                f"Welcome to {new_tier['name']} VIP",
                f"Congrats {before.get('username')} — you just hit {new_tier['name']} tier with ₹{new_daily:,} wagered today. New perks are now active." + (f" Bonus reward of ₹{reward} credited." if reward else ""),
                _email_html(
                    f"You're {new_tier['name']} VIP 👑",
                    f"Hey @{before.get('username')}, congrats on hitting <b>{new_tier['name']}</b> tier with ₹{new_daily:,} wagered today.<br/><br/>"
                    + (f"<b>Reward credited: ₹{reward}</b><br/><br/>" if reward else "")
                    + f"<b>Your new perks:</b><br/>"
                    f"• VIP badge: <b>{new_tier['name']}</b><br/>"
                    f"• Withdraw priority: <b>{'Yes' if new_tier['perks']['withdraw_priority'] else 'Standard'}</b><br/>"
                    f"Keep playing to climb higher!",
                ),
            ))


# ---------------------------------------------------------------------------
# Email notifications (SMTP + Resend)
# ---------------------------------------------------------------------------
import aiosmtplib
import resend as _resend
from email.message import EmailMessage


async def get_email_settings() -> dict | None:
    doc = await db.settings.find_one({"_id": "email"})
    if not doc or not doc.get("value"):
        return None
    return doc["value"]


async def set_email_settings(v: dict) -> None:
    await db.settings.update_one({"_id": "email"}, {"$set": {"value": v}}, upsert=True)


async def _send_via_resend(cfg: dict, to: str, subject: str, body_text: str, body_html: str | None) -> bool:
    api_key = (cfg.get("resend_api_key") or "").strip()
    if not api_key:
        logger.warning("resend: api_key not configured")
        return False
    _resend.api_key = api_key
    params: dict = {
        "from": f"{cfg.get('from_name', 'Loomix')} <{cfg['from_addr']}>",
        "to": [to],
        "subject": subject,
        "text": body_text,
    }
    if body_html:
        params["html"] = body_html
    try:
        # Resend SDK is sync — run in thread to keep event loop free
        res = await asyncio.to_thread(_resend.Emails.send, params)
        logger.info("resend email sent to=%s id=%s", to, (res or {}).get("id"))
        return True
    except Exception:
        logger.exception("Resend send failed to %s", to)
        return False


async def _send_via_smtp(cfg: dict, to: str, subject: str, body_text: str, body_html: str | None) -> bool:
    msg = EmailMessage()
    msg["From"] = f"{cfg.get('from_name', 'Loomix')} <{cfg['from_addr']}>"
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body_text)
    if body_html:
        msg.add_alternative(body_html, subtype="html")
    try:
        await aiosmtplib.send(
            msg,
            hostname=cfg["smtp_host"],
            port=int(cfg.get("smtp_port", 587)),
            username=cfg["smtp_user"],
            password=cfg["smtp_pass"],
            start_tls=bool(cfg.get("use_tls", True)),
            timeout=20,
        )
        return True
    except Exception:
        logger.exception("SMTP send failed to %s", to)
        return False


async def send_email(to: str, subject: str, body_text: str, body_html: str | None = None) -> bool:
    cfg = await get_email_settings()
    if not cfg or not cfg.get("enabled"):
        return False
    provider = (cfg.get("provider") or "smtp").lower()
    if provider == "resend":
        return await _send_via_resend(cfg, to, subject, body_text, body_html)
    return await _send_via_smtp(cfg, to, subject, body_text, body_html)


def _email_html(title: str, body: str, cta_text: str | None = None, cta_url: str | None = None) -> str:
    cta_html = ""
    if cta_text and cta_url:
        cta_html = f'<p style="margin:24px 0;"><a href="{cta_url}" style="background:#eab308;color:#0a0a0f;padding:12px 22px;border-radius:10px;font-weight:700;text-decoration:none;">{cta_text}</a></p>'
    return f"""<!doctype html><html><body style="background:#0a0a0f;font-family:Roboto,Arial,sans-serif;color:#f1f5f9;padding:24px;margin:0;">
  <div style="max-width:560px;margin:auto;background:#0e0e13;border-radius:18px;padding:28px;border:1px solid rgba(255,255,255,0.08);">
    <div style="font-size:11px;letter-spacing:4px;color:#facc15;text-transform:uppercase;font-weight:700;">Loomix</div>
    <h1 style="font-size:22px;margin:8px 0 16px;color:#facc15;">{title}</h1>
    <div style="font-size:14px;line-height:1.6;color:#e2e8f0;">{body}</div>
    {cta_html}
    <p style="margin-top:32px;font-size:11px;color:#64748b;">Loomix · Provably fair gaming arena · Play responsibly.</p>
  </div></body></html>"""


@api.get("/admin/email-settings")
async def admin_get_email_settings(admin=Depends(get_admin_user)):
    cfg = await get_email_settings()
    if not cfg:
        return {
            "enabled": False, "provider": "smtp",
            "smtp_host": "", "smtp_port": 587, "smtp_user": "",
            "smtp_pass_set": False, "use_tls": True,
            "resend_api_key_set": False,
            "from_addr": "", "from_name": "Loomix",
        }
    return {
        **cfg,
        "smtp_pass_set": bool(cfg.get("smtp_pass")),
        "smtp_pass": "",
        "resend_api_key_set": bool(cfg.get("resend_api_key")),
        "resend_api_key": "",
    }


@api.put("/admin/email-settings")
async def admin_set_email_settings(payload: EmailSettingsIn, admin=Depends(get_admin_user)):
    # Preserve existing secrets if user submits blank (so they don't get wiped on partial saves)
    current = await get_email_settings() or {}
    provider = (payload.provider or "smtp").lower()
    new_pass = payload.smtp_pass.strip() or current.get("smtp_pass", "")
    new_key = payload.resend_api_key.strip() or current.get("resend_api_key", "")
    if provider == "smtp":
        if not payload.smtp_host.strip():
            raise HTTPException(status_code=400, detail="SMTP host required")
        if not payload.smtp_user.strip():
            raise HTTPException(status_code=400, detail="SMTP user required")
        if not new_pass:
            raise HTTPException(status_code=400, detail="SMTP password required")
    else:  # resend
        if not new_key:
            raise HTTPException(status_code=400, detail="Resend API key required")
    cfg = payload.model_dump()
    cfg["smtp_pass"] = new_pass
    cfg["resend_api_key"] = new_key
    await set_email_settings(cfg)
    return {"ok": True}


@api.post("/admin/email-test")
async def admin_email_test(payload: EmailTestIn, admin=Depends(get_admin_user)):
    ok = await send_email(payload.to, "Loomix test email",
                          "If you received this, your email provider is configured correctly.",
                          _email_html("Email works", "If you received this, your email provider is configured correctly."))
    if not ok:
        raise HTTPException(status_code=400, detail="Send failed — check provider settings and server logs")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Support contact config (public read, admin write)
# ---------------------------------------------------------------------------
_SUPPORT_DEFAULTS = {
    "support_email": "support@coinclash.io",
    "support_telegram": "",        # e.g. "https://t.me/coinclash" or "@coinclashsupport"
    "support_hours": "24/7",
    "support_enabled": True,
}


async def get_support_config() -> dict:
    doc = await db.settings.find_one({"_id": "support"})
    if not doc:
        return dict(_SUPPORT_DEFAULTS)
    val = doc.get("value") or {}
    out = dict(_SUPPORT_DEFAULTS)
    out.update({k: v for k, v in val.items() if k in _SUPPORT_DEFAULTS})
    return out


class SupportConfigIn(BaseModel):
    support_email: Optional[str] = None
    support_telegram: Optional[str] = None
    support_hours: Optional[str] = None
    support_enabled: Optional[bool] = None


@api.get("/support-config")
async def public_support_config():
    """Public endpoint — used by the floating support widget on every page."""
    cfg = await get_support_config()
    # Normalize telegram into a usable URL when admin saves '@handle' or bare handle
    tg = (cfg.get("support_telegram") or "").strip()
    if tg and not tg.startswith("http"):
        tg = "https://t.me/" + tg.lstrip("@")
    cfg["telegram_url"] = tg
    return cfg


@api.get("/admin/support-config")
async def admin_get_support_config(admin=Depends(get_admin_user)):
    return await get_support_config()


@api.put("/admin/support-config")
async def admin_set_support_config(payload: SupportConfigIn, admin=Depends(get_admin_user), request: Request = None):
    cur = await get_support_config()
    for k in _SUPPORT_DEFAULTS.keys():
        v = getattr(payload, k, None)
        if v is not None:
            cur[k] = v
    await db.settings.update_one({"_id": "support"}, {"$set": {"value": cur}}, upsert=True)
    await _audit_log(admin, "support_config_update", cur,
                     ip=(request.client.host if request and request.client else None))
    return cur


# ---------------------------------------------------------------------------
# Live winners ticker (public · landing page marquee)
# ---------------------------------------------------------------------------
def _mask_username(name: Optional[str]) -> str:
    if not name:
        return "player"
    n = str(name)
    if len(n) <= 3:
        return n[0] + "**"
    return n[:3] + "*" * max(2, len(n) - 5) + n[-2:]


@api.get("/live-ticker")
async def public_live_ticker():
    """Live winners marquee on the landing page.
    Only REAL recent wins from `lottery_bets` (most recent first, masked usernames).
    """
    real = []
    cursor = db.lottery_bets.find(
        {"won": True, "payout": {"$gt": 0}, "is_bot": {"$ne": True}, "settled": True}
    ).sort([("_id", -1)]).limit(120)
    async for b in cursor:
        pick = str(b.get("pick"))
        game_label = (
            f"Color · {pick.capitalize()}" if b.get("game") == "color"
            else f"Number · {pick}"
        )
        real.append({
            "user": "@" + _mask_username(b.get("username")),
            "amount_inr": int(b.get("payout", 0)),
            "game": game_label,
            "real": True,
        })

    out = real[:60]
    return {"items": out, "real_count": len(real), "total": len(out)}


# ---------------------------------------------------------------------------
# Admin: per-user editor
# ---------------------------------------------------------------------------
HIGH_WINNER_PROFIT_THRESHOLD = int(os.environ.get("HIGH_WINNER_THRESHOLD", "1000"))


async def _user_money_stats(uid: str) -> dict:
    """Aggregate approved deposits + withdrawals per user — used for high-winner detection."""
    dep = await db.manual_payments.aggregate([
        {"$match": {"user_id": uid, "status": "approved"}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]).to_list(length=1)
    wd = await db.withdrawals.aggregate([
        {"$match": {"user_id": uid, "status": "approved"}},
        {"$group": {"_id": None, "total": {"$sum": "$amount"}}},
    ]).to_list(length=1)
    return {
        "deposited": int(dep[0]["total"]) if dep else 0,
        "withdrawn": int(wd[0]["total"]) if wd else 0,
    }


async def _money_stats_bulk(ids: List[str]) -> Dict[str, dict]:
    out = {i: {"deposited": 0, "withdrawn": 0} for i in ids}
    if not ids:
        return out
    async for r in db.manual_payments.aggregate([
            {"$match": {"user_id": {"$in": ids}, "status": "approved"}},
            {"$group": {"_id": "$user_id", "total": {"$sum": "$amount"}}}]):
        out[r["_id"]]["deposited"] = int(r["total"])
    async for r in db.withdrawals.aggregate([
            {"$match": {"user_id": {"$in": ids}, "status": "approved"}},
            {"$group": {"_id": "$user_id", "total": {"$sum": "$amount"}}}]):
        out[r["_id"]]["withdrawn"] = int(r["total"])
    return out


@api.get("/admin/users/all")
async def admin_users_all(
    admin=Depends(get_admin_user),
    sort: str = "net_profit",
    order: str = "desc",
    page: int = 1,
    limit: int = 25,
    q: str = "",
    high_winners_only: bool = False,
    include_demo: bool = False,
):
    """Full user listing with high-winner flags. Sort by:
    net_profit | coins | total_wagered | wins | losses | created_at
    """
    page = max(1, page)
    limit = max(1, min(200, limit))
    skip = (page - 1) * limit

    flt: dict = {"role": {"$ne": "bot"}}
    if not include_demo:
        flt["is_demo"] = {"$ne": True}
    if q.strip():
        ql = q.strip().lower()
        flt["$or"] = [
            {"username_lower": {"$regex": re.escape(ql)}},
            {"email": {"$regex": re.escape(ql)}},
            {"referral_code": ql.upper()},
        ]

    total_users = await db.users.count_documents(flt)
    # We compute net_profit per-user (deposited/withdrawn aggregated), so we have to
    # fetch the whole filtered set, enrich, then sort+paginate in memory.
    db_sortable = {"coins": "coins", "total_wagered": "total_wagered", "wins": "wins", "losses": "losses",
                   "created_at": "created_at"}
    if sort in db_sortable and not high_winners_only:
        users_list = await db.users.find(flt, {"password_hash": 0}).sort(
            db_sortable[sort], -1 if order == "desc" else 1).skip(skip).limit(limit).to_list(limit)
        skip = 0
    else:
        users_list = await db.users.find(flt, {"password_hash": 0}).sort("created_at", -1).limit(5000).to_list(5000)
    money_map = await _money_stats_bulk([str(u["_id"]) for u in users_list])
    rows = []
    for u in users_list:
        uid = str(u["_id"])
        money = money_map[uid]
        coins = int(u.get("coins", 0))
        deposited = money["deposited"]
        withdrawn = money["withdrawn"]
        # Net profit = (current balance + already-withdrawn) - deposited
        # If positive, user has taken more out than they put in (a "high winner").
        net_profit = (coins + withdrawn) - deposited
        wins = int(u.get("wins", 0))
        losses = int(u.get("losses", 0))
        wagered = int(u.get("total_wagered", 0))
        flagged = bool(u.get("high_winner_flag")) or net_profit >= HIGH_WINNER_PROFIT_THRESHOLD
        tier = _compute_vip_tier(wagered)
        rows.append({
            "id": uid,
            "username": u.get("username"),
            "email": u.get("email"),
            "role": u.get("role", "user"),
            "banned": bool(u.get("banned")),
            "coins": coins,
            "wins": wins,
            "losses": losses,
            "win_rate": round(wins / max(1, wins + losses) * 100, 1),
            "total_wagered": wagered,
            "bets_played": int(u.get("bets_played", 0)),
            "deposited": deposited,
            "withdrawn": withdrawn,
            "net_profit": net_profit,
            "vip_tier": tier["name"],
            "vip_level": tier["level"],
            "referral_code": u.get("referral_code"),
            "qualified_referrals_count": int(u.get("qualified_referrals_count", 0)),
            "commission_earned_total": int(u.get("commission_earned_total", 0)),
            "high_winner": flagged,
            "high_winner_manual": bool(u.get("high_winner_flag")),
            "is_demo": bool(u.get("is_demo")),
            "custom_commission_pct": u.get("custom_commission_pct") or None,
            "created_at": u["created_at"].isoformat() if isinstance(u.get("created_at"), datetime) else u.get("created_at"),
            "last_active": (u.get("last_seen_at").isoformat() if isinstance(u.get("last_seen_at"), datetime) else u.get("last_seen_at")),
        })

    if high_winners_only:
        rows = [r for r in rows if r["high_winner"]]

    reverse = (order == "desc")
    key_fn_map = {
        "net_profit": lambda r: r["net_profit"],
        "coins": lambda r: r["coins"],
        "total_wagered": lambda r: r["total_wagered"],
        "wins": lambda r: r["wins"],
        "losses": lambda r: r["losses"],
        "deposited": lambda r: r["deposited"],
        "withdrawn": lambda r: r["withdrawn"],
        "created_at": lambda r: r["created_at"] or "",
    }
    rows.sort(key=key_fn_map.get(sort, key_fn_map["net_profit"]), reverse=reverse)

    paginated = rows[skip: skip + limit]

    # Platform-wide P/L summary (house perspective).
    total_deposited = sum(r["deposited"] for r in rows)
    total_withdrawn = sum(r["withdrawn"] for r in rows)
    total_balances = sum(r["coins"] for r in rows)
    high_winner_count = sum(1 for r in rows if r["high_winner"])
    if sort in db_sortable and not high_winners_only:
        ids_all = [str(x["_id"]) async for x in db.users.find(flt, {"_id": 1})]
        dep = await db.manual_payments.aggregate([{"$match": {"user_id": {"$in": ids_all}, "status": "approved"}},
                                                  {"$group": {"_id": None, "t": {"$sum": "$amount"}}}]).to_list(1)
        wd = await db.withdrawals.aggregate([{"$match": {"user_id": {"$in": ids_all}, "status": "approved"}},
                                             {"$group": {"_id": None, "t": {"$sum": "$amount"}}}]).to_list(1)
        bal = await db.users.aggregate([{"$match": flt}, {"$group": {"_id": None, "t": {"$sum": "$coins"}}}]).to_list(1)
        total_deposited = int(dep[0]["t"]) if dep else 0
        total_withdrawn = int(wd[0]["t"]) if wd else 0
        total_balances = int(bal[0]["t"]) if bal else 0
        rows = [None] * total_users

    return {
        "items": paginated,
        "total": total_users,
        "filtered": len(rows),
        "page": page,
        "limit": limit,
        "high_winner_threshold": HIGH_WINNER_PROFIT_THRESHOLD,
        "summary": {
            "total_deposited": total_deposited,
            "total_withdrawn": total_withdrawn,
            "total_balances": total_balances,
            # House profit = deposits collected - withdrawals paid - active balances owed to users
            "house_net": total_deposited - total_withdrawn - total_balances,
            "high_winner_count": high_winner_count,
        },
    }


@api.post("/admin/users/{user_id}/flag")
async def admin_flag_user(user_id: str, payload: dict, admin=Depends(get_admin_user), request: Request = None):
    """Manually flag/unflag a user as high winner for monitoring."""
    flagged = bool(payload.get("flagged"))
    try:
        u = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        u = None
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    await db.users.update_one({"_id": u["_id"]}, {"$set": {"high_winner_flag": flagged}})
    await _audit_log(admin, "user_flag", {"user_id": user_id, "flagged": flagged},
                     ip=(request.client.host if request and request.client else None))
    return {"ok": True, "flagged": flagged}


@api.get("/admin/users/{user_id}")
async def admin_user_detail(user_id: str, admin=Depends(get_admin_user)):
    try:
        u = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        u = None
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    # recent bets count
    bets_count = await db.bets.count_documents({"$or": [{"creator_id": str(u["_id"])}, {"joiner_id": str(u["_id"])}]})
    lottery_count = await db.lottery_bets.count_documents({"user_id": str(u["_id"])})
    recharges = await db.manual_payments.count_documents({"user_id": str(u["_id"]), "status": "approved"})
    withdrawals = await db.withdrawals.count_documents({"user_id": str(u["_id"]), "status": "approved"})
    money = await _user_money_stats(str(u["_id"]))
    net_profit = (int(u.get("coins", 0)) + money["withdrawn"]) - money["deposited"]
    tier = _compute_vip_tier(int(u.get("total_wagered", 0)))
    return {
        "id": str(u["_id"]),
        "email": u["email"],
        "username": u["username"],
        "role": u.get("role", "user"),
        "coins": u.get("coins", 0),
        "wins": u.get("wins", 0),
        "losses": u.get("losses", 0),
        "total_wagered": u.get("total_wagered", 0),
        "bets_played": u.get("bets_played", 0),
        "lottery_bets": lottery_count,
        "pvp_bets": bets_count,
        "recharges_count": recharges,
        "withdrawals_count": withdrawals,
        "deposited": money["deposited"],
        "withdrawn": money["withdrawn"],
        "net_profit": net_profit,
        "high_winner": bool(u.get("high_winner_flag")) or net_profit >= HIGH_WINNER_PROFIT_THRESHOLD,
        "high_winner_manual": bool(u.get("high_winner_flag")),
        "vip_tier": tier["name"],
        "vip_level": tier["level"],
        "referral_code": u.get("referral_code"),
        "referred_by": u.get("referred_by_username"),
        "qualified_referrals_count": u.get("qualified_referrals_count", 0),
        "commission_earned_total": u.get("commission_earned_total", 0),
        "first_deposit_bonus_received": bool(u.get("first_deposit_bonus_received")),
        "first_deposit_bonus_expired": bool(u.get("first_deposit_bonus_expired")),
        "first_deposit_bonus_amount": u.get("first_deposit_bonus_amount", 0),
        "banned": bool(u.get("banned")),
        "is_demo": bool(u.get("is_demo")),
        "custom_commission_pct": u.get("custom_commission_pct") or None,
        "notes": u.get("admin_notes", ""),
        "created_at": u["created_at"].isoformat() if isinstance(u.get("created_at"), datetime) else u.get("created_at"),
    }


class AdminResetPasswordIn(BaseModel):
    new_password: Optional[str] = None  # if None/empty, server generates random
    reason: Optional[str] = None


@api.post("/admin/users/{user_id}/reset-password")
async def admin_reset_user_password(user_id: str, payload: AdminResetPasswordIn, request: Request = None, admin=Depends(get_admin_user)):
    """Admin force-resets a user's password.
    Since bcrypt hashes are one-way, the old password cannot be recovered.
    A new password is set (admin-provided or auto-generated) and returned ONCE
    so the admin can share it with the user. Not stored in plaintext anywhere.
    """
    try:
        u = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        u = None
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    new_pw = (payload.new_password or "").strip()
    if not new_pw:
        # Generate readable random 12-char password
        alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
        new_pw = "".join(secrets.choice(alphabet) for _ in range(12))
    if len(new_pw) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    await db.users.update_one(
        {"_id": u["_id"]},
        {"$set": {
            "password_hash": hash_password(new_pw),
            "password_reset_by_admin_at": datetime.now(timezone.utc),
        },
         "$unset": {"login_failed_attempts": "", "login_locked_until": ""}},
    )
    await _audit_log(admin, "admin_password_reset", {
        "user_id": user_id, "username": u.get("username"), "reason": payload.reason,
    }, ip=(request.client.host if request and request.client else None))
    try:
        await create_notification(user_id, "admin_password_reset",
            "An admin has reset your password. Please log in with the new password and change it.",
            {"reason": payload.reason or "Security action"})
    except Exception:
        pass
    return {
        "ok": True,
        "user_id": user_id,
        "username": u.get("username"),
        "email": u.get("email"),
        "new_password": new_pw,
        "warning": "This password is shown ONCE. Share securely with the user and do not record it.",
    }


@api.put("/admin/users/{user_id}")
async def admin_user_update(user_id: str, payload: AdminUserUpdateIn, request: Request = None, admin=Depends(get_admin_user)):
    try:
        u = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        u = None
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    sets, incs = {}, {}
    unset = {}
    if payload.coins_delta is not None:
        delta = int(payload.coins_delta)
        incs["coins"] = delta
        # Positive admin credits count as a bonus and must be wagered before withdrawal
        if delta > 0:
            incs["withdraw_unlock_required"] = delta
    if payload.role is not None:
        sets["role"] = payload.role
    if payload.banned is not None:
        sets["banned"] = bool(payload.banned)
    if payload.is_demo is not None:
        sets["is_demo"] = bool(payload.is_demo)
    if payload.demo_credit and (payload.is_demo or u.get("is_demo")):
        incs["coins"] = incs.get("coins", 0) + int(payload.demo_credit)
    if payload.custom_commission_pct is not None:
        if payload.custom_commission_pct:
            for k, v in payload.custom_commission_pct.items():
                if float(v) < 0 or float(v) > 10:
                    raise HTTPException(status_code=400, detail=f"Custom L{k} commission must be 0–10%")
            sets["custom_commission_pct"] = {k: float(v) for k, v in payload.custom_commission_pct.items()}
        else:
            unset["custom_commission_pct"] = ""
    if payload.notes is not None:
        sets["admin_notes"] = payload.notes
    update = {}
    if sets:
        update["$set"] = sets
    if incs:
        update["$inc"] = incs
    if unset:
        update["$unset"] = unset
    if update:
        await db.users.update_one({"_id": u["_id"]}, update)
    await _audit_log(admin, "user_update", {
        "user_id": user_id, "coins_delta": payload.coins_delta, "role": payload.role,
        "banned": payload.banned, "reason": payload.reason,
        "is_demo": payload.is_demo, "demo_credit": payload.demo_credit,
        "custom_commission_pct": payload.custom_commission_pct,
    }, ip=(request.client.host if request and request.client else None))
    if payload.coins_delta:
        await create_notification(user_id, "admin_adjustment",
            f"Admin {'credited' if payload.coins_delta > 0 else 'debited'} ₹{abs(payload.coins_delta)} to your balance" + (f" ({payload.reason})" if payload.reason else ""),
            {"amount": payload.coins_delta, "reason": payload.reason})
    return {"ok": True}


@api.post("/admin/users/{user_id}/clear-turnover")
async def admin_clear_turnover(user_id: str, request: Request = None, admin=Depends(get_admin_user)):
    """Waive the outstanding turnover requirement for one user — sets
    wager_progress == withdraw_unlock_required so the withdrawal check passes.
    Used by admins for goodwill releases."""
    try:
        u = await db.users.find_one({"_id": ObjectId(user_id)})
    except Exception:
        u = None
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    required = int(u.get("withdraw_unlock_required", SIGNUP_BONUS_TURNOVER_REQUIRED))
    await db.users.update_one(
        {"_id": u["_id"]},
        {"$set": {"wager_progress": required}},
    )
    await _audit_log(admin, "clear_turnover", {"user_id": user_id, "required": required},
                     ip=(request.client.host if request and request.client else None))
    await create_notification(user_id, "turnover_cleared",
        "Admin cleared your wagering requirement — you can withdraw now.",
        {"required": required})
    return {"ok": True, "cleared_amount": required}


@api.post("/admin/users/{user_id}/promote-manager")
async def admin_promote_to_manager(user_id: str, admin=Depends(get_admin_user), request: Request = None):
    try:
        uid = ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Bad user_id")
    u = await db.users.find_one({"_id": uid})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    if u.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Cannot change admin role here")
    await db.users.update_one({"_id": uid}, {"$set": {"role": "manager", "promoted_to_manager_at": datetime.now(timezone.utc)}})
    await _audit_log(admin, "promote_manager", {"user_id": user_id, "username": u.get("username")},
                     ip=(request.client.host if request and request.client else None))
    try:
        await create_notification(user_id, "promoted_manager",
            "You've been promoted to Manager. You can now approve recharges & withdrawals for your team.")
    except Exception:
        pass
    return {"ok": True, "role": "manager"}


@api.post("/admin/users/{user_id}/demote-manager")
async def admin_demote_manager(user_id: str, admin=Depends(get_admin_user), request: Request = None):
    try:
        uid = ObjectId(user_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Bad user_id")
    u = await db.users.find_one({"_id": uid})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    if u.get("role") != "manager":
        raise HTTPException(status_code=400, detail="User is not a manager")
    if u.get("referral_code") == "000000009" or u.get("is_root_manager"):
        raise HTTPException(status_code=400, detail="Cannot demote the root manager")
    await db.users.update_one({"_id": uid}, {"$set": {"role": "user"}})
    await _audit_log(admin, "demote_manager", {"user_id": user_id, "username": u.get("username")},
                     ip=(request.client.host if request and request.client else None))
    return {"ok": True, "role": "user"}


@api.get("/manager/scope")
async def manager_scope(user=Depends(get_manager_or_admin)):
    if user.get("role") == "admin":
        return {"role": "admin", "team_count": None, "team_user_ids": None}
    team = await _team_user_ids_of(str(user["_id"]))
    return {"role": "manager", "team_count": len(team), "team_user_ids": team}


@api.get("/manager/recharges")
async def manager_recharges(status: Optional[str] = None, user=Depends(get_manager_or_admin)):
    query: Dict[str, Any] = {"type": "recharge"}
    if status:
        query["status"] = status
    if user.get("role") == "manager":
        team = await _team_user_ids_of(str(user["_id"]))
        if not team:
            return {"rows": [], "count": 0}
        query["user_id"] = {"$in": team}
    rows = []
    async for p in db.manual_payments.find(query).sort([("_id", -1)]).limit(200):
        rows.append({
            "id": str(p["_id"]),
            "user_id": p.get("user_id"),
            "username": p.get("username"),
            "amount": p.get("amount"),
            "currency": p.get("currency", "inr"),
            "utr": p.get("utr"),
            "channel": p.get("channel_name"),
            "status": p.get("status"),
            "submitted_at": (p.get("submitted_at").isoformat() if isinstance(p.get("submitted_at"), datetime) else p.get("submitted_at")),
        })
    return {"rows": rows, "count": len(rows)}


@api.get("/manager/withdrawals")
async def manager_withdrawals(status: Optional[str] = None, user=Depends(get_manager_or_admin)):
    query: Dict[str, Any] = {}
    if status:
        query["status"] = status
    if user.get("role") == "manager":
        team = await _team_user_ids_of(str(user["_id"]))
        if not team:
            return {"rows": [], "count": 0}
        query["user_id"] = {"$in": team}
    rows = []
    async for w in db.withdrawals.find(query).sort([("_id", -1)]).limit(200):
        rows.append({
            "id": str(w["_id"]),
            "user_id": w.get("user_id"),
            "username": w.get("username"),
            "amount": w.get("amount"),
            "currency": w.get("currency", "inr"),
            "method": w.get("method"),
            "status": w.get("status"),
            "upi_id": w.get("upi_id"),
            "usdt_address": w.get("usdt_address"),
            "submitted_at": (w.get("submitted_at").isoformat() if isinstance(w.get("submitted_at"), datetime) else w.get("submitted_at")),
        })
    return {"rows": rows, "count": len(rows)}


# Manager commission settings & approve/reject endpoints
async def get_manager_commission() -> dict:
    """Returns: {enabled: bool, percent: float}. Defaults: enabled=True, percent=2.0."""
    doc = await db.settings.find_one({"_id": "manager_commission"})
    if not doc or not doc.get("value"):
        return {"enabled": True, "percent": 2.0}
    v = doc["value"]
    return {
        "enabled": bool(v.get("enabled", True)),
        "percent": float(v.get("percent", 2.0)),
    }


class ManagerCommissionIn(BaseModel):
    enabled: bool = True
    percent: float = Field(ge=0.0, le=20.0)


@api.get("/admin/manager-commission")
async def admin_get_manager_commission(admin=Depends(get_admin_user)):
    return await get_manager_commission()


@api.put("/admin/manager-commission")
async def admin_set_manager_commission(payload: ManagerCommissionIn, admin=Depends(get_admin_user)):
    await db.settings.update_one(
        {"_id": "manager_commission"},
        {"$set": {"value": {"enabled": payload.enabled, "percent": float(payload.percent)}}},
        upsert=True,
    )
    return {"ok": True}


async def _ensure_manager_can_decide(reviewer: dict, target_user_id: str) -> None:
    """Manager may only act on team members. Admin always allowed."""
    if reviewer.get("role") == "admin":
        return
    team = await _team_user_ids_of(str(reviewer["_id"]))
    if target_user_id not in team:
        raise HTTPException(status_code=403, detail="This user is not in your team")


@api.post("/manager/recharges/{payment_id}/approve")
async def manager_approve_recharge(payment_id: str, payload: ManualPaymentDecisionIn | None = None,
                                   request: Request = None,
                                   user=Depends(get_manager_or_admin)):
    try:
        oid = ObjectId(payment_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Payment not found")
    p = await db.manual_payments.find_one({"_id": oid})
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    await _ensure_manager_can_decide(user, p.get("user_id", ""))
    note = payload.note if payload else None
    ip = request.client.host if request and request.client else None
    return await _credit_recharge_approval(user, payment_id, note, ip)


@api.post("/manager/recharges/{payment_id}/reject")
async def manager_reject_recharge(payment_id: str, payload: ManualPaymentDecisionIn | None = None,
                                  user=Depends(get_manager_or_admin)):
    try:
        oid = ObjectId(payment_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Payment not found")
    p = await db.manual_payments.find_one({"_id": oid})
    if not p:
        raise HTTPException(status_code=404, detail="Payment not found")
    if p["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {p['status']}")
    await _ensure_manager_can_decide(user, p.get("user_id", ""))
    note = payload.note if payload else None
    await db.manual_payments.update_one({"_id": oid}, {"$set": {
        "status": "rejected",
        "reviewer_id": str(user["_id"]),
        "reviewer_username": user["username"],
        "reviewer_role": user.get("role", "admin"),
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": note,
    }})
    await _audit_log(user, "recharge_reject", {"payment_id": payment_id, "amount": p["amount"],
                                               "user_id": p["user_id"], "note": note})
    await create_notification(
        p["user_id"], "recharge_rejected",
        f"Your ₹{p['amount']} recharge was rejected. Reason: {note or 'check UTR'}",
        {"amount": p["amount"], "reason": note},
    )
    return {"ok": True}


@api.post("/manager/withdrawals/{withdrawal_id}/approve")
async def manager_approve_withdrawal(withdrawal_id: str, payload: WithdrawalDecisionIn | None = None,
                                     request: Request = None,
                                     user=Depends(get_manager_or_admin)):
    try:
        oid = ObjectId(withdrawal_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")
    w = await db.withdrawals.find_one({"_id": oid})
    if not w:
        raise HTTPException(status_code=404, detail="Not found")
    if w["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {w['status']}")
    await _ensure_manager_can_decide(user, w.get("user_id", ""))
    await db.withdrawals.update_one({"_id": oid}, {"$set": {
        "status": "approved",
        "reviewer_id": str(user["_id"]),
        "reviewer_username": user["username"],
        "reviewer_role": user.get("role", "admin"),
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": (payload.note if payload else None),
        "paid_utr": (payload.paid_utr if payload else None),
    }})
    await create_notification(
        w["user_id"], "withdrawal_approved",
        f"Your ₹{w['amount']} withdrawal was paid! UTR: {(payload.paid_utr if payload else '—')}",
        {"amount": w["amount"], "upi_id": w["upi_id"]},
    )
    try:
        target_user = await db.users.find_one({"_id": ObjectId(w["user_id"])})
        if target_user and target_user.get("email"):
            utr = (payload.paid_utr if payload else None) or "—"
            asyncio.create_task(send_email(
                target_user["email"],
                "Your withdrawal was paid 💸",
                f"Your ₹{w['amount']} withdrawal to {w['upi_id']} has been paid. UTR: {utr}",
                _email_html(
                    "Withdrawal paid 💸",
                    f"Hey @{target_user.get('username')}, your <b>₹{w['amount']:,}</b> withdrawal has been paid.<br/><br/>UTR: <b>{utr}</b>",
                ),
            ))
    except Exception:
        logger.exception("withdrawal email failed")
    ip = request.client.host if request and request.client else None
    await _audit_log(user, "withdrawal_approve", {"withdrawal_id": withdrawal_id, "amount": w["amount"], "user_id": w["user_id"]}, ip=ip)
    return {"ok": True}


@api.post("/manager/withdrawals/{withdrawal_id}/reject")
async def manager_reject_withdrawal(withdrawal_id: str, payload: WithdrawalDecisionIn | None = None,
                                    user=Depends(get_manager_or_admin)):
    try:
        oid = ObjectId(withdrawal_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Not found")
    w = await db.withdrawals.find_one({"_id": oid})
    if not w:
        raise HTTPException(status_code=404, detail="Not found")
    if w["status"] != "pending":
        raise HTTPException(status_code=400, detail=f"Already {w['status']}")
    await _ensure_manager_can_decide(user, w.get("user_id", ""))
    # Refund the locked amount back to user balance
    try:
        await db.users.update_one({"_id": ObjectId(w["user_id"])}, {"$inc": {"coins": int(w["amount"])}})
    except Exception:
        logger.exception("withdraw reject refund failed")
    note = payload.note if payload else None
    await db.withdrawals.update_one({"_id": oid}, {"$set": {
        "status": "rejected",
        "reviewer_id": str(user["_id"]),
        "reviewer_username": user["username"],
        "reviewer_role": user.get("role", "admin"),
        "reviewed_at": datetime.now(timezone.utc),
        "review_note": note,
    }})
    await create_notification(
        w["user_id"], "withdrawal_rejected",
        f"Your ₹{w['amount']} withdrawal was rejected. Reason: {note or 'contact support'}. Amount refunded to your balance.",
        {"amount": w["amount"], "reason": note},
    )
    return {"ok": True}


@api.get("/manager/earnings")
async def manager_earnings(user=Depends(get_manager_or_admin)):
    """List a manager's commission earnings (admin sees everyone's)."""
    query: Dict[str, Any] = {}
    if user.get("role") == "manager":
        query["manager_id"] = str(user["_id"])
    rows = []
    total = 0
    async for e in db.manager_earnings.find(query).sort([("_id", -1)]).limit(200):
        amt = int(e.get("commission", 0))
        total += amt
        rows.append({
            "id": str(e["_id"]),
            "team_username": e.get("team_username"),
            "recharge_amount": e.get("recharge_amount"),
            "percent": e.get("percent"),
            "commission": amt,
            "created_at": (e["created_at"].isoformat() if isinstance(e.get("created_at"), datetime) else None),
        })
    return {"rows": rows, "total": total, "count": len(rows)}


# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Manager business: invite links, team stats, monthly salary on team net cash
# ---------------------------------------------------------------------------
DEFAULT_MANAGER_SALARY_PCT = 10.0


async def _consume_manager_invite(code: Optional[str], username: str) -> dict:
    if not code:
        return {}
    inv = await db.manager_invites.find_one({"code": code, "used": False})
    if not inv:
        raise HTTPException(status_code=400, detail="Manager invite link is invalid or already used")
    return {"role": "manager", "salary_pct": float(inv.get("salary_pct", DEFAULT_MANAGER_SALARY_PCT)),
            "promoted_to_manager_at": datetime.now(timezone.utc), "manager_invite_code": code}


def _month_range(month: str) -> tuple[datetime, datetime]:
    try:
        y, m = (int(x) for x in month.split("-"))
        start = datetime(y, m, 1, tzinfo=IST)
    except Exception:
        raise HTTPException(status_code=400, detail="month must be YYYY-MM")
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=IST)
    return start.astimezone(timezone.utc), end.astimezone(timezone.utc)


def _oid_or_404(x: str) -> ObjectId:
    try:
        return ObjectId(x)
    except Exception:
        raise HTTPException(status_code=404, detail="Manager not found")


def _current_month() -> str:
    return datetime.now(timezone.utc).astimezone(IST).strftime("%Y-%m")


async def _team_month_stats(manager: dict, month: str) -> dict:
    start, end = _month_range(month)
    team_ids = await _team_user_ids_of(str(manager["_id"]))
    dep = {r["_id"]: r for r in await db.manual_payments.aggregate([
        {"$match": {"user_id": {"$in": team_ids}, "status": "approved", "reviewed_at": {"$gte": start, "$lt": end}}},
        {"$group": {"_id": "$user_id", "n": {"$sum": 1}, "total": {"$sum": {"$cond": [
            {"$eq": ["$currency", "usdt"]}, {"$multiply": ["$amount", USDT_INR_RATE]}, "$amount"]}}}},
    ]).to_list(length=None)}
    wd = {r["_id"]: r for r in await db.withdrawals.aggregate([
        {"$match": {"user_id": {"$in": team_ids}, "status": {"$in": ["approved", "paid"]},
                    "is_demo": {"$ne": True}, "reviewed_at": {"$gte": start, "$lt": end}}},
        {"$group": {"_id": "$user_id", "total": {"$sum": "$amount"}, "n": {"$sum": 1}}},
    ]).to_list(length=None)}
    members = []
    async for u in db.users.find({"_id": {"$in": [ObjectId(i) for i in team_ids]}, "is_demo": {"$ne": True}},
                                 {"username": 1, "coins": 1, "total_wagered": 1, "created_at": 1, "referred_by_username": 1}):
        uid = str(u["_id"])
        d, w = int(dep.get(uid, {}).get("total", 0)), int(wd.get(uid, {}).get("total", 0))
        members.append({"user_id": uid, "username": u["username"], "invited_by": u.get("referred_by_username"),
                        "deposits": d, "withdrawals": w, "net": d - w, "balance": int(u.get("coins", 0)),
                        "total_wagered": int(u.get("total_wagered", 0)),
                        "joined": u["created_at"].isoformat() if isinstance(u.get("created_at"), datetime) else None})
    members.sort(key=lambda m: m["net"], reverse=True)
    tot_d = sum(m["deposits"] for m in members)
    tot_w = sum(m["withdrawals"] for m in members)
    pct = float(manager.get("salary_pct", DEFAULT_MANAGER_SALARY_PCT))
    net = tot_d - tot_w
    paid = await db.manager_salaries.find_one({"manager_id": str(manager["_id"]), "month": month})
    return {
        "manager_id": str(manager["_id"]), "manager_username": manager["username"], "month": month,
        "team_size": len(members), "deposits": tot_d, "withdrawals": tot_w, "net_cash": net,
        "salary_pct": pct, "salary": max(0, int(net * pct / 100)),
        "paid": bool(paid), "paid_amount": int(paid["amount"]) if paid else 0,
        "members": members,
    }


@api.get("/manager/team-stats")
async def manager_team_stats(month: str = "", manager_id: str = "", user=Depends(get_manager_or_admin)):
    month = month or _current_month()
    if user.get("role") == "admin" and manager_id:
        mgr = await db.users.find_one({"_id": _oid_or_404(manager_id), "role": "manager"})
        if not mgr:
            raise HTTPException(status_code=404, detail="Manager not found")
    else:
        mgr = user
    out = await _team_month_stats(mgr, month)
    out["invite_link_code"] = mgr.get("referral_code")
    return out


class ManagerInviteIn(BaseModel):
    salary_pct: float = Field(default=DEFAULT_MANAGER_SALARY_PCT, ge=0, le=50)
    note: Optional[str] = Field(default=None, max_length=80)


@api.post("/admin/manager-invites")
async def admin_create_manager_invite(payload: ManagerInviteIn, admin=Depends(get_admin_user)):
    code = secrets.token_urlsafe(12).replace("-", "").replace("_", "")[:16]
    doc = {"code": code, "salary_pct": payload.salary_pct, "note": payload.note, "used": False,
           "created_by": admin["username"], "created_at": datetime.now(timezone.utc)}
    await db.manager_invites.insert_one(doc)
    return {"code": code, "salary_pct": payload.salary_pct, "note": payload.note}


@api.get("/admin/manager-invites")
async def admin_list_manager_invites(admin=Depends(get_admin_user)):
    rows = []
    async for d in db.manager_invites.find({}).sort("created_at", -1).limit(100):
        rows.append({"code": d["code"], "salary_pct": d.get("salary_pct"), "note": d.get("note"),
                     "used": d.get("used"), "used_by_username": d.get("used_by_username"),
                     "created_at": d["created_at"].isoformat() if isinstance(d.get("created_at"), datetime) else None})
    return {"items": rows}


@api.delete("/admin/manager-invites/{code}")
async def admin_delete_manager_invite(code: str, admin=Depends(get_admin_user)):
    res = await db.manager_invites.delete_one({"code": code, "used": False})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Unused invite not found")
    return {"ok": True}


class ManagerSalaryPctIn(BaseModel):
    salary_pct: float = Field(ge=0, le=50)


@api.put("/admin/managers/{manager_id}/salary")
async def admin_set_manager_salary_pct(manager_id: str, payload: ManagerSalaryPctIn, admin=Depends(get_admin_user)):
    res = await db.users.update_one({"_id": _oid_or_404(manager_id), "role": "manager"}, {"$set": {"salary_pct": payload.salary_pct}})
    if not res.matched_count:
        raise HTTPException(status_code=404, detail="Manager not found")
    return {"ok": True, "salary_pct": payload.salary_pct}


@api.get("/admin/manager-salaries")
async def admin_manager_salaries(month: str = "", admin=Depends(get_admin_user)):
    month = month or _current_month()
    rows = []
    async for m in db.users.find({"role": "manager", "referral_code": {"$ne": ROOT_MANAGER_CODE}}):
        st = await _team_month_stats(m, month)
        st.pop("members")
        rows.append(st)
    rows.sort(key=lambda r: r["net_cash"], reverse=True)
    return {"month": month, "items": rows, "total_salary": sum(r["salary"] for r in rows if not r["paid"])}


class ManagerSalaryPayIn(BaseModel):
    manager_id: str
    month: str = Field(pattern=r"^\d{4}-\d{2}$")


@api.post("/admin/manager-salaries/pay")
async def admin_pay_manager_salary(payload: ManagerSalaryPayIn, admin=Depends(get_admin_user), request: Request = None):
    mgr = await db.users.find_one({"_id": _oid_or_404(payload.manager_id), "role": "manager"})
    if not mgr:
        raise HTTPException(status_code=404, detail="Manager not found")
    st = await _team_month_stats(mgr, payload.month)
    if st["salary"] <= 0:
        raise HTTPException(status_code=400, detail="No salary due for this month (team net cash is not positive)")
    try:
        await db.manager_salaries.insert_one({
            "manager_id": payload.manager_id, "manager_username": mgr["username"], "month": payload.month,
            "amount": st["salary"], "net_cash": st["net_cash"], "salary_pct": st["salary_pct"],
            "paid_by": admin["username"], "paid_at": datetime.now(timezone.utc)})
    except Exception:
        raise HTTPException(status_code=400, detail="Salary already paid for this month")
    await db.users.update_one({"_id": mgr["_id"]}, {"$inc": {"coins": st["salary"], "manager_salary_total": st["salary"]}})
    await create_notification(payload.manager_id, "manager_salary",
                              f"Monthly salary for {payload.month}: +₹{st['salary']:,} ({st['salary_pct']:g}% of team net ₹{st['net_cash']:,})",
                              {"month": payload.month, "amount": st["salary"]})
    await _audit_log(admin, "manager_salary_pay", {"manager_id": payload.manager_id, "month": payload.month,
                                                    "amount": st["salary"]},
                     ip=(request.client.host if request and request.client else None))
    return {"ok": True, "amount": st["salary"]}



app.include_router(api)


# ---------------------------------------------------------------------------
# Security headers middleware
# ---------------------------------------------------------------------------
@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    resp = await call_next(request)
    # Defensive default headers — prevent clickjacking, MIME-sniffing, info leak,
    # and force HTTPS once the site is on a domain with HSTS preload eligibility.
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    resp.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    resp.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    # CSP — strict but allows our SPA assets. Customize via CSP_EXTRA_CONNECT env if needed.
    extra_connect = os.environ.get("CSP_EXTRA_CONNECT", "")
    csp = (
        "default-src 'self'; "
        "img-src 'self' data: blob: https:; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' data: https://fonts.gstatic.com; "
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; "
        "connect-src 'self' https: wss: " + extra_connect + "; "
        "frame-ancestors 'none'; "
        "object-src 'none'; "
        "base-uri 'self'"
    )
    resp.headers["Content-Security-Policy"] = csp
    return resp


_origins_env = os.environ.get("CORS_ORIGINS", "")
_origins_list = [o.strip() for o in _origins_env.split(",") if o.strip()]
_use_wildcard = (not _origins_list) or "*" in _origins_list

if _use_wildcard:
    # Dev / preview — allow any origin. In production, set CORS_ORIGINS to a
    # comma-separated list of your real domains (e.g. https://coinclash.io,https://app.coinclash.io)
    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=".*",
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-NowPayments-Sig", "X-Auth-Token"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-NowPayments-Sig", "X-Auth-Token"],
    )


@app.on_event("startup")
async def on_startup():
    await load_game_rtp()
    await load_app_settings()
    await db.users.create_index("email", unique=True)
    await db.users.create_index("username_lower", unique=True)
    await db.users.create_index("referral_code", unique=True, sparse=True)
    await db.bets.create_index([("status", 1), ("created_at", -1)])
    await db.payment_transactions.create_index("session_id", unique=True)
    await db.notifications.create_index([("recipient_id", 1), ("created_at", -1)])
    await db.periods.create_index([("period_id", 1)], unique=True)
    await db.lottery_bets.create_index([("period_id", 1), ("user_id", 1)])
    await db.commission_ledger.create_index([("user_id", 1), ("date_key", 1)])
    await db.commission_ledger.create_index([("from_user_id", 1), ("created_at", -1)])
    await db.friendships.create_index([("a", 1), ("b", 1)], unique=True)
    await db.friend_requests.create_index([("from_user_id", 1), ("to_user_id", 1)], unique=True)
    await db.daily_bonus.create_index("user_id", unique=True)
    await db.payment_channels.create_index("display_order")
    await db.manual_payments.create_index([("status", 1), ("created_at", -1)])
    await db.manual_payments.create_index([("user_id", 1), ("created_at", -1)])
    await db.manual_payments.create_index([("channel_id", 1), ("utr", 1)], unique=True)
    await db.withdrawals.create_index([("status", 1), ("created_at", -1)])
    await db.withdrawals.create_index([("user_id", 1), ("created_at", -1)])
    await db.spin_log.create_index([("user_id", 1), ("created_at", -1)])
    await db.audit_logs.create_index([("created_at", -1)])

    # Seed admin — REQUIRES env vars in production (no fallback secrets).
    admin_email = os.environ.get("ADMIN_EMAIL", "").lower().strip()
    admin_password = os.environ.get("ADMIN_PASSWORD", "")
    if not admin_email or not admin_password:
        logger.warning("ADMIN_EMAIL / ADMIN_PASSWORD not configured — skipping admin seeding")
    else:
        if len(admin_password) < 8:
            logger.warning("ADMIN_PASSWORD is shorter than 8 chars — please rotate it immediately.")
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
                "referral_code": await _unique_referral_code(),
                "created_at": datetime.now(timezone.utc),
            })
            logger.info("Admin seeded: %s", admin_email)
        elif existing.get("role") != "admin":
            await db.users.update_one({"_id": existing["_id"]}, {"$set": {"role": "admin"}})

    # Seed the ROOT MANAGER account — referral code `000000009`.
    # Every new signup WITHOUT a referral code is auto-placed under this manager.
    MANAGER_REF_CODE = "000000009"
    MANAGER_EMAIL = os.environ.get("MANAGER_EMAIL", "manager@coinclash.local")
    MANAGER_USERNAME = os.environ.get("MANAGER_USERNAME", "manager")
    existing_mgr = await db.users.find_one({"referral_code": MANAGER_REF_CODE})
    if not existing_mgr:
        # If a user already has the manager email but wrong code, fix that
        by_email = await db.users.find_one({"email": MANAGER_EMAIL.lower().strip()})
        if by_email:
            await db.users.update_one({"_id": by_email["_id"]},
                                      {"$set": {"referral_code": MANAGER_REF_CODE, "role": "manager"}})
            logger.info("Manager updated with code %s on existing user %s", MANAGER_REF_CODE, MANAGER_EMAIL)
        else:
            await db.users.insert_one({
                "email": MANAGER_EMAIL.lower().strip(),
                "username": MANAGER_USERNAME,
                "username_lower": MANAGER_USERNAME.lower(),
                "password_hash": hash_password(secrets.token_hex(16)),  # unloggable
                "coins": 0,
                "wins": 0,
                "losses": 0,
                "role": "manager",
                "referral_code": MANAGER_REF_CODE,
                "created_at": datetime.now(timezone.utc),
                "is_root_manager": True,
            })
            logger.info("Root manager seeded with code %s", MANAGER_REF_CODE)

    # Backfill referral codes for legacy users
    async for u in db.users.find({"referral_code": {"$exists": False}, "role": {"$ne": "bot"}}):
        await db.users.update_one({"_id": u["_id"]}, {"$set": {"referral_code": await _unique_referral_code()}})

    # Ensure house bot and demo bets
    await get_bot_user()
    await ensure_demo_bets()

    # Seed default manual recharge channel if none exists
    if await db.payment_channels.count_documents({}) == 0:
        await db.payment_channels.insert_one({
            "name": "UPI Recharge",
            "type": "manual_upi",
            "enabled": True,
            "display_order": 0,
            "qr_image_url": None,
            "upi_id": "your-upi@bank",
            "account_name": "Loomix",
            "instructions": "Scan the QR or pay to the UPI ID above, then enter the UTR (12-digit transaction ID) from your payment app. Coins will be credited after admin approval (usually within 5 minutes).",
            "min_amount": 100,
            "max_amount": 100000,
            "fixed_amounts": [100, 500, 1000, 2000, 5000, 10000],
            "created_at": datetime.now(timezone.utc),
        })
        logger.info("Default Manual Recharge channel seeded")

    # Background jobs run on ONE replica only (Mongo leader lock); events + settings sync on all.
    asyncio.create_task(_leader_supervisor())
    asyncio.create_task(_event_relay())
    asyncio.create_task(_settings_sync())
    await db.manager_salaries.create_index([("manager_id", 1), ("month", 1)], unique=True)
    await db.manager_invites.create_index("code", unique=True)
    await db.usdt_incoming.create_index("txid", unique=True)
    await db.casino_rounds.create_index("key", unique=True)
    await db.casino_players.create_index("user_id", unique=True)
    await db.casino_sessions.create_index([("user_id", 1), ("status", 1)])
    await db.casino_players.create_index("player_no", unique=True)
    await db.casino_rounds.create_index([("user_id", 1), ("created_at", -1)])
    await db.usdt_incoming.create_index([("matched_payment_id", 1), ("created_at", -1)])
    await db.manual_payments.create_index([("channel_id", 1), ("status", 1), ("pay_micro", 1)])
    await db.event_ring.create_index("seq")
    for fld in ("referred_by_user_id", "upline_l2_user_id", "upline_l3_user_id", "role"):
        await db.users.create_index(fld)
    await db.lottery_bets.create_index([("user_id", 1), ("settled", 1), ("created_at", -1)])
    await db.lottery_bets.create_index([("period_id", 1), ("settled", 1)])
    await db.game_plays.create_index([("user_id", 1), ("_id", -1)])
    await db.mines_sessions.create_index([("user_id", 1), ("_id", -1)])
    await db.withdrawals.create_index([("user_id", 1), ("status", 1)])
    await db.manual_payments.create_index([("user_id", 1), ("status", 1)])


def _start_leader_tasks() -> list:
    tasks = [asyncio.create_task(_period_engine_for(g)) for g in LOTTERY_GAMES.keys()]
    tasks += [asyncio.create_task(c()) for c in (
        _midnight_commission_scheduler, _expire_unused_first_deposit_bonuses,
        _usdt_deposit_poller, _backfill_deposit_totals, _bep20_deposit_poller)]
    return tasks


async def _leader_supervisor():
    tasks: list = []
    last_ok = datetime.now(timezone.utc)
    while True:
        now = datetime.now(timezone.utc)
        try:
            await db.locks.update_one(
                {"_id": "scheduler", "$or": [{"owner": INSTANCE_ID}, {"expires_at": {"$lt": now}}]},
                {"$set": {"owner": INSTANCE_ID, "expires_at": now + timedelta(seconds=30)}}, upsert=True)
            leader = True
            last_ok = now
        except DuplicateKeyError:
            leader = False
        except Exception:
            logger.exception("Leader lock error")
            leader = bool(tasks) and (now - last_ok) < timedelta(seconds=20)
        if leader and not tasks:
            logger.info("Instance %s is now the scheduler leader", INSTANCE_ID[:8])
            tasks = _start_leader_tasks()
        elif not leader and tasks:
            logger.warning("Instance %s lost scheduler leadership", INSTANCE_ID[:8])
            for t in tasks:
                t.cancel()
            tasks = []
        await asyncio.sleep(10)


async def _event_relay():
    c = await db.counters.find_one({"_id": "event_seq"})
    last = (c or {}).get("seq", 0)
    seen: set = set()
    while True:
        try:
            async for ev in db.event_ring.find({"seq": {"$gt": last - 50}}).sort("seq", 1).limit(EVENT_RING_SLOTS):
                if ev["seq"] in seen:
                    continue
                seen.add(ev["seq"])
                last = max(last, ev["seq"])
                if ev.get("origin") != INSTANCE_ID:
                    _deliver_local(ev["msg"])
            seen = {x for x in seen if x > last - 100}
        except Exception:
            logger.exception("Event relay error")
        await asyncio.sleep(1)


async def _settings_sync():
    while True:
        await asyncio.sleep(20)
        try:
            await load_game_rtp()
            await load_app_settings()
        except Exception:
            logger.exception("Settings sync error")


# ---------------------------------------------------------------------------
# USDT TRC-20 auto-deposit detection
# ---------------------------------------------------------------------------
USDT_TRC20_CONTRACT = os.environ.get("USDT_TRC20_CONTRACT", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t")
TRONGRID_BASE_URL = os.environ.get("TRONGRID_BASE_URL", "https://api.trongrid.io")
TRONGRID_API_KEY = os.environ.get("TRONGRID_API_KEY", "")
USDT_POLL_INTERVAL = int(os.environ.get("USDT_POLL_INTERVAL_SECONDS", "30"))
USDT_INR_RATE = float(os.environ.get("USDT_INR_RATE", "83"))  # 1 USDT credit to balance, ₹ rate for display
# Fixed bonus % for ALL crypto deposits (USDT TRC-20, NOWPayments). Stackable
# rewards / pro promos can be added on top via separate settings if needed.
CRYPTO_RECHARGE_BONUS_PERCENT = float(os.environ.get("CRYPTO_RECHARGE_BONUS_PERCENT", "2"))

# NOWPayments — admin pastes the API key + IPN secret in payment_channels.gateway_config
NOWPAYMENTS_BASE_URL = os.environ.get("NOWPAYMENTS_BASE_URL", "https://api.nowpayments.io/v1")


async def _credit_approved_usdt(payment: dict, onchain: dict, source: str = "TronGrid") -> None:
    """Auto-approve a pending USDT manual_payment matched to an on-chain transfer.
    Mirrors the admin-approve crediting (excluding first-deposit bonus to keep
    bonus tied to INR recharges; admins can review if needed)."""
    try:
        uid = ObjectId(payment["user_id"])
    except Exception:
        return False
    # Convert USDT amount → coins (₹). 1 USDT = USDT_INR_RATE coins.
    base_credit = int(round(int(payment.get("amount", 0)) * USDT_INR_RATE))
    bonus_credit = int(round(base_credit * CRYPTO_RECHARGE_BONUS_PERCENT / 100))
    coins_credit = base_credit + bonus_credit
    if coins_credit <= 0:
        return False
    res = await db.manual_payments.update_one(
        {"_id": payment["_id"], "status": {"$in": ["pending", "awaiting"]}},
        {"$set": {
            "status": "approved",
            "reviewer_id": f"system-{source.lower()}-poller",
            "reviewer_username": f"auto-{source.lower()}-poller",
            "reviewed_at": datetime.now(timezone.utc),
            "review_note": f"Auto-approved via {source} + {CRYPTO_RECHARGE_BONUS_PERCENT}% crypto bonus",
            "onchain": onchain,
            "first_deposit_bonus_credited": 0,
            "crypto_bonus_credited": bonus_credit,
            "crypto_bonus_percent": CRYPTO_RECHARGE_BONUS_PERCENT,
            "credited_coins": coins_credit,
        }},
    )
    if res.modified_count == 0:
        return False
    await _audit_log({"_id": "system", "username": f"auto-{source.lower()}", "role": "system"},
                     "recharge_auto_credit", {"payment_id": str(payment["_id"]), "amount": payment.get("amount"),
                                              "currency": "usdt", "user_id": payment["user_id"],
                                              "coins": coins_credit, "tx": onchain.get("tx_hash")})
    await db.users.update_one({"_id": uid}, {"$inc": {"coins": coins_credit, "withdraw_unlock_required": bonus_credit}})
    if bonus_credit > 0:
        await _add_bonus_playthrough(uid, bonus_credit)
    await _on_deposit_credited(uid, base_credit)
    try:
        await _maybe_first_deposit_bonus(uid, base_credit)
    except Exception:
        logger.exception("first deposit bonus failed (usdt)")
    dep_user = await db.users.find_one({"_id": uid})
    if dep_user:
        try:
            await _award_qualified_referral(dep_user, base_credit)
        except Exception:
            logger.exception("award qualified referral failed (usdt)")
    bonus_msg = f" (incl. {CRYPTO_RECHARGE_BONUS_PERCENT}% crypto bonus +₹{bonus_credit:,})" if bonus_credit > 0 else ""
    await create_notification(
        payment["user_id"], "recharge_approved",
        f"Your USDT recharge of ${payment['amount']} auto-credited as ₹{coins_credit:,}{bonus_msg} ✓",
        {"amount": payment["amount"], "currency": "usdt", "coins": coins_credit,
         "bonus": bonus_credit, "bonus_percent": CRYPTO_RECHARGE_BONUS_PERCENT,
         "channel": payment.get("channel_name"), "txid": payment.get("utr")},
    )
    logger.info("USDT auto-credit: payment=%s user=%s coins=%s (incl. %s bonus) tx=%s",
                payment["_id"], payment["user_id"], coins_credit, bonus_credit, payment.get("utr"))
    return True


async def _fetch_tron_trc20_transfers(address: str, min_timestamp_ms: int | None = None) -> list[dict]:
    """Fetch confirmed TRC-20 USDT transfers TO the given address since min_timestamp_ms."""
    if not address:
        return []
    headers = {}
    if os.environ.get("TRONGRID_API_KEY"):
        headers["TRON-PRO-API-KEY"] = os.environ["TRONGRID_API_KEY"]
    params = {
        "only_confirmed": "true",
        "contract_address": USDT_TRC20_CONTRACT,
        "limit": 50,
    }
    if min_timestamp_ms is not None:
        params["min_timestamp"] = int(min_timestamp_ms)
    url = f"{TRONGRID_BASE_URL}/v1/accounts/{address}/transactions/trc20"
    try:
        async with httpx.AsyncClient(timeout=15.0, headers=headers) as cli:
            r = await cli.get(url, params=params)
            if r.status_code != 200:
                logger.warning("TronGrid %s returned %s: %s", address, r.status_code, r.text[:200])
                return []
            j = r.json()
            return j.get("data", []) or []
    except Exception as e:
        logger.warning("TronGrid fetch failed for %s: %s", address, e)
        return []


USDT_FAST_POLL_SECONDS = 8


async def _record_trc20_transfer(ch: dict, tr: dict) -> None:
    addr = ch["usdt_address"]
    txid = (tr.get("transaction_id") or tr.get("transactionHash") or "").lower()
    if not txid or tr.get("to") != addr:
        return
    if tr.get("contract_address") and tr["contract_address"] != USDT_TRC20_CONTRACT:
        return
    raw = int(tr.get("value") or 0)
    try:
        await db.usdt_incoming.insert_one({
            "txid": txid, "network": "TRC-20", "address": addr, "channel_id": str(ch["_id"]),
            "amount_raw": raw, "amount_usdt": raw / 1_000_000, "from": tr.get("from"),
            "block_timestamp": int(tr.get("block_timestamp") or 0),
            "matched_payment_id": None, "created_at": datetime.now(timezone.utc),
        })
    except DuplicateKeyError:
        pass
    await _try_match_incoming(txid)


async def _try_match_incoming(txid: str) -> bool:
    """Match a recorded on-chain transfer to a txid-submitted payment or an exact-amount order."""
    inc = await db.usdt_incoming.find_one({"txid": txid, "matched_payment_id": None})
    if not inc:
        return False
    payment = await db.manual_payments.find_one({
        "utr": {"$regex": f"^{re.escape(txid)}$", "$options": "i"},
        "currency": "usdt", "status": "pending", "channel_id": inc["channel_id"]})
    if payment and inc["amount_usdt"] + 0.01 < float(payment.get("amount", 0)):
        logger.info("USDT payment %s under-funded: chain=%s claim=%s", payment["_id"], inc["amount_usdt"], payment["amount"])
        return False
    if not payment:
        payment = await db.manual_payments.find_one({
            "status": {"$in": ["awaiting", "expired"]}, "kind": "usdt_order",
            "channel_id": inc["channel_id"], "pay_micro": inc["amount_raw"],
            "created_at": {"$gte": datetime.now(timezone.utc) - timedelta(hours=24)},
        }, sort=[("created_at", -1)])
        if payment and payment["status"] == "expired":
            await db.manual_payments.update_one({"_id": payment["_id"], "status": "expired"},
                                                {"$set": {"status": "awaiting"}})
    if not payment:
        return False
    claim = await db.usdt_incoming.update_one({"_id": inc["_id"], "matched_payment_id": None},
                                              {"$set": {"matched_payment_id": str(payment["_id"])}})
    if claim.modified_count == 0:
        return False
    ok = await _credit_approved_usdt(payment, {
        "tx_hash": txid, "from": inc.get("from"), "to": inc["address"],
        "amount_usdt": inc["amount_usdt"], "amount_raw": inc["amount_raw"],
        "block_timestamp": inc.get("block_timestamp"),
        "confirmed_at": datetime.now(timezone.utc).isoformat(),
    })
    if not ok:
        await db.usdt_incoming.update_one({"_id": inc["_id"]}, {"$set": {"matched_payment_id": None}})
    return bool(ok)


async def _usdt_deposit_poller():
    """Background task: every USDT_POLL_INTERVAL seconds, for every active
    manual_usdt channel, fetch new TRC-20 transfers to its address and
    auto-approve any pending manual_payment whose UTR field matches the txid.
    """
    await asyncio.sleep(12)
    logger.info("USDT TRC-20 auto-deposit poller started (interval=%ss, contract=%s)",
                USDT_POLL_INTERVAL, USDT_TRC20_CONTRACT)
    while True:
        try:
            channels = await db.payment_channels.find({
                "type": "manual_usdt",
                "enabled": True,
                "usdt_network": {"$ne": "BEP-20"},
            }).to_list(length=100)
            for ch in channels:
                addr = ch.get("usdt_address")
                if not addr:
                    continue
                # cursor: highest block_timestamp we've processed for this address
                cursor_doc = await db.tron_address_cursors.find_one({"address": addr})
                min_ts = cursor_doc.get("last_block_ts") if cursor_doc else None
                transfers = await _fetch_tron_trc20_transfers(addr, min_timestamp_ms=min_ts)
                if not transfers:
                    continue
                new_max = min_ts or 0
                for tr in transfers:
                    ts = int(tr.get("block_timestamp") or 0)
                    if ts > new_max:
                        new_max = ts
                    await _record_trc20_transfer(ch, tr)
                if new_max and new_max != (min_ts or 0):
                    await db.tron_address_cursors.update_one(
                        {"address": addr},
                        {"$set": {"address": addr, "last_block_ts": new_max,
                                  "updated_at": datetime.now(timezone.utc)}},
                        upsert=True,
                    )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("USDT auto-deposit poller error")
        try:
            await db.manual_payments.update_many(
                {"status": "awaiting", "expires_at": {"$lt": datetime.now(timezone.utc) - timedelta(minutes=10)}},
                {"$set": {"status": "expired", "review_note": "No matching payment received in time"}})
            busy = await db.manual_payments.count_documents({"status": {"$in": ["awaiting", "pending"]}, "currency": "usdt"})
        except Exception:
            busy = 0
        await asyncio.sleep(USDT_FAST_POLL_SECONDS if busy else USDT_POLL_INTERVAL)


# ---------------------------------------------------------------------------
# USDT BEP-20 auto-deposit verification (BSC public JSON-RPC, no API key)
# ---------------------------------------------------------------------------
BSC_RPC_URL = os.environ["BSC_RPC_URL"]
USDT_BEP20_CONTRACT = os.environ["USDT_BEP20_CONTRACT"].lower()
BEP20_MIN_CONFIRMATIONS = int(os.environ["BEP20_MIN_CONFIRMATIONS"])
ERC20_TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"


async def _bsc_rpc(cli: httpx.AsyncClient, method: str, params: list):
    r = await cli.post(BSC_RPC_URL, json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
    r.raise_for_status()
    return r.json().get("result")


def _bep20_usdt_received(receipt: dict, to_addr: str) -> float:
    """Sum USDT (18 decimals) transferred to `to_addr` inside a tx receipt."""
    want_topic = "0x" + to_addr.lower()[2:].rjust(64, "0")
    total = 0
    for log in receipt.get("logs") or []:
        topics = [t.lower() for t in log.get("topics") or []]
        if (log.get("address", "").lower() == USDT_BEP20_CONTRACT and len(topics) == 3
                and topics[0] == ERC20_TRANSFER_TOPIC and topics[2] == want_topic):
            total += int(log.get("data") or "0x0", 16)
    return total / (10 ** 18)


async def _verify_bep20_payment(cli: httpx.AsyncClient, payment: dict, head_block: int) -> None:
    ch = await db.payment_channels.find_one({"_id": ObjectId(payment["channel_id"])})
    if not ch or not ch.get("usdt_address"):
        return
    receipt = await _bsc_rpc(cli, "eth_getTransactionReceipt", [payment["utr"]])
    if not receipt or receipt.get("status") != "0x1":
        return
    confirmations = head_block - int(receipt["blockNumber"], 16) + 1
    if confirmations < BEP20_MIN_CONFIRMATIONS:
        return
    received = _bep20_usdt_received(receipt, ch["usdt_address"])
    if received + 0.01 < float(payment.get("amount", 0)):
        logger.info("BEP20 payment %s under-funded: chain=%s claim=%s", payment["_id"], received, payment["amount"])
        return
    await _credit_approved_usdt(payment, {
        "tx_hash": payment["utr"], "network": "BEP-20", "to": ch["usdt_address"],
        "amount_usdt": received, "block_number": int(receipt["blockNumber"], 16),
        "confirmations": confirmations, "confirmed_at": datetime.now(timezone.utc).isoformat(),
    }, source="BSC")


async def _bep20_deposit_poller():
    """Every USDT_POLL_INTERVAL seconds, verify pending BEP-20 deposits by tx hash."""
    await asyncio.sleep(15)
    logger.info("USDT BEP-20 verifier started (rpc=%s)", BSC_RPC_URL)
    while True:
        try:
            pending = await db.manual_payments.find({
                "currency": "usdt", "network": "BEP-20", "status": "pending",
            }).to_list(length=200)
            if pending:
                async with httpx.AsyncClient(timeout=15.0) as cli:
                    head_block = int(await _bsc_rpc(cli, "eth_blockNumber", []), 16)
                    for p in pending:
                        try:
                            await _verify_bep20_payment(cli, p, head_block)
                        except Exception as e:
                            logger.warning("BEP20 verify failed for %s: %s", p["_id"], e)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("BEP20 deposit poller error")
        await asyncio.sleep(USDT_POLL_INTERVAL)



@app.on_event("shutdown")
async def on_shutdown():
    try:
        await db.locks.update_one({"_id": "scheduler", "owner": INSTANCE_ID},
                                  {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}})
    except Exception:
        pass
    client.close()


# ---------------------------------------------------------------------------
# Admin-editable app settings (money limits + API keys); DB overrides .env
# ---------------------------------------------------------------------------
APP_SETTING_NUMS = {
    "withdraw_min": ("WITHDRAW_MIN", int, 1, 10_000_000, "Minimum withdrawal (₹)"),
    "withdraw_max": ("WITHDRAW_MAX", int, 1, 100_000_000, "Maximum withdrawal (₹)"),
    "usdt_inr_rate": ("USDT_INR_RATE", float, 1, 1000, "1 USDT credits ₹"),
    "crypto_bonus_percent": ("CRYPTO_RECHARGE_BONUS_PERCENT", float, 0, 50, "USDT recharge bonus %"),
    "qualified_deposit_min": ("QUALIFIED_DEPOSIT_MIN", int, 1, 10_000_000, "Qualified first deposit (₹)"),
    "high_winner_threshold": ("HIGH_WINNER_PROFIT_THRESHOLD", int, 1, 100_000_000, "High-winner alert at profit (₹)"),
}
APP_SETTING_KEYS = {
    "TRONGRID_API_KEY": "TronGrid key (USDT TRC-20 auto deposits)",
    "ANTHROPIC_API_KEY": "Claude AI key (support chat & admin assistant)",
    "CASINO_API_TOKEN": "Casino API token",
    "CASINO_API_SECRET": "Casino API secret (32 characters)",
}
AI_FACTS: dict = {}
REFERRAL_DOMAINS: List[str] = []
_DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$")


def _sync_ai_facts():
    AI_FACTS.update(rate=int(USDT_INR_RATE), bonus=CRYPTO_RECHARGE_BONUS_PERCENT, wmin=WITHDRAW_MIN, wmax=WITHDRAW_MAX)


_sync_ai_facts()


async def load_app_settings():
    doc = await db.settings.find_one({"_id": "app_settings"}) or {}
    g = globals()
    for k, v in (doc.get("numbers") or {}).items():
        if k in APP_SETTING_NUMS:
            name, typ = APP_SETTING_NUMS[k][:2]
            g[name] = typ(v)
    for k, v in (doc.get("keys") or {}).items():
        if k in APP_SETTING_KEYS and v:
            os.environ[k] = v
    REFERRAL_DOMAINS[:] = doc.get("referral_domains") or []
    _sync_ai_facts()


settings_api = APIRouter(prefix="/api")


class AppSettingsIn(BaseModel):
    numbers: Dict[str, float] = {}
    keys: Dict[str, str] = {}
    referral_domains: Optional[List[str]] = None


def _app_settings_view(doc: dict) -> dict:
    g, admin_keys = globals(), (doc.get("keys") or {})
    return {
        "numbers": [{"key": k, "label": lab, "value": g[name], "min": lo, "max": hi, "integer": typ is int}
                    for k, (name, typ, lo, hi, lab) in APP_SETTING_NUMS.items()],
        "keys": [{"key": k, "label": lab, "set": bool(os.environ.get(k)),
                  "last4": (os.environ.get(k) or "")[-4:], "source": "admin" if admin_keys.get(k) else "server"}
                 for k, lab in APP_SETTING_KEYS.items()],
        "referral_domains": doc.get("referral_domains") or [],
    }


@settings_api.get("/admin/app-settings")
async def admin_get_app_settings(admin=Depends(get_admin_user)):
    return _app_settings_view(await db.settings.find_one({"_id": "app_settings"}) or {})


@settings_api.put("/admin/app-settings")
async def admin_set_app_settings(payload: AppSettingsIn, admin=Depends(get_admin_user)):
    nums, keys = {}, {}
    for k, v in payload.numbers.items():
        if k not in APP_SETTING_NUMS:
            raise HTTPException(status_code=400, detail=f"Unknown setting: {k}")
        _, typ, lo, hi, lab = APP_SETTING_NUMS[k]
        if not (lo <= v <= hi):
            raise HTTPException(status_code=400, detail=f"{lab} must be between {lo} and {hi}")
        nums[k] = typ(v)
    wmin = nums.get("withdraw_min", WITHDRAW_MIN)
    wmax = nums.get("withdraw_max", WITHDRAW_MAX)
    if wmin > wmax:
        raise HTTPException(status_code=400, detail="Minimum withdrawal cannot be above the maximum")
    for k, v in payload.keys.items():
        v = (v or "").strip()
        if k not in APP_SETTING_KEYS:
            raise HTTPException(status_code=400, detail=f"Unknown key: {k}")
        if not v:
            continue
        if len(v) < 8 or any(c.isspace() for c in v):
            raise HTTPException(status_code=400, detail=f"{APP_SETTING_KEYS[k]} looks invalid")
        if k == "CASINO_API_SECRET" and len(v) != 32:
            raise HTTPException(status_code=400, detail="Casino API secret must be exactly 32 characters")
        keys[k] = v
    sets = {**{f"numbers.{k}": v for k, v in nums.items()}, **{f"keys.{k}": v for k, v in keys.items()}}
    if payload.referral_domains is not None:
        domains = []
        for d in payload.referral_domains:
            d = re.sub(r"^https?://", "", (d or "").strip().lower()).split("/")[0]
            if not d:
                continue
            if not _DOMAIN_RE.match(d):
                raise HTTPException(status_code=400, detail=f"'{d}' is not a valid domain")
            if d not in domains:
                domains.append(d)
        if len(domains) > 10:
            raise HTTPException(status_code=400, detail="At most 10 referral domains")
        sets["referral_domains"] = domains
    if sets:
        sets["updated_at"] = datetime.now(timezone.utc)
        await db.settings.update_one({"_id": "app_settings"}, {"$set": sets}, upsert=True)
    doc = await db.settings.find_one({"_id": "app_settings"}) or {}
    await load_app_settings()
    await _audit_log(admin, "app_settings_update",
                     {"numbers": nums, "keys_changed": {k: "…" + v[-4:] for k, v in keys.items()},
                      "referral_domains": payload.referral_domains})
    return _app_settings_view(doc)


@settings_api.get("/site-config")
async def public_site_config():
    return {"referral_domains": REFERRAL_DOMAINS, "house_code": ROOT_MANAGER_CODE}


@settings_api.get("/bonuses")
async def public_bonuses():
    fdb = await get_first_deposit_bonus()
    ref = await get_referral_program()
    spin_vals = [s["value"] for s in SPIN_SEGMENTS]
    charts, news = [], []
    charts.append({"id": "signup", "title": "Sign-up bonus", "headline": f"₹{STARTER_COINS:,}",
                   "note": "Credited once when you create your account.", "rows": []})
    news.append(f"New players get a ₹{STARTER_COINS:,} sign-up bonus")
    if fdb["enabled"]:
        charts.append({"id": "first_deposit", "title": "First recharge bonus", "headline": f"+{fdb['percent']:g}%",
                       "note": "One time, on your first recharge within 30 days of joining.", "to": "/wallet",
                       "rows": [["Minimum recharge", f"₹{fdb['min_deposit']:,}"], ["Maximum bonus", f"₹{fdb['max_bonus']:,}"]]})
        news.append(f"+{fdb['percent']:g}% on your first recharge, up to ₹{fdb['max_bonus']:,}")
    if CRYPTO_RECHARGE_BONUS_PERCENT > 0:
        charts.append({"id": "usdt", "title": "USDT recharge bonus", "headline": f"+{CRYPTO_RECHARGE_BONUS_PERCENT:g}%",
                       "note": "Added on every USDT recharge.", "to": "/wallet",
                       "rows": [["Rate", f"1 USDT = ₹{USDT_INR_RATE:g}"]]})
        news.append(f"+{CRYPTO_RECHARGE_BONUS_PERCENT:g}% extra on every USDT recharge")
    charts.append({"id": "daily", "title": "Daily check-in", "headline": f"₹{sum(DAILY_BONUS_LADDER):,} / week",
                   "note": "Claim once a day. Missing a day restarts the streak.",
                   "rows": [[f"Day {i + 1}", f"₹{a:,}"] for i, a in enumerate(DAILY_BONUS_LADDER)]})
    news.append(f"Daily check-in pays up to ₹{sum(DAILY_BONUS_LADDER):,} a week")
    charts.append({"id": "spin", "title": "Lucky spin", "headline": f"₹{min(spin_vals)} to ₹{max(spin_vals)}",
                   "note": "1 free spin every 24 hours. Exact odds are on the Fairness page.", "to": "/fairness", "rows": []})
    charts.append({"id": "milestones", "title": "Invite rewards", "headline": f"Up to ₹{max(m['reward'] for m in ref['milestones']):,}",
                   "note": f"A friend counts once they recharge ₹{ref['valid_min_deposit']:,} or more and play.", "to": "/promotions",
                   "rows": [[f"{m['friends']} friend{'s' if m['friends'] > 1 else ''}", f"₹{m['reward']:,}"] for m in ref["milestones"]]})
    news.append(f"Invite friends and earn up to ₹{max(m['reward'] for m in ref['milestones']):,} in rewards")
    pct = ref["commission_pct"]
    charts.append({"id": "commission", "title": "Team commission", "headline": " / ".join(f"{float(pct[l]):g}%" for l in ("1", "2", "3")),
                   "note": "Earned on your team's play, credited daily at 00:00 IST.", "to": "/promotions/rebate",
                   "rows": [[f"Level {l}", f"{float(pct[l]):g}%"] for l in ("1", "2", "3")]})
    charts.append({"id": "vip", "title": "VIP levels", "headline": f"{len(VIP_TIERS)} levels",
                   "note": "Level is based on how much you play each day. Top levels get priority withdrawals.",
                   "rows": [[t["name"], f"₹{t['min_wagered']:,} played today" + (" · priority withdrawal" if t["perks"]["withdraw_priority"] else "")]
                            for t in VIP_TIERS]})
    return {"charts": charts, "announcements": news,
            "terms": "Bonus money must be played through before it can be withdrawn."}


app.include_router(settings_api)

from ai_assistant import build_ai_router  # noqa: E402

app.include_router(build_ai_router(
    db, get_current_user, get_admin_user, get_support_config, AI_FACTS,
), prefix="/api")

from casino import build_casino_router  # noqa: E402

app.include_router(build_casino_router(db, get_current_user, get_admin_user, _audit_log), prefix="/api")

from admin_insights import build_insights_router  # noqa: E402

app.include_router(build_insights_router(db, get_admin_user), prefix="/api")
