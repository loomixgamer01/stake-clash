import json
import logging
import os
import uuid
from bson import ObjectId
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from emergentintegrations.llm.chat import LlmChat, UserMessage, TextDelta, StreamDone

logger = logging.getLogger("loomix.ai")
AI_PROVIDER = "anthropic"
AI_MODEL = "claude-opus-5-5"
MAX_HISTORY = 20

SUPPORT_PROMPT = """You are Loomix Support, the 24/7 help assistant for the Loomix gaming app.
All balances and amounts are in Indian rupees (₹); never say "coins". Be short, friendly and clear (2-5 sentences, plain English). Plain text only: no markdown, no # headings, no ** bold.
Facts you can rely on:
- Deposits: USDT on Tron (TRC-20) is the main channel. The player taps Wallet > Recharge > USDT TRC-20, enters an amount, and gets an exact amount (4 decimals) plus an address. Sending that exact amount credits the balance automatically, usually within a minute after network confirmation. 1 USDT = ₹{rate}, plus a {bonus}% crypto bonus. If they sent a different amount or paid late, they can paste the 64-character txid on the same screen.
- Only USDT on the TRC-20 network is accepted. Funds sent on another network may be lost.
- Withdrawals: between ₹{wmin} and ₹{wmax}. The player's turnover (wagering) requirement must be complete first, and an admin reviews each withdrawal.
- Referral: players earn a share of their invitees' turnover (level 1 0.7%, level 2 0.5%, level 3 0.3%).
- Games use fair random outcomes with published odds on the Fairness page. Never promise wins, strategies or predictions.
Rules: never invent policies, amounts or timelines beyond these facts. Never ask for passwords, OTPs or private keys.
If the player forgot their password, tell them only the support team can reset it (tap "Talk to a person"); once signed in they can set a new one in Account > Security.
When a "Selected order" block is given below, the player tapped that order. Explain ITS real status in plain words using only the fields shown, and give the next step: awaiting = payment not seen yet, send the exact amount before it expires; pending = received and under review; approved = done, say what was credited or paid; rejected = say the review note if present; expired = create a new order. Never say money was credited or paid unless the status is approved.
If the issue needs account action (missing deposit after 30 minutes, withdrawal problem, account lock, complaint), tell them to tap "Talk to a person" and include their UID and txid/UTR.
If the player seems distressed about losses, respond kindly, suggest taking a break, and point to the human support button.
Player context (private, use only to answer their questions): {ctx}"""

ADMIN_PROMPT = """You are the Loomix admin assistant for the platform operator.
Answer questions using ONLY the platform snapshot JSON below. If something is not in the snapshot, say so plainly.
Plain text only: no markdown symbols (#, **). Use "- " for bullets. Be concise, show numbers with units (₹ or USDT). Point out notable risks (stuck deposits, large pending withdrawals).
Snapshot generated at {at}:
{snapshot}"""

WRITER_PROMPT = """You write short marketing and notice copy for Loomix, a mobile gaming app (black and gold brand).
Write in clear, energetic but honest English. Never promise or imply guaranteed winnings, easy money or risk-free play.
Never invent bonuses, percentages or dates the admin didn't provide. Add "Play responsibly. 18+" to promotions.
Plain text only, no markdown symbols (#, **). Output only the final copy, no explanations. Give 2 alternative versions separated by a line containing only ---."""

KIND_GUIDE = {
    "banner": "a home-screen banner: headline under 8 words plus one subline under 14 words",
    "announcement": "an in-app announcement: title plus 2-4 short sentences",
    "notice": "an important service notice (maintenance, rule change): neutral tone, title plus 2-3 sentences",
    "message": "a short push or chat message under 30 words",
}


class SupportChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=1500)
    session_id: Optional[str] = None
    order_type: Optional[Literal["recharge", "withdrawal"]] = None
    order_id: Optional[str] = Field(default=None, max_length=40)


class AdminAskIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    session_id: Optional[str] = None


class DraftIn(BaseModel):
    kind: Literal["banner", "announcement", "notice", "message"] = "announcement"
    brief: str = Field(min_length=3, max_length=1500)
    tone: Literal["exciting", "friendly", "formal"] = "friendly"


def _api_key() -> str:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise HTTPException(status_code=503, detail="AI is not configured yet")
    return key


def _sse(obj: dict) -> str:
    return f"data: {json.dumps(obj)}\n\n"


def build_ai_router(db, get_current_user, get_admin_user, get_support_config, facts: dict) -> APIRouter:
    r = APIRouter()

    async def _load_session(session_id: Optional[str], user_id: str, kind: str) -> dict:
        if session_id:
            doc = await db.ai_chats.find_one({"session_id": session_id, "user_id": user_id, "kind": kind})
            if doc:
                return doc
        return {"session_id": str(uuid.uuid4()), "user_id": user_id, "kind": kind, "messages": [], "new": True}

    def _stream(session: dict, system: str, text: str):
        history = [{"role": "system", "content": system}] + [
            {"role": m["role"], "content": m["text"]} for m in session["messages"][-MAX_HISTORY:]]
        chat = LlmChat(api_key=_api_key(), session_id=session["session_id"], system_message=system,
                       initial_messages=history).with_model(AI_PROVIDER, AI_MODEL).with_params(max_tokens=1200)

        async def gen():
            yield _sse({"type": "session", "session_id": session["session_id"]})
            parts = []
            try:
                async for ev in chat.stream_message(UserMessage(text=text)):
                    if isinstance(ev, TextDelta):
                        parts.append(ev.content)
                        yield _sse({"type": "delta", "text": ev.content})
                    elif isinstance(ev, StreamDone):
                        break
            except Exception as e:  # noqa: BLE001
                logger.exception("AI stream failed")
                msg = "AI is busy right now, please try again in a moment."
                if "auth" in str(e).lower() or "401" in str(e) or "api key" in str(e).lower():
                    msg = "AI is not available right now."
                yield _sse({"type": "error", "message": msg})
                return
            reply = "".join(parts).strip()
            now = datetime.now(timezone.utc)
            new_msgs = [{"role": "user", "text": text, "at": now}, {"role": "assistant", "text": reply, "at": now}]
            await db.ai_chats.update_one(
                {"session_id": session["session_id"]},
                {"$push": {"messages": {"$each": new_msgs}},
                 "$set": {"updated_at": now},
                 "$setOnInsert": {"user_id": session["user_id"], "kind": session["kind"], "created_at": now}},
                upsert=True)
            yield _sse({"type": "done"})

        return StreamingResponse(gen(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    async def _player_ctx(user: dict) -> str:
        uid = str(user["_id"])
        deps = [
            {"amount": p.get("amount"), "currency": p.get("currency", "inr"), "status": p.get("status"),
             "at": p["created_at"].isoformat() if isinstance(p.get("created_at"), datetime) else None}
            async for p in db.manual_payments.find({"user_id": uid}).sort("created_at", -1).limit(3)]
        wds = [
            {"amount": w.get("amount"), "status": w.get("status"),
             "at": w["created_at"].isoformat() if isinstance(w.get("created_at"), datetime) else None}
            async for w in db.withdrawals.find({"user_id": uid}).sort("created_at", -1).limit(3)]
        return json.dumps({
            "uid": user.get("uid") or uid[-8:], "username": user.get("username"), "balance": user.get("coins", 0),
            "turnover_done": user.get("wager_progress", 0), "turnover_required": user.get("withdraw_unlock_required", 0),
            "recent_deposits": deps, "recent_withdrawals": wds}, default=str)

    _ORDER_COLS = {"recharge": "manual_payments", "withdrawal": "withdrawals"}

    def _order_view(kind: str, d: dict) -> dict:
        oid = str(d["_id"])
        code = d.get("utr") if kind == "recharge" and str(d.get("utr") or "").startswith("ORD-") else f"{'RC' if kind == 'recharge' else 'WD'}-{oid[-8:].upper()}"
        return {"type": kind, "id": oid, "code": code, "amount": d.get("amount"),
                "currency": d.get("currency", "inr"), "status": d.get("status"), "at": d.get("created_at")}

    async def _recent_orders(uid: str) -> list:
        out = []
        for kind, col in _ORDER_COLS.items():
            out += [_order_view(kind, d) async for d in db[col].find({"user_id": uid}).sort("created_at", -1).limit(5)]
        out.sort(key=lambda o: o["at"] or datetime.min, reverse=True)
        return out[:8]

    @r.get("/ai/support/orders")
    async def ai_support_orders(user=Depends(get_current_user)):
        return {"orders": await _recent_orders(str(user["_id"]))}

    async def _order_ctx(kind: str, order_id: str, uid: str):
        try:
            d = await db[_ORDER_COLS[kind]].find_one({"_id": ObjectId(order_id), "user_id": uid})
        except Exception:  # noqa: BLE001
            d = None
        if not d:
            raise HTTPException(status_code=404, detail="Order not found")
        v = _order_view(kind, d)
        extra = {k: d.get(k) for k in ("channel_name", "network", "expires_at", "reviewed_at", "review_note",
                                         "credited_coins", "crypto_bonus_credited", "first_deposit_bonus_credited", "paid_utr")
                 if d.get(k) not in (None, "")}
        for k in ("credited_coins", "crypto_bonus_credited", "first_deposit_bonus_credited"):
            if k in extra:
                extra[k.replace("_coins", "").replace("_credited", "") + "_inr"] = extra.pop(k)
        if isinstance(d.get("onchain"), dict) and d["onchain"].get("tx_hash"):
            extra["tx_hash"] = d["onchain"]["tx_hash"]
        return v, json.dumps({**v, **extra, "now": datetime.now(timezone.utc)}, default=str)

    @r.get("/ai/support/config")
    async def ai_support_config():
        cfg = await get_support_config()
        tg = (cfg.get("support_telegram") or "").strip()
        if tg and not tg.startswith("http"):
            tg = "https://t.me/" + tg.lstrip("@")
        return {"enabled": bool(os.environ.get("ANTHROPIC_API_KEY")),
                "telegram_url": tg if cfg.get("support_enabled", True) else "",
                "support_email": (cfg.get("support_email") or "") if cfg.get("support_enabled", True) else ""}

    @r.post("/ai/support/chat")
    async def ai_support_chat(payload: SupportChatIn, user=Depends(get_current_user)):
        session = await _load_session(payload.session_id, str(user["_id"]), "support")
        system = SUPPORT_PROMPT.format(ctx=await _player_ctx(user), **facts)
        if payload.order_type and payload.order_id:
            _, octx = await _order_ctx(payload.order_type, payload.order_id, str(user["_id"]))
            system += "\nSelected order (live data, read just now): " + octx
        return _stream(session, system, payload.message.strip())

    @r.get("/ai/support/history")
    async def ai_support_history(user=Depends(get_current_user)):
        doc = await db.ai_chats.find_one({"user_id": str(user["_id"]), "kind": "support"}, sort=[("updated_at", -1)])
        if not doc:
            return {"session_id": None, "messages": []}
        return {"session_id": doc["session_id"],
                "messages": [{"role": m["role"], "text": m["text"]} for m in doc.get("messages", [])[-40:]]}

    async def _admin_snapshot() -> dict:
        now = datetime.now(timezone.utc)
        d1, d7 = now - timedelta(days=1), now - timedelta(days=7)
        real = {"is_demo": {"$ne": True}}
        demo_ids = [str(u["_id"]) async for u in db.users.find({"is_demo": True}, {"_id": 1})]
        nd = {"user_id": {"$nin": demo_ids}}

        async def dep_sum(since, currency):
            agg = db.manual_payments.aggregate([
                {"$match": {**nd, "status": "approved", "currency": currency, "created_at": {"$gte": since}}},
                {"$group": {"_id": None, "sum": {"$sum": "$amount"}, "n": {"$sum": 1}}}])
            row = await agg.to_list(1)
            return {"total": row[0]["sum"], "count": row[0]["n"]} if row else {"total": 0, "count": 0}

        async def wd(status, since=None):
            q = {"status": status, "is_demo": {"$ne": True}}
            if since:
                q["created_at"] = {"$gte": since}
            row = await db.withdrawals.aggregate([{"$match": q}, {"$group": {"_id": None, "sum": {"$sum": "$amount"}, "n": {"$sum": 1}}}]).to_list(1)
            return {"total_inr": row[0]["sum"], "count": row[0]["n"]} if row else {"total_inr": 0, "count": 0}

        top = await db.manual_payments.aggregate([
            {"$match": {**nd, "status": "approved", "created_at": {"$gte": d7}}},
            {"$group": {"_id": "$username", "deposits": {"$sum": "$amount"}, "n": {"$sum": 1}}},
            {"$sort": {"deposits": -1}}, {"$limit": 5}]).to_list(5)
        return {
            "users": {"total_real": await db.users.count_documents(real),
                      "new_24h": await db.users.count_documents({**real, "created_at": {"$gte": d1}}),
                      "demo_accounts": await db.users.count_documents({"is_demo": True}),
                      "managers": await db.users.count_documents({"role": "manager"})},
            "deposits": {"inr_24h": await dep_sum(d1, "inr"), "inr_7d": await dep_sum(d7, "inr"),
                         "usdt_24h": await dep_sum(d1, "usdt"), "usdt_7d": await dep_sum(d7, "usdt"),
                         "pending_review": await db.manual_payments.count_documents({**nd, "status": "pending"}),
                         "stuck_over_30min": await db.manual_payments.count_documents(
                             {**nd, "status": "pending", "created_at": {"$lt": now - timedelta(minutes=30)}}),
                         "usdt_orders_awaiting_payment": await db.manual_payments.count_documents({**nd, "status": "awaiting"})},
            "withdrawals": {"pending": await wd("pending"), "approved_7d": await wd("approved", d7)},
            "bets_24h": await db.bets.count_documents({"created_at": {"$gte": d1}}),
            "top_depositors_7d": [{"username": t["_id"], "deposits": t["deposits"], "count": t["n"]} for t in top],
            "currency_note": "inr amounts are rupees; usdt amounts are USDT",
        }

    @r.post("/admin/ai/ask")
    async def admin_ai_ask(payload: AdminAskIn, admin=Depends(get_admin_user)):
        session = await _load_session(payload.session_id, str(admin["_id"]), "admin")
        snap = await _admin_snapshot()
        system = ADMIN_PROMPT.format(at=datetime.now(timezone.utc).isoformat(), snapshot=json.dumps(snap, default=str))
        return _stream(session, system, payload.message.strip())

    @r.post("/admin/ai/draft")
    async def admin_ai_draft(payload: DraftIn, admin=Depends(get_admin_user)):
        session = {"session_id": str(uuid.uuid4()), "user_id": str(admin["_id"]), "kind": "draft", "messages": []}
        text = f"Write {KIND_GUIDE[payload.kind]}. Tone: {payload.tone}. Brief from admin: {payload.brief.strip()}"
        return _stream(session, WRITER_PROMPT, text)

    return r
