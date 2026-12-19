import asyncio
import json
import os
import time
from decimal import Decimal
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from eth_account import Account
from web3 import Web3
from web3.logs import DISCARD


class MonadChainClient:
    """
    Monad Testnet async-safe Web3 istemcisi.
    - Tum bloklayan RPC cagrilari asyncio.to_thread ile calisir (FastAPI/WS donmaz).
    - Sponsor/Admin cuzdani icin tek tx_lock + bellekte local_nonce yonetimi.
    - Monad'in eth_sendRawTransactionSync RPC metodunu kullanir; desteklenmezse otomatik fallback yapar.
    - MOCK_MODE=true ile kontrat deploy edilmeden once uctan uca lokal test imkani verir.
    """

    def __init__(self) -> None:
        self.mock_mode: bool = os.getenv("MOCK_MODE", "false").lower() == "true"
        self.rpc_url: str = os.getenv("RPC_URL", "https://testnet-rpc.monad.xyz")
        self.chain_id: int = int(os.getenv("CHAIN_ID", "10143"))
        self.contract_address_raw: str = os.getenv("CONTRACT_ADDRESS", "").strip()
        self.sponsor_pk: str = os.getenv("SPONSOR_PRIVATE_KEY", "").strip()

        self.player_fund_mon: Decimal = max(
            Decimal(os.getenv("PLAYER_FUND_MON", "0.08")), Decimal("0.08")
        )
        self.round_initial_pool_mon: Decimal = Decimal(
            os.getenv("ROUND_INITIAL_POOL_MON", "0.1")
        )
        self.max_funded_wallets: int = int(os.getenv("MAX_FUNDED_WALLETS", "100"))
        self.swarm_wallet_count: int = int(os.getenv("SWARM_WALLET_COUNT", "12"))
        self.swarm_fund_mon: Decimal = max(
            Decimal(os.getenv("SWARM_FUND_MON", "0.08")), Decimal("0.08")
        )

        self.tx_lock = asyncio.Lock()
        self.local_nonce: Optional[int] = None
        self.funded_addresses: Set[str] = set()
        self.processed_txs: Set[str] = set()
        self._sync_supported: Optional[bool] = None

        # Paralel Swarm icin gercek burner cuzdanlar
        self.swarm_accounts: List[Any] = []
        self.swarm_nonces: Dict[str, Optional[int]] = {}
        self.swarm_locks: Dict[str, asyncio.Lock] = {}
        self.swarm_funded_set: Set[str] = set()
        self.last_swarm_debug: Dict[str, Any] = {}

        # Mock state (sadece MOCK_MODE=true iken kullanilir)
        self._mock_round_id: int = 0
        self._mock_pool_mon: Decimal = Decimal("0")

        self.w3: Optional[Web3] = None
        self.sponsor_account: Any = None
        self.contract: Any = None

        if not self.mock_mode:
            self._init_live_web3()

    def _init_live_web3(self) -> None:
        abi_path = Path(__file__).parent / "abi.json"
        if not abi_path.exists():
            raise FileNotFoundError(f"abi.json bulunamadi: {abi_path}")

        with abi_path.open("r", encoding="utf-8") as f:
            abi = json.load(f)

        self.w3 = Web3(Web3.HTTPProvider(self.rpc_url, request_kwargs={"timeout": 20}))
        if not self.sponsor_pk or self.sponsor_pk.endswith("0000000000000000"):
            raise ValueError("Gecerli SPONSOR_PRIVATE_KEY .env icinde tanimli olmali!")
        if not self.contract_address_raw or self.contract_address_raw.endswith(
            "0000000000000000"
        ):
            raise ValueError("Gecerli CONTRACT_ADDRESS .env icinde tanimli olmali!")

        self.sponsor_account = Account.from_key(self.sponsor_pk)
        checksum_addr = Web3.to_checksum_address(self.contract_address_raw)
        self.contract = self.w3.eth.contract(address=checksum_addr, abi=abi)

    @staticmethod
    def compute_commit_hash(target_x: int, target_y: int, salt: bytes) -> bytes:
        """Solidity: keccak256(abi.encodePacked(_targetX, _targetY, _salt)) ile birebir ayni."""
        return bytes(
            Web3.solidity_keccak(
                ["uint16", "uint16", "bytes32"],
                [int(target_x), int(target_y), salt],
            )
        )

    @staticmethod
    def _hex_hash(raw_hash: Any) -> str:
        if isinstance(raw_hash, str):
            return raw_hash if raw_hash.startswith("0x") else f"0x{raw_hash}"
        return "0x" + raw_hash.hex() if not raw_hash.hex().startswith("0x") else raw_hash.hex()

    def _send_signed_raw_blocking(
        self, raw_tx_bytes: bytes, allow_sync: bool = True
    ) -> Tuple[str, Optional[Dict]]:
        """
        Once Monad'in eth_sendRawTransactionSync RPC metodunu dener (tek turda receipt).
        Desteklenmezse veya allow_sync=False ise standart eth_sendRawTransaction + receipt polling yapar.
        """
        assert self.w3 is not None
        raw_hex = "0x" + raw_tx_bytes.hex()

        if allow_sync and self._sync_supported is not False:
            try:
                resp = self.w3.provider.make_request("eth_sendRawTransactionSync", [raw_hex])
                if isinstance(resp, dict) and resp.get("result"):
                    self._sync_supported = True
                    receipt = resp["result"]
                    tx_hash = self._hex_hash(receipt["transactionHash"])
                    return tx_hash, receipt
                if isinstance(resp, dict) and resp.get("error"):
                    code = resp["error"].get("code")
                    if code in (-32601, -32602):
                        self._sync_supported = False
            except Exception:
                self._sync_supported = False

        tx_hash_bytes = self.w3.eth.send_raw_transaction(raw_tx_bytes)
        receipt = self.w3.eth.wait_for_transaction_receipt(
            tx_hash_bytes, timeout=25, poll_latency=0.25
        )
        return self._hex_hash(tx_hash_bytes), dict(receipt)

    def _get_gas_price_blocking(self) -> int:
        assert self.w3 is not None
        base_price = self.w3.eth.gas_price
        return int(base_price * 1.05)

    async def _send_sponsor_tx(
        self,
        tx_dict: Optional[Dict[str, Any]] = None,
        contract_fn: Any = None,
        value_wei: int = 0,
        allow_sync: bool = True,
    ) -> Tuple[str, Dict[str, Any]]:
        assert self.w3 is not None and self.sponsor_account is not None

        async with self.tx_lock:
            def _execute() -> Tuple[str, Dict[str, Any]]:
                assert self.w3 is not None and self.sponsor_account is not None
                if self.local_nonce is None:
                    self.local_nonce = self.w3.eth.get_transaction_count(
                        self.sponsor_account.address, "pending"
                    )

                gas_price = self._get_gas_price_blocking()
                if contract_fn is not None:
                    tx = contract_fn.build_transaction(
                        {
                            "from": self.sponsor_account.address,
                            "chainId": self.chain_id,
                            "nonce": self.local_nonce,
                            "value": value_wei,
                            "gasPrice": gas_price,
                        }
                    )
                    if "gas" in tx:
                        tx["gas"] = int(tx["gas"] * 1.25)
                else:
                    tx = dict(tx_dict or {})
                    tx["from"] = self.sponsor_account.address
                    tx["chainId"] = self.chain_id
                    tx["nonce"] = self.local_nonce
                    tx["gasPrice"] = gas_price
                    if "gas" not in tx:
                        try:
                            est = self.w3.eth.estimate_gas(tx)
                            tx["gas"] = int(est * 1.25)
                        except Exception:
                            tx["gas"] = 250_000

                signed = self.sponsor_account.sign_transaction(tx)
                try:
                    tx_hash, receipt = self._send_signed_raw_blocking(
                        signed.raw_transaction, allow_sync=allow_sync
                    )
                    self.local_nonce += 1
                    return tx_hash, receipt or {}
                except Exception:
                    # Nonce senkronu bozulduysa bir sonraki islemde RPC'den tazele
                    self.local_nonce = None
                    raise

            return await asyncio.to_thread(_execute)

    async def get_sponsor_balance_mon(self) -> str:
        if self.mock_mode:
            return "9.990"
        assert self.w3 is not None and self.sponsor_account is not None
        wei = await asyncio.to_thread(
            self.w3.eth.get_balance, self.sponsor_account.address
        )
        return f"{Decimal(wei) / Decimal(10**18):.4f}"

    async def get_prize_pool_mon(self) -> str:
        if self.mock_mode:
            return f"{self._mock_pool_mon:.4f}"
        assert self.contract is not None
        wei = await asyncio.to_thread(self.contract.functions.prizePool().call)
        return f"{Decimal(wei) / Decimal(10**18):.4f}"

    async def get_chain_round_info(self) -> Dict[str, Any]:
        if self.mock_mode:
            return {"roundId": self._mock_round_id, "roundActive": False}
        assert self.contract is not None

        def _read() -> Dict[str, Any]:
            rid = self.contract.functions.currentRoundId().call()
            active = self.contract.functions.roundActive().call()
            return {"roundId": int(rid), "roundActive": bool(active)}

        return await asyncio.to_thread(_read)

    async def fund_player(self, address: str) -> Dict[str, Any]:
        norm = address.strip().lower()
        if norm in self.funded_addresses:
            return {"status": "already_funded", "txHash": None}
        if len(self.funded_addresses) >= self.max_funded_wallets:
            return {"status": "cap_reached", "txHash": None}

        if self.mock_mode:
            self.funded_addresses.add(norm)
            return {"status": "funded", "txHash": "0x" + os.urandom(32).hex()}

        checksum = Web3.to_checksum_address(address)
        value_wei = int(self.player_fund_mon * Decimal(10**18))
        tx_hash, _ = await self._send_sponsor_tx(
            {"to": checksum, "value": value_wei, "gas": 21_000}
        )
        self.funded_addresses.add(norm)
        return {"status": "funded", "txHash": tx_hash}

    async def start_round(self, commit_hash: bytes) -> Dict[str, Any]:
        if self.mock_mode:
            self._mock_round_id += 1
            self._mock_pool_mon += self.round_initial_pool_mon
            return {
                "roundId": self._mock_round_id,
                "commitHash": "0x" + commit_hash.hex(),
                "txHash": "0x" + os.urandom(32).hex(),
                "prizePoolMon": f"{self._mock_pool_mon:.4f}",
            }

        assert self.contract is not None

        # Eger sunucu restart olduysa ve zincirde acik tur kaldiysa once temizce iptal et
        chain_info = await self.get_chain_round_info()
        if chain_info["roundActive"]:
            await self.cancel_round()

        value_wei = int(self.round_initial_pool_mon * Decimal(10**18))
        tx_hash, _ = await self._send_sponsor_tx(
            contract_fn=self.contract.functions.startRound(commit_hash),
            value_wei=value_wei,
        )
        new_info = await self.get_chain_round_info()
        pool_mon = await self.get_prize_pool_mon()
        return {
            "roundId": new_info["roundId"],
            "commitHash": "0x" + commit_hash.hex(),
            "txHash": tx_hash,
            "prizePoolMon": pool_mon,
        }

    async def cancel_round(self) -> Dict[str, Any]:
        if self.mock_mode:
            return {"ok": True, "txHash": "0x" + os.urandom(32).hex()}

        assert self.contract is not None
        tx_hash, _ = await self._send_sponsor_tx(
            contract_fn=self.contract.functions.cancelRound()
        )
        return {"ok": True, "txHash": tx_hash}

    async def finish_round(
        self,
        winner: str,
        mvp: str,
        target_x: int,
        target_y: int,
        salt: bytes,
    ) -> Dict[str, Any]:
        if self.mock_mode:
            total = self._mock_pool_mon
            self._mock_pool_mon = Decimal("0")
            relief = total * Decimal("0.20")
            same = (not mvp) or (mvp.lower() == winner.lower())
            mvp_share = Decimal("0") if same else total * Decimal("0.20")
            win_share = total - relief - mvp_share
            return {
                "finishTxHash": "0x" + os.urandom(32).hex(),
                "winnerPrizeMon": f"{win_share:.4f}",
                "mvpPrizeMon": f"{mvp_share:.4f}",
                "reliefFundMon": f"{relief:.4f}",
                "actualMvp": winner if same else mvp,
            }

        assert self.contract is not None and self.w3 is not None
        w_addr = Web3.to_checksum_address(winner)
        m_addr = Web3.to_checksum_address(mvp) if mvp else w_addr
        tx_hash, receipt = await self._send_sponsor_tx(
            contract_fn=self.contract.functions.finishRound(
                w_addr, m_addr, int(target_x), int(target_y), salt
            )
        )

        # RoundFinished event'inden kesin odul tutarlarini oku
        winner_mon = "0.0000"
        mvp_mon = "0.0000"
        relief_mon = "0.0000"
        actual_mvp = m_addr
        try:
            full_receipt = await asyncio.to_thread(
                self.w3.eth.get_transaction_receipt, tx_hash
            )
            logs = self.contract.events.RoundFinished().process_receipt(
                full_receipt, errors=DISCARD
            )
            if logs:
                args = logs[0]["args"]
                winner_mon = f"{Decimal(args['winnerShare']) / Decimal(10**18):.4f}"
                mvp_mon = f"{Decimal(args['mvpShare']) / Decimal(10**18):.4f}"
                relief_mon = f"{Decimal(args['reliefShare']) / Decimal(10**18):.4f}"
                actual_mvp = args["mvp"]
        except Exception:
            pass

        return {
            "finishTxHash": tx_hash,
            "winnerPrizeMon": winner_mon,
            "mvpPrizeMon": mvp_mon,
            "reliefFundMon": relief_mon,
            "actualMvp": actual_mvp,
        }

    async def verify_event_tx(
        self,
        tx_hash: str,
        event_name: str,
        expected_round_id: int,
        mock_fallback: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """
        Zincirden receipt cekip PingSent veya JammerDeployed event'ini dogrular.
        - Replay korumasi: ayni txHash ikinci kez islenmez.
        - Kullanicinin POST body'sindeki (x, y, address) yerine ZINCIR LOG'UNDAN okur!
        """
        norm_hash = tx_hash.strip().lower()
        if norm_hash in self.processed_txs:
            raise ValueError("Bu txHash daha once islendi (replay korumasi)")

        if self.mock_mode:
            if not mock_fallback:
                raise ValueError("Mock modda koordinat verisi gerekli")
            self.processed_txs.add(norm_hash)
            return {
                "player": mock_fallback.get("address", "0xMockPlayer000000000000000000000000000001"),
                "x": int(mock_fallback["x"]),
                "y": int(mock_fallback["y"]),
                "roundId": expected_round_id,
                "txHash": tx_hash,
                "blockNumber": 1,
            }

        assert self.w3 is not None and self.contract is not None

        def _fetch_and_parse() -> Dict[str, Any]:
            assert self.w3 is not None and self.contract is not None
            receipt = None
            for _ in range(12):
                try:
                    receipt = self.w3.eth.get_transaction_receipt(tx_hash)
                    if receipt is not None:
                        break
                except Exception:
                    pass
                time.sleep(0.25)

            if receipt is None:
                raise ValueError("Islem receipt'i zaman asimina ugradi")
            if receipt["status"] != 1:
                raise ValueError("Blokzincir islemi basarisiz (reverted)")
            to_addr = (receipt.get("to") or "").lower()
            if to_addr != self.contract.address.lower():
                raise ValueError("Islem PhantomRadar kontratina gitmemis")

            event_cls = getattr(self.contract.events, event_name)
            logs = event_cls().process_receipt(receipt, errors=DISCARD)
            if not logs:
                raise ValueError(f"Islemde {event_name} event'i bulunamadi")

            args = logs[0]["args"]
            if int(args["roundId"]) != int(expected_round_id):
                raise ValueError(
                    f"Yanlis tur ID (beklenen {expected_round_id}, gelen {args['roundId']})"
                )

            return {
                "player": str(args["player"]),
                "x": int(args["x"]),
                "y": int(args["y"]),
                "roundId": int(args["roundId"]),
                "txHash": self._hex_hash(receipt["transactionHash"]),
                "blockNumber": int(receipt["blockNumber"]),
            }

        parsed = await asyncio.to_thread(_fetch_and_parse)
        self.processed_txs.add(norm_hash)
        return parsed

    # ==================== PARALEL SWARM MOTORU (90 SN VIDEO KOZU) ====================

    async def ensure_swarm_ready(self, target_count: Optional[int] = None) -> int:
        """
        Gercek EVM swarm cuzdanlarini uretir ve HER BIRININ ZINCIRDEKI GERCEK BAKİYESİNİ
        dogrulayarak (gerekirse fonlayip) tum cuzdanlari paralel atisa hazir hale getirir.
        """
        if not self.swarm_accounts:
            for _ in range(self.swarm_wallet_count):
                acct = Account.create()
                self.swarm_accounts.append(acct)
                self.swarm_nonces[acct.address] = 0
                self.swarm_locks[acct.address] = asyncio.Lock()

        limit = min(target_count or self.swarm_wallet_count, len(self.swarm_accounts))
        if self.mock_mode:
            for acct in self.swarm_accounts[:limit]:
                self.swarm_funded_set.add(acct.address)
            return limit

        assert self.w3 is not None and self.sponsor_account is not None

        # 1) Canli gasPrice ve her ping icin gereken kesin maliyeti hesapla
        live_gas_price = await asyncio.to_thread(self._get_gas_price_blocking)
        single_ping_cost = 85_000 * live_gas_price
        min_needed_wei = single_ping_cost * 2  # en az 2 pinglik garanti
        target_fund_wei = max(
            int(Decimal("0.06") * Decimal(10**18)),
            single_ping_cost * 4,
        )

        # 2) Hangi cuzdanlarin bakiyesi yetersiz? Gercek zincir bakiyesine bak!
        def _check_balances() -> List[int]:
            assert self.w3 is not None
            return [
                int(self.w3.eth.get_balance(acct.address))
                for acct in self.swarm_accounts[:limit]
            ]

        balances = await asyncio.to_thread(_check_balances)
        to_fund = [
            acct for acct, bal in zip(self.swarm_accounts[:limit], balances)
            if bal < min_needed_wei
        ]

        fund_errors: List[str] = []
        if to_fund:
            # Sponsor'dan tum eksik cuzdanlara ardisik nonce ile hizli toplu fonlama
            async with self.tx_lock:
                def _fund_all_blocking() -> List[str]:
                    assert self.w3 is not None and self.sponsor_account is not None
                    errs: List[str] = []
                    nonce = self.w3.eth.get_transaction_count(
                        self.sponsor_account.address, "pending"
                    )
                    tx_hashes = []
                    for acct in to_fund:
                        tx = {
                            "from": self.sponsor_account.address,
                            "to": acct.address,
                            "value": target_fund_wei,
                            "gas": 21_000,
                            "gasPrice": live_gas_price,
                            "nonce": nonce,
                            "chainId": self.chain_id,
                        }
                        signed = self.sponsor_account.sign_transaction(tx)
                        try:
                            h = self.w3.eth.send_raw_transaction(signed.raw_transaction)
                            tx_hashes.append(h)
                            nonce += 1
                            time.sleep(0.05)
                        except Exception as exc:
                            errs.append(f"{acct.address[:8]}: {exc}")
                            # Nonce'u tazele
                            try:
                                nonce = self.w3.eth.get_transaction_count(
                                    self.sponsor_account.address, "pending"
                                )
                            except Exception:
                                pass
                            time.sleep(0.25)

                    self.local_nonce = nonce
                    # Son gonderilen fonlama TX'inin kesinlesmesini bekle (Monad 0.6s finality)
                    if tx_hashes:
                        try:
                            self.w3.eth.wait_for_transaction_receipt(
                                tx_hashes[-1], timeout=20, poll_latency=0.25
                            )
                        except Exception as exc:
                            errs.append(f"receipt_wait: {exc}")
                        time.sleep(0.8)
                    return errs

                fund_errors = await asyncio.to_thread(_fund_all_blocking)
            balances = await asyncio.to_thread(_check_balances)

        for acct, bal in zip(self.swarm_accounts[:limit], balances):
            if bal >= min_needed_wei:
                self.swarm_funded_set.add(acct.address)

        self.last_swarm_debug = {
            "gasPriceGwei": round(live_gas_price / 1e9, 2),
            "targetFundMon": f"{Decimal(target_fund_wei) / Decimal(10**18):.4f}",
            "readyCount": sum(1 for b in balances if b >= min_needed_wei),
            "totalChecked": limit,
            "sampleBalancesMon": [
                f"{Decimal(b) / Decimal(10**18):.4f}" for b in balances[:4]
            ],
            "fundErrors": fund_errors[:3],
        }
        return limit

    async def send_swarm_batch(
        self, coords: List[Tuple[int, int, int]]
    ) -> Tuple[List[Dict[str, Any]], List[str]]:
        """
        Tum swarm TX'lerini tek gasPrice + offline imzalama + 60ms aralikli paralel yayinla
        gonderir. Public RPC 429 rate-limit'ine takilmadan 12/12 TX'in 1-2 Monad blogunda
        onaylanmasini saglar.
        """
        if self.mock_mode:
            results = []
            for idx, px, py in coords:
                acct = self.swarm_accounts[idx]
                results.append(
                    {
                        "player": acct.address,
                        "nickname": f"Sensor-{idx + 1:02d}",
                        "x": int(px),
                        "y": int(py),
                        "txHash": "0x" + os.urandom(32).hex(),
                        "latencyMs": 180 + (idx % 5) * 45,
                        "blockNumber": 1,
                    }
                )
            return results, []

        assert self.w3 is not None and self.contract is not None

        # 12 ayri cagri yerine TUM batch icin TEK gas_price RPC cagrisi
        shared_gas_price = await asyncio.to_thread(self._get_gas_price_blocking)

        async def _fire_one(pos: int, index: int, px: int, py: int) -> Dict[str, Any]:
            # Public RPC 429 rate-limit'i asmamak icin 60ms mikro yayilim (12 TX = 0.7 sn)
            if pos > 0:
                await asyncio.sleep(pos * 0.06)

            acct = self.swarm_accounts[index]
            lock = self.swarm_locks[acct.address]
            t0 = time.perf_counter()

            async with lock:
                last_err: Optional[Exception] = None
                for attempt in range(3):
                    try:
                        def _exec_ping() -> Tuple[str, Dict[str, Any]]:
                            assert self.w3 is not None and self.contract is not None
                            nonce = self.swarm_nonces.get(acct.address)
                            if nonce is None:
                                nonce = self.w3.eth.get_transaction_count(
                                    acct.address, "pending"
                                )

                            tx = self.contract.functions.sendPing(
                                int(px), int(py)
                            ).build_transaction(
                                {
                                    "from": acct.address,
                                    "chainId": self.chain_id,
                                    "nonce": nonce,
                                    "gas": 85_000,
                                    "gasPrice": shared_gas_price,
                                }
                            )
                            signed = acct.sign_transaction(tx)
                            tx_hash, receipt = self._send_signed_raw_blocking(
                                signed.raw_transaction
                            )
                            self.swarm_nonces[acct.address] = nonce + 1
                            return tx_hash, receipt or {}

                        tx_hash, receipt = await asyncio.to_thread(_exec_ping)
                        latency_ms = int((time.perf_counter() - t0) * 1000)
                        block_num = receipt.get("blockNumber", 0)
                        if isinstance(block_num, str) and block_num.startswith("0x"):
                            block_num = int(block_num, 16)

                        return {
                            "player": acct.address,
                            "nickname": f"Sensor-{index + 1:02d}",
                            "x": int(px),
                            "y": int(py),
                            "txHash": tx_hash,
                            "latencyMs": latency_ms,
                            "blockNumber": int(block_num or 0),
                        }
                    except Exception as exc:
                        last_err = exc
                        err_txt = str(exc).lower()
                        if "nonce" in err_txt or "underpriced" in err_txt:
                            self.swarm_nonces[acct.address] = None
                        delay = 0.85 if "insufficient" in err_txt else 0.35 * (attempt + 1)
                        await asyncio.sleep(delay)

                raise last_err or RuntimeError("Swarm ping basarisiz")

        raw_results = await asyncio.gather(
            *(_fire_one(pos, idx, px, py) for pos, (idx, px, py) in enumerate(coords)),
            return_exceptions=True,
        )

        successes: List[Dict[str, Any]] = []
        errors: List[str] = []
        for item in raw_results:
            if isinstance(item, Exception):
                errors.append(str(item))
            else:
                successes.append(item)
        return successes, errors
