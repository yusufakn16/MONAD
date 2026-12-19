import asyncio
import math
import os
import random
import time
from contextlib import asynccontextmanager
from decimal import Decimal
from typing import Any, Dict, List, Optional, Set

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from chain_client import MonadChainClient
from particle_filter import ParticleFilter

load_dotenv()

ADMIN_SECRET = os.getenv("ADMIN_SECRET", "monad2026")
JAMMER_DURATION_SEC = 20
MAX_FEED_ITEMS = 30
MAX_PINGS_RENDER = 40


# ==================== PYDANTIC MODELLERI ====================


class JoinRequest(BaseModel):
    address: str
    nickname: str = Field(default="Anon", max_length=24)


class VerifyPingRequest(BaseModel):
    txHash: str
    nickname: str = Field(default="Anon", max_length=24)
    latencyMs: int = Field(default=400, ge=0)
    # Sadece MOCK_MODE=true iken kullanilir; canli modda ZINCIR LOG'UNDAN okunur!
    address: Optional[str] = None
    x: Optional[int] = None
    y: Optional[int] = None


class VerifyJammerRequest(BaseModel):
    txHash: str
    nickname: str = Field(default="Anon", max_length=24)
    latencyMs: int = Field(default=420, ge=0)
    address: Optional[str] = None
    x: Optional[int] = None
    y: Optional[int] = None


class AdminSecretRequest(BaseModel):
    secret: str


class RunSwarmRequest(BaseModel):
    secret: str
    count: int = Field(default=12, ge=1, le=20)
    # True ise sensorler parcacik bulutunun genel tahminine yakin kesif atislari yapar
    guided: bool = True


# ==================== GLOBAL OYUN DURUMU ====================


class GameEngine:
    def __init__(self) -> None:
        self.chain = MonadChainClient()
        self.pf = ParticleFilter()

        self.round_lock = asyncio.Lock()
        self.round_id: int = 0
        self.round_active: bool = False
        self.round_finishing: bool = False
        self.commit_hash: str = "0x" + "0" * 64
        self.prize_pool_mon: str = "0.0000"

        self.pings: List[Dict[str, Any]] = []
        self.jammers: List[Dict[str, Any]] = []  # {x, y, radius, expiresAt}
        self.tx_feed: List[Dict[str, Any]] = []
        self.player_stats: Dict[str, Dict[str, Any]] = {}
        self.nicknames: Dict[str, str] = {}
        self.result: Optional[Dict[str, Any]] = None

        self.stage_clients: Set[WebSocket] = set()
        self.play_clients: Set[WebSocket] = set()

    def _active_jammers_view(self) -> List[Dict[str, Any]]:
        now = time.time()
        self.jammers = [j for j in self.jammers if j["expiresAt"] > now]
        return [
            {
                "x": j["x"],
                "y": j["y"],
                "radius": j["radius"],
                "remainingSec": max(1, int(math.ceil(j["expiresAt"] - now))),
            }
            for j in self.jammers
        ]

    def _leaderboard_view(self) -> List[Dict[str, Any]]:
        items = sorted(
            self.player_stats.values(),
            key=lambda s: (s["infoGain"], s["pings"]),
            reverse=True,
        )
        return [
            {
                "nickname": s["nickname"],
                "address": s["address"],
                "infoGain": round(float(s["infoGain"]), 2),
                "pings": int(s["pings"]),
            }
            for s in items[:8]
        ]

    def get_play_state(self) -> Dict[str, Any]:
        return {
            "roundId": self.round_id,
            "roundActive": self.round_active,
            "prizePoolMon": self.prize_pool_mon,
            "result": self.result,
        }

    def get_stage_state(self) -> Dict[str, Any]:
        return {
            "roundId": self.round_id,
            "roundActive": self.round_active,
            "commitHash": self.commit_hash,
            "prizePoolMon": self.prize_pool_mon,
            "particles": self.pf.get_particles_list(),
            "uncertaintyPercent": self.pf.get_uncertainty_percent(),
            "rfTelemetry": {
                "neff": self.pf.last_neff,
                "estimatedP0": self.pf.est_p0,
                "estimatedN": self.pf.est_n,
            },
            "pings": self.pings[-MAX_PINGS_RENDER:],
            "jammers": self._active_jammers_view(),
            "leaderboard": self._leaderboard_view(),
            "txFeed": self.tx_feed[:MAX_FEED_ITEMS],
            "result": self.result,
        }

    async def broadcast_stage(self) -> None:
        if not self.stage_clients:
            return
        payload = self.get_stage_state()
        dead: List[WebSocket] = []
        for ws in list(self.stage_clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.stage_clients.discard(ws)

    async def broadcast_play(self) -> None:
        if not self.play_clients:
            return
        payload = self.get_play_state()
        dead: List[WebSocket] = []
        for ws in list(self.play_clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.play_clients.discard(ws)

    async def broadcast_all(self) -> None:
        await asyncio.gather(self.broadcast_stage(), self.broadcast_play())

    def _pick_mvp(self, winner_address: str) -> Dict[str, str]:
        board = self._leaderboard_view()
        if board:
            top = board[0]
            return {"address": top["address"], "nickname": top["nickname"]}
        return {
            "address": winner_address,
            "nickname": self.nicknames.get(winner_address.lower(), "Anon"),
        }

    async def process_verified_ping(
        self,
        player: str,
        nickname: str,
        x: int,
        y: int,
        tx_hash: str,
        latency_ms: int,
        block_number: int = 0,
        tx_type: str = "PING",
    ) -> Dict[str, Any]:
        async with self.round_lock:
            if not self.round_active or self.round_finishing:
                raise HTTPException(status_code=409, detail="Tur aktif degil veya kapaniyor")

            self.nicknames[player.lower()] = nickname
            active_jammers = self._active_jammers_view()
            pf_res = self.pf.update(x, y, active_jammers)

            # Liderlik tablosunu guncelle
            key = player.lower()
            if key not in self.player_stats:
                self.player_stats[key] = {
                    "nickname": nickname,
                    "address": player,
                    "infoGain": 0.0,
                    "pings": 0,
                }
            self.player_stats[key]["nickname"] = nickname
            self.player_stats[key]["infoGain"] += pf_res["infoGain"]
            self.player_stats[key]["pings"] += 1

            self.pings.append(
                {
                    "x": x,
                    "y": y,
                    "nickname": nickname,
                    "rssi": pf_res["rssi"],
                    "rssiDbm": pf_res["rssiDbm"],
                    "txHash": tx_hash,
                }
            )
            self.tx_feed.insert(
                0,
                {
                    "type": tx_type,
                    "nickname": nickname,
                    "txHash": tx_hash,
                    "latencyMs": latency_ms,
                    "blockNumber": block_number,
                },
            )
            self.tx_feed = self.tx_feed[:MAX_FEED_ITEMS]

            won = bool(pf_res["won"])
            if won:
                self.round_finishing = True

        # Kilit disinda zincirde finishRound cagir (WebSocket anlik guncellensin)
        if won:
            try:
                mvp_info = self._pick_mvp(player)
                finish_res = await self.chain.finish_round(
                    winner=player,
                    mvp=mvp_info["address"],
                    target_x=self.pf.target_x,
                    target_y=self.pf.target_y,
                    salt=self.pf.salt,
                )
                actual_mvp_addr = finish_res["actualMvp"]
                actual_mvp_nick = self.nicknames.get(
                    actual_mvp_addr.lower(), mvp_info["nickname"]
                )
                async with self.round_lock:
                    self.round_active = False
                    self.round_finishing = False
                    self.prize_pool_mon = "0.0000"
                    dist_sq = (x - self.pf.target_x) ** 2 + (y - self.pf.target_y) ** 2
                    self.result = {
                        "winnerNickname": nickname,
                        "winnerAddress": player,
                        "mvpNickname": actual_mvp_nick,
                        "mvpAddress": actual_mvp_addr,
                        "targetX": self.pf.target_x,
                        "targetY": self.pf.target_y,
                        "distanceSq": dist_sq,
                        "finishTxHash": finish_res["finishTxHash"],
                        "winnerPrizeMon": finish_res["winnerPrizeMon"],
                        "mvpPrizeMon": finish_res["mvpPrizeMon"],
                        "reliefFundMon": finish_res["reliefFundMon"],
                    }
                await self.broadcast_all()
            except Exception as exc:
                async with self.round_lock:
                    self.round_finishing = False
                raise HTTPException(
                    status_code=500, detail=f"finishRound basarisiz: {exc}"
                ) from exc
        else:
            await self.broadcast_stage()

        return {
            "ok": True,
            "x": x,
            "y": y,
            "rssi": pf_res["rssi"],
            "rssiDbm": pf_res["rssiDbm"],
            "hint": pf_res["hint"],
            "infoGain": pf_res["infoGain"],
            "neff": pf_res["neff"],
            "jammed": bool(pf_res["inJammer"]),
            "won": won,
        }


engine = GameEngine()


async def _jammer_ticker() -> None:
    """Aktif jammer varsa her 1 saniyede /stage ekranindaki geri sayimi gunceller."""
    while True:
        await asyncio.sleep(1.0)
        if engine.jammers and engine.stage_clients:
            await engine.broadcast_stage()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_jammer_ticker())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="Phantom Radar v2.2 — Monad Blitz Kayseri", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _check_admin(secret: str) -> None:
    if secret != ADMIN_SECRET:
        raise HTTPException(status_code=403, detail="Gecersiz admin sifresi")


# ==================== REST ENDPOINTLERI ====================


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "ok": True,
        "mockMode": engine.chain.mock_mode,
        "roundId": engine.round_id,
        "roundActive": engine.round_active,
        "sponsorBalanceMon": await engine.chain.get_sponsor_balance_mon(),
        "fundedWallets": len(engine.chain.funded_addresses),
        "syncRpcSupported": engine.chain._sync_supported,
        "swarmDebug": engine.chain.last_swarm_debug,
    }


@app.get("/api/round-status")
async def round_status() -> Dict[str, Any]:
    return engine.get_play_state()


@app.post("/api/join")
async def join_game(req: JoinRequest) -> Dict[str, Any]:
    try:
        engine.nicknames[req.address.strip().lower()] = req.nickname
        return await engine.chain.fund_player(req.address)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Faucet hatasi: {exc}") from exc


@app.post("/api/verify-ping")
async def verify_ping(req: VerifyPingRequest) -> Dict[str, Any]:
    if not engine.round_active:
        raise HTTPException(status_code=409, detail="Aktif tur yok")

    try:
        verified = await engine.chain.verify_event_tx(
            tx_hash=req.txHash,
            event_name="PingSent",
            expected_round_id=engine.round_id,
            mock_fallback={
                "address": req.address or "0xMock000000000000000000000000000000000001",
                "x": req.x if req.x is not None else 500,
                "y": req.y if req.y is not None else 500,
            },
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return await engine.process_verified_ping(
        player=verified["player"],
        nickname=req.nickname,
        x=verified["x"],
        y=verified["y"],
        tx_hash=verified["txHash"],
        latency_ms=req.latencyMs,
        block_number=verified["blockNumber"],
    )


@app.post("/api/verify-jammer")
async def verify_jammer(req: VerifyJammerRequest) -> Dict[str, Any]:
    if not engine.round_active:
        raise HTTPException(status_code=409, detail="Aktif tur yok")

    try:
        verified = await engine.chain.verify_event_tx(
            tx_hash=req.txHash,
            event_name="JammerDeployed",
            expected_round_id=engine.round_id,
            mock_fallback={
                "address": req.address or "0xMock000000000000000000000000000000000001",
                "x": req.x if req.x is not None else 300,
                "y": req.y if req.y is not None else 400,
            },
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    async with engine.round_lock:
        engine.jammers.append(
            {
                "x": verified["x"],
                "y": verified["y"],
                "radius": 150,
                "expiresAt": time.time() + JAMMER_DURATION_SEC,
            }
        )
        engine.tx_feed.insert(
            0,
            {
                "type": "JAMMER",
                "nickname": req.nickname,
                "txHash": verified["txHash"],
                "latencyMs": req.latencyMs,
                "blockNumber": verified["blockNumber"],
            },
        )
        engine.tx_feed = engine.tx_feed[:MAX_FEED_ITEMS]
        if engine.chain.mock_mode:
            engine.chain._mock_pool_mon += Decimal("0.005")
        engine.prize_pool_mon = await engine.chain.get_prize_pool_mon()

    await engine.broadcast_all()
    return {
        "ok": True,
        "x": verified["x"],
        "y": verified["y"],
        "activeForSec": JAMMER_DURATION_SEC,
    }


@app.post("/api/admin/start-round")
async def admin_start_round(req: AdminSecretRequest) -> Dict[str, Any]:
    _check_admin(req.secret)

    target_x, target_y, salt = engine.pf.reset()
    commit_bytes = engine.chain.compute_commit_hash(target_x, target_y, salt)

    try:
        started = await engine.chain.start_round(commit_bytes)
    except Exception as exc:
        # startRound basarisiz olursa (orn. cancelRound gecip startRound dustuyse)
        # zincirdeki gercek tur durumunu okuyup /stage ve /play ekranlarina yayinla!
        try:
            chain_info = await engine.chain.get_chain_round_info()
            pool_mon = await engine.chain.get_prize_pool_mon()
            async with engine.round_lock:
                engine.round_id = chain_info["roundId"]
                engine.round_active = chain_info["roundActive"]
                engine.round_finishing = False
                engine.prize_pool_mon = pool_mon
            await engine.broadcast_all()
        except Exception:
            pass
        raise HTTPException(status_code=500, detail=f"startRound hatasi: {exc}") from exc

    async with engine.round_lock:
        engine.round_id = started["roundId"]
        engine.round_active = True
        engine.round_finishing = False
        engine.commit_hash = started["commitHash"]
        engine.prize_pool_mon = started["prizePoolMon"]
        engine.pings = []
        engine.jammers = []
        engine.tx_feed = []
        engine.player_stats = {}
        engine.result = None

    await engine.broadcast_all()
    return {
        "roundId": engine.round_id,
        "commitHash": engine.commit_hash,
        "txHash": started["txHash"],
    }


@app.post("/api/admin/cancel-round")
async def admin_cancel_round(req: AdminSecretRequest) -> Dict[str, Any]:
    _check_admin(req.secret)

    try:
        res = await engine.chain.cancel_round()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"cancelRound hatasi: {exc}") from exc

    async with engine.round_lock:
        engine.round_active = False
        engine.round_finishing = False
        engine.jammers = []

    await engine.broadcast_all()
    return {"ok": True, "roundId": engine.round_id, "txHash": res["txHash"]}


@app.post("/api/admin/run-swarm")
async def admin_run_swarm(req: RunSwarmRequest) -> Dict[str, Any]:
    """
    90 sn demo videosunun yildizi:
    12 ayri gercek Monad cuzdanindan AYNI ANDA paralel sendPing(x, y) TX'leri atar!
    """
    _check_admin(req.secret)
    if not engine.round_active or engine.round_finishing:
        raise HTTPException(status_code=409, detail="Once aktif bir tur baslatin")

    available = await engine.chain.ensure_swarm_ready(req.count)
    count = min(req.count, available)

    # Her sensor farkli koordinat secer (guided=True ise mevcut parcacik bulutu etrafinda kesif yapar)
    cx, cy = engine.pf.get_estimated_center()
    unc = engine.pf.get_uncertainty_percent()
    spread = max(90, int(unc * 4.5))

    coords = []
    for i in range(count):
        if req.guided and len(engine.pings) >= 2:
            px = int(max(80, min(920, cx + random.randint(-spread, spread))))
            py = int(max(80, min(920, cy + random.randint(-spread, spread))))
        else:
            r = random.uniform(60.0, 420.0)
            ang = random.uniform(0.0, 2.0 * math.pi)
            px = int(round(500.0 + r * math.cos(ang)))
            py = int(round(500.0 + r * math.sin(ang)))
        # Dairesel Erciyes radar siniri icinde tut (yaricap <= 440)
        dx_c, dy_c = px - 500.0, py - 500.0
        dist_c = math.hypot(dx_c, dy_c)
        if dist_c > 440.0:
            scale = 440.0 / dist_c
            px = int(round(500.0 + dx_c * scale))
            py = int(round(500.0 + dy_c * scale))
        coords.append((i, px, py))

    # Tum 12 cuzdan tek gasPrice + offline imza + 60ms mikro yayilimla paralel TX atar
    swarm_results, swarm_errors = await engine.chain.send_swarm_batch(coords)

    sent_items = []
    blocks_seen = set()
    won_triggered = False

    for item in swarm_results:
        if not engine.round_active or engine.round_finishing:
            break
        blocks_seen.add(item["blockNumber"])
        try:
            res = await engine.process_verified_ping(
                player=item["player"],
                nickname=item["nickname"],
                x=item["x"],
                y=item["y"],
                tx_hash=item["txHash"],
                latency_ms=item["latencyMs"],
                block_number=item["blockNumber"],
                tx_type="SWARM",
            )
            sent_items.append(
                {
                    "nickname": item["nickname"],
                    "txHash": item["txHash"],
                    "latencyMs": item["latencyMs"],
                    "blockNumber": item["blockNumber"],
                    "rssi": res["rssi"],
                    "won": res["won"],
                }
            )
            if res["won"]:
                won_triggered = True
                break
        except HTTPException:
            break

    unique_blocks = sorted(b for b in blocks_seen if b > 0)
    return {
        "ok": True,
        "sent": len(sent_items),
        "wallets": len(sent_items),
        "txCount": len(sent_items),
        "txHashes": [t["txHash"] for t in sent_items],
        "blockNumber": unique_blocks[0] if unique_blocks else None,
        "uniqueBlocks": unique_blocks,
        "won": won_triggered,
        "errors": swarm_errors[:3],
        "transactions": sent_items,
    }


# ==================== WEBSOCKET KANALLARI ====================


@app.websocket("/ws/stage")
async def ws_stage(websocket: WebSocket) -> None:
    await websocket.accept()
    engine.stage_clients.add(websocket)
    try:
        await websocket.send_json(engine.get_stage_state())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        engine.stage_clients.discard(websocket)
    except Exception:
        engine.stage_clients.discard(websocket)


@app.websocket("/ws/play")
async def ws_play(websocket: WebSocket) -> None:
    await websocket.accept()
    engine.play_clients.add(websocket)
    try:
        await websocket.send_json(engine.get_play_state())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        engine.play_clients.discard(websocket)
    except Exception:
        engine.play_clients.discard(websocket)
