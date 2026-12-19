import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  Loader2,
  Lock,
  Radio,
  ShieldAlert,
  Trophy,
  Wallet,
  Zap,
} from 'lucide-react';
import { CONFIG, shortHex, txExplorerUrl } from '../config.js';
import {
  getRoundStatus,
  joinGame,
  subscribePlayWS,
  verifyJammer,
  verifyPing,
} from '../lib/api.js';
import {
  deployJammerTx,
  fetchMonBalance,
  getOrCreateBurnerAccount,
  sendPingTx,
} from '../lib/wallet.js';
import MountainMapLayer from '../components/MountainMapLayer.jsx';

const NICK_STORAGE_KEY = 'phantom_radar_nickname';

function hintStyle(hint) {
  const h = (hint || '').toUpperCase();
  if (h.includes('COK') || h.includes('ÇOK')) {
    return {
      dot: '#ff3b5c',
      badge: 'border-[#ff3b5c]/60 bg-[#ff3b5c]/20 text-rose-200',
      label: '🔥 ÇOK SICAK!',
    };
  }
  if (h.includes('SICAK')) {
    return {
      dot: '#f59e0b',
      badge: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
      label: '🟠 SICAK',
    };
  }
  if (h.includes('ILIK')) {
    return {
      dot: '#38bdf8',
      badge: 'border-sky-400/50 bg-sky-500/20 text-sky-200',
      label: '🔵 ILIK',
    };
  }
  return {
    dot: '#64748b',
    badge: 'border-slate-600 bg-slate-800/80 text-slate-300',
    label: '❄️ SOĞUK',
  };
}

function normalizePlayResult(data) {
  const raw = data?.result || data?.winner || null;
  if (!raw) return null;
  return {
    winnerNickname: raw.winnerNickname || raw.nickname || 'Kazanan',
    mvpNickname: raw.mvpNickname || raw.winnerNickname || raw.nickname || '',
    finishTxHash: raw.finishTxHash || raw.txHash || '',
    winnerPrizeMon: raw.winnerPrizeMon,
    reliefFundMon: raw.reliefFundMon,
    targetX: raw.targetX,
    targetY: raw.targetY,
  };
}

export default function PlayPage() {
  const [nickname, setNickname] = useState(
    () => localStorage.getItem(NICK_STORAGE_KEY) || ''
  );
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [balanceMon, setBalanceMon] = useState(null);

  // Lightweight round state from WS /ws/play + GET /api/round-status
  const [roundState, setRoundState] = useState({
    roundId: 1,
    roundActive: true,
    prizePoolMon: '0.100',
    result: null,
  });
  const [wsStatus, setWsStatus] = useState('connecting');

  // Gameplay UI state
  const [mode, setMode] = useState('ping'); // 'ping' | 'jammer'
  const [isSending, setIsSending] = useState(false);
  const [wonLock, setWonLock] = useState(false);
  const [myPings, setMyPings] = useState([]); // last 5 pings: { id, x, y, rssi, hint, type }
  const [feedback, setFeedback] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [tapRipple, setTapRipple] = useState(null);

  const prevRoundIdRef = useRef(null);

  const refreshBalance = useCallback(async (addr, retryIfZero = false) => {
    if (!addr) return;
    try {
      const bal = await fetchMonBalance(addr);
      setBalanceMon(bal);
      if (retryIfZero && bal === 0) {
        setTimeout(async () => {
          try {
            const retryBal = await fetchMonBalance(addr);
            setBalanceMon(retryBal);
          } catch {
            // ignore
          }
        }, 1000);
      }
    } catch {
      // ignore balance error silently
    }
  }, []);

  // Apply incoming round state & clear old pings whenever roundId increments
  const applyRoundState = useCallback((incoming) => {
    if (!incoming) return;
    setRoundState((prev) => ({
      ...prev,
      ...incoming,
    }));

    if (
      incoming.roundId != null &&
      prevRoundIdRef.current != null &&
      incoming.roundId !== prevRoundIdRef.current
    ) {
      // New round started: clear previous 5 pings & unlock map
      setMyPings([]);
      setWonLock(false);
      setFeedback(null);
      setErrorMsg(null);
    }
    if (incoming.roundId != null) {
      prevRoundIdRef.current = incoming.roundId;
    }
  }, []);

  // Subscribe to lightweight /ws/play + initial /api/round-status once joined
  useEffect(() => {
    if (!joined) return;
    let active = true;

    getRoundStatus()
      .then((st) => {
        if (active) applyRoundState(st);
      })
      .catch(() => {});

    const unsub = subscribePlayWS({
      onData: (data) => {
        if (active) applyRoundState(data);
      },
      onStatus: setWsStatus,
    });

    return () => {
      active = false;
      unsub();
    };
  }, [joined, applyRoundState]);

  const canUseJammer = useMemo(() => {
    if (balanceMon == null) return true;
    return balanceMon >= CONFIG.MIN_BALANCE_FOR_JAMMER;
  }, [balanceMon]);

  // If balance drops below 0.006 MON while in jammer mode, revert to ping mode
  useEffect(() => {
    if (!canUseJammer && mode === 'jammer') {
      setMode('ping');
    }
  }, [canUseJammer, mode]);

  const handleJoin = async (e) => {
    e.preventDefault();
    const cleaned = nickname.trim();
    if (!cleaned) {
      setErrorMsg('Lütfen kısa bir takma ad girin.');
      return;
    }

    setJoining(true);
    setErrorMsg(null);
    try {
      localStorage.setItem(NICK_STORAGE_KEY, cleaned);
      const account = getOrCreateBurnerAccount();
      setWalletAddress(account.address);

      await joinGame(account.address, cleaned);
      await refreshBalance(account.address, true);
      setJoined(true);
    } catch (err) {
      setErrorMsg(err?.message || 'Katılım sırasında bağlantı hatası oluştu.');
    } finally {
      setJoining(false);
    }
  };

  const handleMapPointerDown = async (e) => {
    if (isSending || wonLock || !roundState.roundActive) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const x = Math.max(0, Math.min(1000, Math.round(relX * 1000)));
    const y = Math.max(0, Math.min(1000, Math.round(relY * 1000)));

    setTapRipple({ x, y, id: Date.now() });
    setErrorMsg(null);
    setIsSending(true);

    try {
      if (mode === 'jammer') {
        if (!canUseJammer) {
          throw new Error('Jammer için en az 0.006 MON bakiye gerekli.');
        }
        const tx = await deployJammerTx(x, y);
        const res = await verifyJammer({
          txHash: tx.txHash,
          address: tx.address,
          nickname: nickname.trim(),
          x: tx.x,
          y: tx.y,
          latencyMs: tx.latencyMs,
        });

        setFeedback({
          type: 'jammer',
          text: `🚨 Jammer aktif (${res?.activeForSec ?? 20} sn) · ${tx.latencyMs}ms`,
          txHash: tx.txHash,
        });
        setMyPings((prev) => [
          ...prev.slice(-4),
          { id: tx.txHash, x: tx.x, y: tx.y, type: 'jammer', hint: 'JAMMER', rssi: 0 },
        ]);
        await refreshBalance(tx.address);
      } else {
        const tx = await sendPingTx(x, y);
        const res = await verifyPing({
          txHash: tx.txHash,
          address: tx.address,
          nickname: nickname.trim(),
          x: tx.x,
          y: tx.y,
          latencyMs: tx.latencyMs,
        });

        const hint = res?.hint || 'ILIK';
        const rssi = Number(res?.rssi ?? 0);
        const infoGain = Number(res?.infoGain ?? 0);

        if (hint.toUpperCase().includes('COK') || hint.toUpperCase().includes('ÇOK')) {
          navigator.vibrate?.([80, 40, 120]);
        }

        setMyPings((prev) => [
          ...prev.slice(-4),
          {
            id: tx.txHash,
            x: tx.x,
            y: tx.y,
            type: 'ping',
            hint,
            rssi,
            rssiDbm: res?.rssiDbm != null ? Number(res.rssiDbm) : null,
            latencyMs: tx.latencyMs,
          },
        ]);

        setFeedback({
          type: 'ping',
          hint,
          rssi,
          rssiDbm: res?.rssiDbm != null ? Number(res.rssiDbm) : null,
          infoGain,
          latencyMs: tx.latencyMs,
          jammed: Boolean(res?.jammed),
          txHash: tx.txHash,
        });

        if (res?.won) {
          // Lock map so winner's on-chain lastPing slot is NOT overwritten before finishRound verifies dx^2+dy^2<=1600
          setWonLock(true);
          navigator.vibrate?.([120, 50, 120, 50, 200]);
        }

        await refreshBalance(tx.address);
      }
    } catch (err) {
      console.error('[PhantomRadar TX Error]', err);
      const rawMsg = err?.shortMessage || err?.details || err?.message || 'İşlem gönderilemedi.';
      setErrorMsg(rawMsg);
    } finally {
      setIsSending(false);
    }
  };

  const playResult = normalizePlayResult(roundState);

  // --- JOIN SCREEN ---
  if (!joined) {
    return (
      <div className="min-h-dvh bg-[#050a0e] text-slate-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleJoin}
          className="w-full max-w-sm rounded-3xl border border-[#836ef9]/35 bg-[#08121a] p-6 shadow-[0_0_50px_rgba(131,110,249,0.14)]"
        >
          <div className="flex items-center gap-3 mb-4">
            <div className="h-11 w-11 rounded-2xl bg-[#836ef9]/20 border border-[#836ef9]/50 flex items-center justify-center text-[#836ef9]">
              <Radio className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-wider text-white">PHANTOM RADAR</h1>
              <p className="text-[11px] font-mono text-slate-400">
                Monad Testnet · 2D Sinyal Tatbikatı
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#050a0e] p-3.5 mb-4 text-xs text-slate-300 space-y-2 leading-relaxed">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#00ff9d] mb-1">
              Nasıl Oynanır?
            </div>
            <div>
              ✓ <strong className="text-white">SOS Ping (Ücretsiz):</strong> Haritada dokunduğun
              noktadan sinyal gücü (dBm) ve sıcaklık ipucu al, gizli vericiyi üçgenleyerek bul.
            </div>
            <div>
              ✓ <strong className="text-white">Jammer (0.005 MON):</strong> Rakiplerin ölçümünü 20
              sn bozan parazit bırak; ücret direkt ödül havuzuna eklenir.
            </div>
            <div>
              ✓ <strong className="text-white">Ödül Paylaşımı:</strong> Hedefi bulan{' '}
              <span className="text-[#00ff9d]">%60</span>, alanı en çok daraltan{' '}
              <span className="text-[#c4b5fd]">%20 MVP</span>, kalan{' '}
              <span className="text-sky-300">%20 Afet Fonu</span>&apos;na otomatik aktarılır.
            </div>
            <div className="pt-1.5 border-t border-slate-800/80 text-[10px] font-mono text-slate-400">
              Cüzdanın ve 0.03 Test MON bakiyen girişte otomatik hazırlanır.
            </div>
          </div>

          <label className="block text-xs font-mono text-slate-400 mb-1.5">
            OPERATÖR TAKMA ADI
          </label>
          <input
            type="text"
            maxLength={16}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="Örn: Ali, Radar01..."
            className="w-full rounded-xl border border-slate-700 bg-[#050a0e] px-3.5 py-3 text-sm text-white focus:border-[#00ff9d] focus:outline-none mb-3"
          />

          {errorMsg && (
            <div className="mb-3 rounded-xl border border-[#ff3b5c]/50 bg-[#ff3b5c]/10 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={joining}
            className="w-full rounded-xl bg-[#00ff9d] hover:bg-[#00e68d] disabled:opacity-50 px-4 py-3.5 text-sm font-bold text-[#04120c] transition flex items-center justify-center gap-2 cursor-pointer"
          >
            {joining ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Cüzdan Fonlanıyor...
              </>
            ) : (
              'Tatbikata Katıl'
            )}
          </button>

          <div className="mt-4 text-center text-[10px] font-mono text-slate-500">
            {CONFIG.MOCK_MODE ? 'MOCK SİMÜLASYON MODU' : `Chain ID: ${CONFIG.CHAIN_ID}`}
          </div>
        </form>
      </div>
    );
  }

  // --- ACTIVE MOBILE + DESKTOP RADAR CONTROLLER ---
  const mapLocked = !roundState.roundActive || wonLock;

  return (
    <div className="min-h-dvh bg-[#07090d] text-zinc-100 flex items-center justify-center p-3 lg:p-5">
      <div className="w-full max-w-md lg:max-w-5xl grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-4 lg:gap-6 items-start">
        {/* LEFT: Interactive Radar Controller (Full Mobile Experience) */}
        <div className="flex flex-col gap-2.5 w-full">
          {/* Top Status Bar */}
          <header className="border border-zinc-800 bg-[#090b0f] px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    wsStatus === 'connected' ? 'bg-emerald-400' : 'bg-amber-400 animate-ping'
                  }`}
                />
                <span className="text-xs font-bold text-white truncate">{nickname}</span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {shortHex(walletAddress, 5, 3)}
                </span>
              </div>
              <div className="text-[10px] font-mono text-zinc-400 mt-0.5 tabular-nums">
                TUR #{roundState.roundId} · HAVUZ {roundState.prizePoolMon ?? '0.100'} MON
              </div>
            </div>

            <div className="border border-zinc-700 bg-[#0c0f14] px-2.5 py-1 text-right shrink-0">
              <div className="text-[9px] font-mono text-zinc-400 flex items-center justify-end gap-1">
                <Wallet className="h-3 w-3 text-emerald-400" /> BAKİYE
              </div>
              <div className="text-xs font-mono font-bold text-zinc-100 tabular-nums">
                {balanceMon == null ? '...' : `${balanceMon.toFixed(4)} MON`}
              </div>
            </div>
          </header>

          {/* Signal Feedback / Hint Strip */}
          <div className="min-h-[46px] flex items-center">
            {errorMsg ? (
              <div className="w-full border border-rose-500/50 bg-rose-950/30 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span className="truncate">{errorMsg}</span>
              </div>
            ) : feedback?.type === 'jammer' ? (
              <div className="w-full border border-rose-500/50 bg-rose-950/30 px-3 py-2 text-xs font-mono text-rose-200 flex items-center justify-between">
                <span>{feedback.text}</span>
                <a
                  href={txExplorerUrl(feedback.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-rose-300 underline"
                >
                  TX
                </a>
              </div>
            ) : feedback?.type === 'ping' ? (
              <div
                className={`w-full border px-3 py-2 text-xs font-mono flex items-center justify-between gap-2 ${
                  hintStyle(feedback.hint).badge
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-bold">{hintStyle(feedback.hint).label}</span>
                  <span className="opacity-85 tabular-nums">
                    {feedback.rssiDbm != null
                      ? `${feedback.rssiDbm.toFixed(1)} dBm`
                      : `RSSI %${Math.round(feedback.rssi * 100)}`}
                  </span>
                  {feedback.jammed && (
                    <span className="bg-rose-500/40 px-1 text-[10px]">PARAZİT</span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  <span className="text-emerald-300">+{feedback.infoGain.toFixed(1)} IG</span>
                  <span className="opacity-80">{feedback.latencyMs}ms</span>
                </div>
              </div>
            ) : (
              <div className="w-full border border-zinc-800 bg-[#090b0f] px-3 py-2 text-xs font-mono text-zinc-400 text-center">
                Haritada bir noktaya dokun → Monad&apos;a anlık {mode === 'ping' ? 'SOS Ping' : 'Jammer'} at
              </div>
            )}
          </div>

          {/* Interactive Circular Touch Radar Area over Erciyes Dağı */}
          <div className="relative w-full aspect-square rounded-full border border-zinc-700/80 bg-[#07090d] overflow-hidden shadow-[inset_0_0_35px_rgba(0,0,0,0.85)] ring-1 ring-emerald-500/20">
            <MountainMapLayer mapType="s" />
            <div
              onPointerDown={handleMapPointerDown}
              className={`relative z-10 w-full h-full touch-none select-none ${
                mapLocked || isSending ? 'cursor-not-allowed' : 'cursor-crosshair'
              }`}
            >
              {/* SVG Tactical Grid */}
              <svg
                viewBox="0 0 1000 1000"
                className="w-full h-full block pointer-events-none"
              >
                {[200, 400, 600, 800].map((v) => (
                  <g key={v}>
                    <line x1={v} y1="0" x2={v} y2="1000" stroke="rgba(0,255,157,0.1)" strokeWidth="2" />
                    <line x1="0" y1={v} x2="1000" y2={v} stroke="rgba(0,255,157,0.1)" strokeWidth="2" />
                  </g>
                ))}
                {[180, 340, 480].map((r) => (
                  <circle
                    key={r}
                    cx="500"
                    cy="500"
                    r={r}
                    fill="none"
                    stroke="rgba(0,255,157,0.16)"
                    strokeWidth="2"
                  />
                ))}
                <line x1="500" y1="0" x2="500" y2="1000" stroke="rgba(0,255,157,0.2)" strokeWidth="2" />
                <line x1="0" y1="500" x2="1000" y2="500" stroke="rgba(0,255,157,0.2)" strokeWidth="2" />

                {/* Player's last 5 pings colored by heat */}
                {myPings.map((p, idx) => {
                  const isJam = p.type === 'jammer';
                  const color = isJam ? '#ff3b5c' : hintStyle(p.hint).dot;
                  const isLast = idx === myPings.length - 1;
                  return (
                    <g key={p.id}>
                      {isJam && (
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r="150"
                          fill="rgba(255,59,92,0.08)"
                          stroke="#ff3b5c"
                          strokeWidth="3"
                          strokeDasharray="12 10"
                        />
                      )}
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={isLast ? 26 : 16}
                        fill={color}
                        fillOpacity={isLast ? 0.25 : 0.14}
                        stroke={color}
                        strokeWidth={isLast ? 4 : 2.5}
                      />
                      <circle cx={p.x} cy={p.y} r={isLast ? 9 : 6} fill={color} />
                    </g>
                  );
                })}
              </svg>

              {/* Animated tap feedback ring */}
              {tapRipple && (
                <span
                  key={tapRipple.id}
                  style={{
                    left: `${tapRipple.x / 10}%`,
                    top: `${tapRipple.y / 10}%`,
                  }}
                  className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 h-10 w-10 rounded-full border-2 animate-pulse-ring ${
                    mode === 'jammer' ? 'border-[#ff3b5c]' : 'border-[#00ff9d]'
                  }`}
                />
              )}

              {/* Sending Overlay */}
              {isSending && (
                <div className="absolute inset-0 bg-[#07090d]/70 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
                  <Loader2 className="h-8 w-8 text-emerald-400 animate-spin" />
                  <div className="text-xs font-mono font-bold text-emerald-400">
                    Monad&apos;a yazılıyor...
                  </div>
                  <div className="text-[10px] font-mono text-zinc-400">
                    Burner Wallet sessizce imzalıyor
                  </div>
                </div>
              )}

              {/* Winner Lock Overlay */}
              {wonLock && roundState.roundActive && (
                <div className="absolute inset-0 bg-[#041912]/88 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center gap-2">
                  <Lock className="h-8 w-8 text-emerald-400" />
                  <div className="text-sm font-mono font-bold text-emerald-400">
                    HEDEF KİLİTLENDİ — ÖDÜL ZİNCİRDE DOĞRULANIYOR!
                  </div>
                  <p className="text-xs text-zinc-300">
                    On-chain mesafe kanıtı onaylanırken harita kilitlendi.
                  </p>
                </div>
              )}

              {/* Round Ended / Waiting Overlay */}
              {!roundState.roundActive && (
                <div className="absolute inset-0 bg-[#07090d]/88 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center gap-2.5">
                  {playResult ? (
                    <>
                      <Trophy className="h-9 w-9 text-emerald-400" />
                      <div className="text-sm font-mono font-bold text-emerald-400">
                        TUR #{roundState.roundId} TAMAMLANDI!
                      </div>
                      <div className="text-xs text-zinc-200">
                        Kazanan:{' '}
                        <span className="font-bold text-white">{playResult.winnerNickname}</span>
                        {playResult.mvpNickname && (
                          <>
                            {' · '}MVP:{' '}
                            <span className="font-bold text-zinc-200">
                              {playResult.mvpNickname}
                            </span>
                          </>
                        )}
                      </div>
                      {playResult.finishTxHash && (
                        <a
                          href={txExplorerUrl(playResult.finishTxHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-[11px] font-mono text-emerald-400"
                        >
                          Explorer Doğrulama
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <div className="text-[11px] font-mono text-zinc-400 mt-1">
                        Yeni tur başladığında harita otomatik açılacak...
                      </div>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="h-8 w-8 text-amber-400" />
                      <div className="text-sm font-mono font-bold text-amber-300">
                        YENİ TUR BEKLENİYOR
                      </div>
                      <p className="text-xs text-zinc-400">
                        Sahne ekranından yeni tur başlatıldığında otomatik devam edeceksin.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Mode Buttons (Ping / Jammer) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('ping')}
              disabled={isSending}
              className={`border px-3 py-2.5 text-left transition cursor-pointer ${
                mode === 'ping'
                  ? 'border-emerald-400 bg-emerald-500/10'
                  : 'border-zinc-800 bg-[#090b0f] opacity-75 hover:opacity-100'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Crosshair className="h-3.5 w-3.5 text-emerald-400" />
                SOS Ping
              </div>
              <div className="text-[10px] font-mono text-emerald-400 mt-0.5">
                Ücretsiz · Bilgi Kazancı
              </div>
            </button>

            <button
              type="button"
              onClick={() => canUseJammer && setMode('jammer')}
              disabled={isSending || !canUseJammer}
              className={`border px-3 py-2.5 text-left transition ${
                !canUseJammer
                  ? 'border-zinc-800 bg-[#090b0f] opacity-40 cursor-not-allowed'
                  : mode === 'jammer'
                  ? 'border-rose-500 bg-rose-500/10 cursor-pointer'
                  : 'border-zinc-800 bg-[#090b0f] opacity-75 hover:opacity-100 cursor-pointer'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Zap className="h-3.5 w-3.5 text-rose-400" />
                Jammer At
              </div>
              <div className="text-[10px] font-mono text-rose-300 mt-0.5">
                {canUseJammer ? '0.005 MON · 20sn Parazit' : 'Yetersiz (< 0.006 MON)'}
              </div>
            </button>
          </div>

          <div className="flex items-center justify-between px-1 text-[10px] font-mono text-zinc-500">
            <span>Son 5 ping haritada tutulur</span>
            <span>0.3s Blok · Monad Testnet</span>
          </div>
        </div>

        {/* RIGHT: Desktop Informative Operator Briefing & Live Log Panel */}
        <aside className="border border-zinc-800 bg-[#090b0f] divide-y divide-zinc-800/80 text-xs">
          {/* 1. Mission & How to Play */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-emerald-400 font-semibold">
                OPERATÖR REHBERİ · NASIL OYNANIR?
              </span>
              <a
                href="/stage"
                className="text-[10px] font-mono text-zinc-400 hover:text-zinc-100 underline decoration-zinc-700"
              >
                Sahne Radarı →
              </a>
            </div>
            <div className="space-y-2 text-[11px] text-zinc-300 leading-relaxed">
              <div className="border-l-2 border-emerald-500/60 pl-2.5">
                <strong className="text-zinc-100">01 · SOS Ping (Ücretsiz):</strong> Haritada
                dokunduğun nokta doğrudan Monad blokzincirine yazılır; gelen sıcaklık ve{' '}
                <span className="font-mono text-emerald-400">dBm</span> ipucuyla gizli vericiyi
                üçgenle.
              </div>
              <div className="border-l-2 border-rose-500/60 pl-2.5">
                <strong className="text-zinc-100">02 · Jammer (0.005 MON):</strong> Rakiplerin
                sinyal ölçümünü 20 sn bozan parazit bölgesi oluşturur; ödenen ücret ödül havuzunu
                büyütür.
              </div>
              <div className="border-l-2 border-sky-500/60 pl-2.5">
                <strong className="text-zinc-100">03 · Anlık Ödül Dağıtımı:</strong> Hedefe 40
                birim içine ilk giren <span className="text-emerald-400 font-mono">%60</span>,
                belirsizliği en çok daraltan <span className="text-zinc-100 font-mono">%20 MVP</span>,
                kalan <span className="text-sky-400 font-mono">%20 Afet Fonu</span>&apos;na otomatik
                aktarılır.
              </div>
            </div>
          </div>

          {/* 2. Signal Temperature Legend */}
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-zinc-500 mb-2">
              SİNYAL SICAKLIK GÖSTERGESİ
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
              <div className="flex items-center gap-2 bg-[#0d1016] border border-zinc-800 px-2.5 py-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ff3b5c] shrink-0" />
                <div>
                  <div className="text-zinc-100 font-semibold">ÇOK SICAK</div>
                  <div className="text-[9px] text-zinc-500">Hedefe çok yakın</div>
                </div>
              </div>
              <div className="flex items-center gap-2 bg-[#0d1016] border border-zinc-800 px-2.5 py-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b] shrink-0" />
                <div>
                  <div className="text-zinc-100 font-semibold">SICAK</div>
                  <div className="text-[9px] text-zinc-500">Yaklaşıyorsun</div>
                </div>
              </div>
              <div className="flex items-center gap-2 bg-[#0d1016] border border-zinc-800 px-2.5 py-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#38bdf8] shrink-0" />
                <div>
                  <div className="text-zinc-100 font-semibold">ILIK</div>
                  <div className="text-[9px] text-zinc-500">Orta mesafe</div>
                </div>
              </div>
              <div className="flex items-center gap-2 bg-[#0d1016] border border-zinc-800 px-2.5 py-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#64748b] shrink-0" />
                <div>
                  <div className="text-zinc-100 font-semibold">SOĞUK</div>
                  <div className="text-[9px] text-zinc-500">Farklı bölge dene</div>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Player's Own Last 5 Pings Log */}
          <div className="p-4">
            <div className="flex items-center justify-between text-[10px] font-mono mb-2">
              <span className="uppercase tracking-[0.14em] text-zinc-500">
                SON HAMLELERİN (MAX 5)
              </span>
              <span className="text-zinc-500 tabular-nums">{myPings.length}/5</span>
            </div>
            {myPings.length === 0 ? (
              <div className="border border-zinc-800/80 bg-[#07090d] py-3 text-center text-[10px] font-mono text-zinc-600">
                Henüz ping atmadın — sol taraftaki radara dokun.
              </div>
            ) : (
              <div className="border border-zinc-800/80 bg-[#07090d] divide-y divide-zinc-900 text-[10px] font-mono tabular-nums">
                {[...myPings].reverse().map((p) => (
                  <a
                    key={p.id}
                    href={txExplorerUrl(p.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between px-2.5 py-1.5 hover:bg-zinc-900/80 transition"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor:
                            p.type === 'jammer' ? '#ff3b5c' : hintStyle(p.hint).dot,
                        }}
                      />
                      <span className="text-zinc-200">
                        ({p.x}, {p.y})
                      </span>
                      <span className="text-zinc-500">{p.hint}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.rssiDbm != null && (
                        <span className="text-emerald-400">{p.rssiDbm.toFixed(1)} dBm</span>
                      )}
                      {p.latencyMs != null && (
                        <span className="text-zinc-500">{p.latencyMs}ms</span>
                      )}
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* 4. Burner Wallet & Network Footer */}
          <div className="p-3.5 bg-[#07090d] text-[10px] font-mono text-zinc-500 space-y-1">
            <div className="flex items-center justify-between">
              <span>CÜZDAN (BURNER)</span>
              <span className="text-zinc-300">{shortHex(walletAddress, 8, 6)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>AĞ &amp; ONAY</span>
              <span className="text-emerald-400">Monad Testnet (10143) · Pop-upsız İmza</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
