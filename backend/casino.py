import base64
import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone

import httpx
from bson import ObjectId
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

logger = logging.getLogger("loomix.casino")
CATALOG_TTL = timedelta(hours=6)


class CasinoSettingsIn(BaseModel):
    enabled: bool


class LaunchIn(BaseModel):
    game_uid: str = Field(min_length=1, max_length=32)
    game_name: str | None = Field(default=None, max_length=120)


def _secret() -> bytes:
    s = os.environ.get("CASINO_API_SECRET", "")
    if len(s.encode()) != 32:
        raise HTTPException(status_code=503, detail="Casino is not configured yet")
    return s.encode()


def encrypt(plain: str, key: bytes) -> str:
    p = padding.PKCS7(128).padder()
    data = p.update(plain.encode()) + p.finalize()
    enc = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
    return base64.b64encode(enc.update(data) + enc.finalize()).decode()


def decrypt(b64: str, key: bytes) -> str:
    dec = Cipher(algorithms.AES(key), modes.ECB()).decryptor()
    raw = dec.update(base64.b64decode(b64)) + dec.finalize()
    u = padding.PKCS7(128).unpadder()
    return (u.update(raw) + u.finalize()).decode()


def _num(v) -> float:
    try:
        return float(v or 0)
    except (TypeError, ValueError):
        return 0.0


def build_casino_router(db, get_current_user, get_admin_user, audit_log) -> APIRouter:
    r = APIRouter()

    async def _enabled() -> bool:
        doc = await db.settings.find_one({"_id": "casino"})
        return bool(doc.get("enabled", True)) if doc else True

    async def _cached(key: str, url: str, params: dict | None = None) -> dict:
        doc = await db.casino_cache.find_one({"_id": key})
        now = datetime.now(timezone.utc)
        if doc and doc["fetched_at"].replace(tzinfo=timezone.utc) > now - CATALOG_TTL:
            return doc["data"]
        try:
            async with httpx.AsyncClient(timeout=15) as c:
                res = await c.get(url, params=params)
                data = res.json()
        except Exception:
            logger.exception("Casino catalog fetch failed")
            if doc:
                return doc["data"]
            raise HTTPException(status_code=400, detail="Game catalog is unavailable, try again shortly")
        await db.casino_cache.update_one({"_id": key}, {"$set": {"data": data, "fetched_at": now}}, upsert=True)
        return data

    async def _player_no(user_id: str) -> int:
        doc = await db.casino_players.find_one({"user_id": user_id})
        if doc:
            return doc["player_no"]
        ctr = await db.counters.find_one_and_update({"_id": "casino_player_no"}, {"$inc": {"seq": 1}},
                                                    upsert=True, return_document=True)
        no = 100000 + ctr["seq"]
        try:
            await db.casino_players.insert_one({"user_id": user_id, "player_no": no})
        except DuplicateKeyError:
            return (await db.casino_players.find_one({"user_id": user_id}))["player_no"]
        return no

    async def _settle(user_id: str) -> int:
        """Close the active casino session and return its remaining balance to Loomix."""
        sess = await db.casino_sessions.find_one_and_update(
            {"user_id": user_id, "status": "active"},
            {"$set": {"status": "settled", "settled_at": datetime.now(timezone.utc)}})
        if not sess:
            return 0
        amount = max(0, int(round(sess["seed"] + sess.get("net", 0))))
        if amount:
            await db.users.update_one({"_id": ObjectId(user_id)}, {"$inc": {"coins": amount}})
        await db.casino_sessions.update_one({"_id": sess["_id"]}, {"$set": {"returned": amount}})
        return amount

    @r.get("/casino/providers")
    async def casino_providers(user=Depends(get_current_user)):
        data = await _cached("providers", f"{os.environ['CASINO_CATALOG_URL']}/")
        return {"providers": [{"brand_id": str(g["brand_id"]), "name": g.get("brand_title"), "logo": g.get("logo")}
                              for g in data.get("games", [])]}

    @r.get("/casino/games")
    async def casino_games(brand_id: str, user=Depends(get_current_user)):
        if not brand_id.isdigit():
            raise HTTPException(status_code=400, detail="Invalid provider")
        data = await _cached(f"brand:{brand_id}", f"{os.environ['CASINO_CATALOG_URL']}/brands/", {"brand_id": brand_id})
        return {"games": [{"game_uid": str(g["game_code"]), "name": g.get("game_name"), "category": g.get("category"),
                           "img": g.get("game_img")} for g in data.get("games", [])]}

    @r.get("/casino/status")
    async def casino_status(user=Depends(get_current_user)):
        ready = bool(os.environ.get("CASINO_API_TOKEN")) and len(os.environ.get("CASINO_API_SECRET", "")) == 32
        return {"ready": ready, "mode": os.environ.get("CASINO_ENV", "test"), "enabled": await _enabled()}

    @r.get("/admin/casino/settings")
    async def admin_casino_settings(admin=Depends(get_admin_user)):
        return {"enabled": await _enabled(), "mode": os.environ.get("CASINO_ENV", "test"),
                "open_sessions": await db.casino_sessions.count_documents({"status": "active"})}

    @r.put("/admin/casino/settings")
    async def admin_update_casino_settings(payload: CasinoSettingsIn, admin=Depends(get_admin_user)):
        await db.settings.update_one({"_id": "casino"}, {"$set": {
            "enabled": payload.enabled, "updated_at": datetime.now(timezone.utc),
            "updated_by": admin.get("username")}}, upsert=True)
        await audit_log(admin, "casino_unlock" if payload.enabled else "casino_lock", {"enabled": payload.enabled})
        return {"enabled": payload.enabled}

    @r.post("/casino/launch")
    async def casino_launch(payload: LaunchIn, user=Depends(get_current_user)):
        if os.environ.get("CASINO_ENV") != "test":
            raise HTTPException(status_code=503, detail="Live casino mode is locked")
        if not await _enabled():
            raise HTTPException(status_code=403, detail="Casino is closed right now")
        key = _secret()
        token = os.environ.get("CASINO_API_TOKEN")
        if not token:
            raise HTTPException(status_code=503, detail="Casino is not configured yet")
        uid = str(user["_id"])
        await _settle(uid)
        before = await db.users.find_one_and_update({"_id": user["_id"], "coins": {"$gt": 0}}, {"$set": {"coins": 0}})
        if not before:
            raise HTTPException(status_code=400, detail="Add balance to play casino games")
        balance = int(before.get("coins", 0))
        player_no = await _player_no(uid)
        now = datetime.now(timezone.utc)
        sess = await db.casino_sessions.insert_one({
            "user_id": uid, "player_no": player_no, "seed": balance, "net": 0, "status": "starting",
            "game_uid": payload.game_uid, "game_name": payload.game_name, "created_at": now, "last_event_at": now})

        async def _abort(detail: str):
            await db.casino_sessions.update_one({"_id": sess.inserted_id}, {"$set": {"status": "failed"}})
            await db.users.update_one({"_id": user["_id"]}, {"$inc": {"coins": balance}})
            raise HTTPException(status_code=400, detail=detail)

        base = os.environ["FRONTEND_URL"].rstrip("/")
        plain = {
            "user_id": player_no, "balance": balance, "game_uid": payload.game_uid, "token": token,
            "timestamp": int(time.time() * 1000), "return": f"{base}/casino",
            "callback": f"{base}/api/casino/callback", "language": "en",
            "currency_code": os.environ.get("CASINO_CURRENCY", "INR"),
        }
        try:
            async with httpx.AsyncClient(timeout=15) as c:
                res = await c.post(os.environ["CASINO_API_URL"],
                                   json={"token": token, "payload": encrypt(json.dumps(plain), key)})
                body = res.json()
        except Exception:
            logger.exception("Casino launch failed")
            body = None
        await db.casino_launches.insert_one({
            "user_id": uid, "username": user.get("username"), "game_uid": payload.game_uid,
            "game_name": payload.game_name, "balance_sent": balance, "code": (body or {}).get("code"),
            "msg": (body or {}).get("msg"), "created_at": now})
        if body is None:
            await _abort("Game provider is not responding, try again")
        if body.get("code") != 0 or not (body.get("data") or {}).get("url"):
            await _abort(f"Game could not start: {body.get('msg') or 'unknown error'}")
        await db.casino_sessions.update_one({"_id": sess.inserted_id}, {"$set": {"status": "active"}})
        return {"url": body["data"]["url"], "balance_moved": balance}

    @r.post("/casino/settle")
    async def casino_settle(user=Depends(get_current_user)):
        return {"returned": await _settle(str(user["_id"]))}

    @r.get("/casino/session")
    async def casino_session(user=Depends(get_current_user)):
        sess = await db.casino_sessions.find_one({"user_id": str(user["_id"]), "status": "active"})
        if not sess:
            return {"active": False}
        return {"active": True, "game_name": sess.get("game_name"),
                "balance": max(0, int(round(sess["seed"] + sess.get("net", 0))))}

    @r.post("/casino/callback")
    async def casino_callback(request: Request):
        raw = await request.body()
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            form = await request.form()
            body = dict(form)
        encrypted = isinstance(body, dict) and isinstance(body.get("payload"), str)
        try:
            event = json.loads(decrypt(body["payload"], _secret())) if encrypted else body
        except Exception:
            logger.warning("Casino callback decrypt failed")
            return {"code": 1, "msg": "decrypt failed"}
        if not encrypted and os.environ.get("CASINO_ENV") != "test":
            return {"code": 1, "msg": "encrypted payload required"}
        member = str(event.get("member_account") or event.get("user_id") or "")
        rnd = str(event.get("game_round") or "")
        if not member or not rnd:
            return {"code": 1, "msg": "missing fields"}
        bet, win = _num(event.get("bet_amount")), _num(event.get("win_amount"))
        key = str(event.get("serial_number") or f"{rnd}:{bet}:{win}")
        link = await db.casino_players.find_one({"player_no": int(member)}) if member.isdigit() else None
        if not link:
            return {"code": 1, "msg": "unknown member"}
        uid = ObjectId(link["user_id"])
        member = link["user_id"]
        user = await db.users.find_one({"_id": uid}, {"coins": 1})
        if not user:
            return {"code": 1, "msg": "unknown member"}
        try:
            await db.casino_rounds.insert_one({
                "key": key, "user_id": member, "game_round": rnd, "game_uid": str(event.get("game_uid") or ""),
                "game_name": event.get("game_name"), "bet": bet, "win": win, "net": round(win - bet, 2),
                "encrypted": encrypted, "raw": event, "created_at": datetime.now(timezone.utc)})
        except DuplicateKeyError:
            return {"code": 0, "msg": "OK"}
        now = datetime.now(timezone.utc)
        sess = await db.casino_sessions.find_one_and_update(
            {"user_id": member, "status": {"$in": ["active", "starting"]}},
            {"$inc": {"net": win - bet}, "$set": {"last_event_at": now}})
        inc = {} if sess else {"coins": int(round(win - bet))}
        if bet > 0:
            inc.update({"wager_progress": int(round(bet)), "total_wagered": int(round(bet))})
        if inc:
            await db.users.update_one({"_id": uid}, {"$inc": inc})
        if sess:
            await db.casino_rounds.update_one({"key": key}, {"$set": {"session_id": str(sess["_id"])}})
        return {"code": 0, "msg": "OK"}

    @r.get("/casino/history")
    async def casino_history(user=Depends(get_current_user)):
        rows = db.casino_rounds.find({"user_id": str(user["_id"])}).sort("created_at", -1).limit(50)
        return {"items": [{"game_name": x.get("game_name") or x.get("game_uid"), "bet": x["bet"], "win": x["win"],
                           "net": x["net"], "at": x["created_at"].isoformat()} async for x in rows]}

    @r.get("/admin/casino/summary")
    async def admin_casino_summary(admin=Depends(get_admin_user)):
        since = datetime.now(timezone.utc) - timedelta(days=7)
        agg = await db.casino_rounds.aggregate([
            {"$match": {"created_at": {"$gte": since}}},
            {"$group": {"_id": None, "bets": {"$sum": "$bet"}, "wins": {"$sum": "$win"}, "rounds": {"$sum": 1}}}]).to_list(1)
        row = agg[0] if agg else {"bets": 0, "wins": 0, "rounds": 0}
        return {"rounds_7d": row["rounds"], "bets_7d": row["bets"], "wins_7d": row["wins"],
                "ggr_7d": round(row["bets"] - row["wins"], 2),
                "launches_7d": await db.casino_launches.count_documents({"created_at": {"$gte": since}}),
                "failed_launches_7d": await db.casino_launches.count_documents(
                    {"created_at": {"$gte": since}, "code": {"$ne": 0}})}

    return r
