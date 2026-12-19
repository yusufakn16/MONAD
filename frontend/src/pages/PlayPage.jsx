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
          { id: tx.txHash, x: tx.x, y: tx.y, type: 'ping', hint, rssi },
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

  // --- ACTIVE MOBILE RADAR CONTROLLER ---
  const mapLocked = !roundState.roundActive || wonLock;

  return (
    <div className="min-h-dvh bg-[#050a0e] text-slate-100 flex flex-col max-w-md mx-auto px-3 py-3 gap-2.5">
      {/* Top Status Bar */}
      <header className="rounded-2xl border border-slate-800 bg-[#08121a] px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                wsStatus === 'connected' ? 'bg-[#00ff9d]' : 'bg-amber-400 animate-ping'
              }`}
            />
            <span className="text-xs font-bold text-white truncate">{nickname}</span>
            <span className="text-[10px] font-mono text-slate-500">
              {shortHex(walletAddress, 5, 3)}
            </span>
          </div>
          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
            Tur #{roundState.roundId} · Havuz {roundState.prizePoolMon ?? '0.100'} MON
          </div>
        </div>

        <div className="rounded-xl border border-[#836ef9]/40 bg-[#836ef9]/15 px-2.5 py-1 text-right shrink-0">
          <div className="text-[9px] font-mono text-[#c4b5fd] flex items-center justify-end gap-1">
            <Wallet className="h-3 w-3" /> BAKİYE
          </div>
          <div className="text-xs font-mono font-bold text-white">
            {balanceMon == null ? '...' : `${balanceMon.toFixed(4)} MON`}
          </div>
        </div>
      </header>

      {/* Signal Feedback / Hint Strip */}
      <div className="min-h-[46px] flex items-center">
        {errorMsg ? (
          <div className="w-full rounded-xl border border-[#ff3b5c]/50 bg-[#ff3b5c]/15 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="truncate">{errorMsg}</span>
          </div>
        ) : feedback?.type === 'jammer' ? (
          <div className="w-full rounded-xl border border-[#ff3b5c]/50 bg-[#ff3b5c]/15 px-3 py-2 text-xs font-mono text-rose-200 flex items-center justify-between">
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
            className={`w-full rounded-xl border px-3 py-2 text-xs font-mono flex items-center justify-between gap-2 ${
              hintStyle(feedback.hint).badge
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="font-bold">{hintStyle(feedback.hint).label}</span>
              <span className="opacity-85">
                {feedback.rssiDbm != null
                  ? `${feedback.rssiDbm.toFixed(1)} dBm`
                  : `RSSI %${Math.round(feedback.rssi * 100)}`}
              </span>
              {feedback.jammed && (
                <span className="rounded bg-[#ff3b5c]/40 px-1 text-[10px]">PARAZİT</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[#00ff9d]">+{feedback.infoGain.toFixed(1)} IG</span>
              <span className="opacity-80">{feedback.latencyMs}ms</span>
            </div>
          </div>
        ) : (
          <div className="w-full rounded-xl border border-slate-800 bg-[#08121a] px-3 py-2 text-xs font-mono text-slate-400 text-center">
            Haritada bir noktaya dokun → Monad&apos;a anlık {mode === 'ping' ? 'SOS Ping' : 'Jammer'} at
          </div>
        )}
      </div>

      {/* Interactive Circular Touch Radar Area over Erciyes Dağı */}
      <div className="relative w-full aspect-square rounded-full border-2 border-[#00ff9d]/40 bg-[#050a0e] overflow-hidden shadow-[0_0_35px_rgba(0,255,157,0.12)] ring-4 ring-[#836ef9]/15">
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

          {/* Sending Overlay (Anti double-tap / nonce collision guard) */}
          {isSending && (
            <div className="absolute inset-0 bg-[#050a0e]/65 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
              <Loader2 className="h-8 w-8 text-[#00ff9d] animate-spin" />
              <div className="text-xs font-mono font-bold text-[#00ff9d]">
                Monad&apos;a yazılıyor...
              </div>
              <div className="text-[10px] font-mono text-slate-400">
                Burner Wallet sessizce imzalıyor
              </div>
            </div>
          )}

          {/* Winner Lock Overlay (protects lastPing slot for on-chain dx^2+dy^2 <= 1600) */}
          {wonLock && roundState.roundActive && (
            <div className="absolute inset-0 bg-[#041912]/88 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center gap-2">
              <Lock className="h-8 w-8 text-[#00ff9d]" />
              <div className="text-sm font-mono font-bold text-[#00ff9d]">
                HEDEF KİLİTLENDİ — ÖDÜL ZİNCİRDE DOĞRULANIYOR!
              </div>
              <p className="text-xs text-slate-300">
                On-chain mesafe kanıtı (dx²+dy² ≤ 1600) onaylanırken harita kilitlendi.
              </p>
            </div>
          )}

          {/* Round Ended / Waiting Overlay */}
          {!roundState.roundActive && (
            <div className="absolute inset-0 bg-[#050a0e]/88 backdrop-blur-sm flex flex-col items-center justify-center p-5 text-center gap-2.5">
              {playResult ? (
                <>
                  <Trophy className="h-9 w-9 text-[#00ff9d]" />
                  <div className="text-sm font-mono font-bold text-[#00ff9d]">
                    TUR #{roundState.roundId} TAMAMLANDI!
                  </div>
                  <div className="text-xs text-slate-200">
                    Kazanan: <span className="font-bold text-white">{playResult.winnerNickname}</span>
                    {playResult.mvpNickname && (
                      <>
                        {' · '}MVP:{' '}
                        <span className="font-bold text-[#c4b5fd]">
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
                      className="inline-flex items-center gap-1 rounded-lg border border-[#00ff9d]/40 bg-[#00ff9d]/10 px-3 py-1 text-[11px] font-mono text-[#00ff9d]"
                    >
                      Explorer Doğrulama
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <div className="text-[11px] font-mono text-slate-400 mt-1">
                    Yeni tur başladığında harita otomatik açılacak...
                  </div>
                </>
              ) : (
                <>
                  <ShieldAlert className="h-8 w-8 text-amber-400" />
                  <div className="text-sm font-mono font-bold text-amber-300">
                    YENİ TUR BEKLENİYOR
                  </div>
                  <p className="text-xs text-slate-400">
                    Sahne ekranından yeni tur başlatıldığında otomatik devam edeceksin.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact Mode Buttons (Ping / Jammer) */}
      <div className="grid grid-cols-2 gap-2 mt-auto">
        <button
          type="button"
          onClick={() => setMode('ping')}
          disabled={isSending}
          className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
            mode === 'ping'
              ? 'border-[#00ff9d] bg-[#00ff9d]/15 shadow-[0_0_16px_rgba(0,255,157,0.18)]'
              : 'border-slate-800 bg-[#08121a] opacity-75 hover:opacity-100'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Crosshair className="h-3.5 w-3.5 text-[#00ff9d]" />
            SOS Ping
          </div>
          <div className="text-[10px] font-mono text-[#00ff9d] mt-0.5">
            Ücretsiz · Bilgi Kazancı
          </div>
        </button>

        <button
          type="button"
          onClick={() => canUseJammer && setMode('jammer')}
          disabled={isSending || !canUseJammer}
          className={`rounded-xl border px-3 py-2.5 text-left transition ${
            !canUseJammer
              ? 'border-slate-800 bg-[#08121a] opacity-40 cursor-not-allowed'
              : mode === 'jammer'
              ? 'border-[#ff3b5c] bg-[#ff3b5c]/15 shadow-[0_0_16px_rgba(255,59,92,0.2)] cursor-pointer'
              : 'border-slate-800 bg-[#08121a] opacity-75 hover:opacity-100 cursor-pointer'
          }`}
        >
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Zap className="h-3.5 w-3.5 text-[#ff3b5c]" />
            Jammer At
          </div>
          <div className="text-[10px] font-mono text-rose-300 mt-0.5">
            {canUseJammer ? '0.005 MON · 20sn Parazit' : 'Yetersiz (< 0.006 MON)'}
          </div>
        </button>
      </div>

      {/* Tiny Legend Footer */}
      <div className="flex items-center justify-between px-1 text-[10px] font-mono text-slate-500">
        <span>Son 5 ping haritada tutulur</span>
        <span>0.3s Blok · Monad Testnet</span>
      </div>
    </div>
  );
}
