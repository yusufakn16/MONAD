import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  Award,
  CheckCircle2,
  Coins,
  ExternalLink,
  KeyRound,
  Play,
  Radio,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Trophy,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import RadarCanvas from '../components/RadarCanvas.jsx';
import SignalSparkline from '../components/SignalSparkline.jsx';
import { EconomicsModal, SponsorFundModal } from '../components/EconomicsModal.jsx';
import { CONFIG, shortHex, txExplorerUrl } from '../config.js';
import {
  adminCancelRound,
  adminRunSwarm,
  adminStartRound,
  subscribeStageWS,
} from '../lib/api.js';
import { fetchMonBalance, fundPrizePoolTx } from '../lib/wallet.js';
import {
  playJammerAlert,
  playPingSonar,
  playSponsorChime,
  playTargetLockChord,
  setSoundEnabled,
} from '../lib/sound.js';

const ADMIN_SECRET_KEY = 'phantom_admin_secret';

function normalizeResult(data) {
  const raw = data?.result || data?.winner || null;
  if (!raw) return null;
  const winnerNickname = raw.winnerNickname || raw.nickname || 'Bilinmeyen';
  const winnerAddress = raw.winnerAddress || raw.address || '';
  const mvpNickname = raw.mvpNickname || winnerNickname;
  const mvpAddress = raw.mvpAddress || winnerAddress;
  const sameWinnerAndMvp =
    raw.sameWinnerAndMvp ??
    (Boolean(winnerAddress && mvpAddress) &&
      winnerAddress.toLowerCase() === mvpAddress.toLowerCase());

  return {
    winnerNickname,
    winnerAddress,
    mvpNickname,
    mvpAddress,
    sameWinnerAndMvp,
    targetX: raw.targetX,
    targetY: raw.targetY,
    distanceSq: raw.distanceSq,
    finishTxHash: raw.finishTxHash || raw.txHash || '',
    winnerPrizeMon: raw.winnerPrizeMon ?? '0',
    mvpPrizeMon: raw.mvpPrizeMon ?? '0',
    reliefFundMon: raw.reliefFundMon ?? '0',
  };
}

export default function StagePage() {
  const [stageData, setStageData] = useState(null);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [mapType, setMapType] = useState('s'); // 's' = Uydu, 'p' = Arazi, 'n' = Gece NVD
  const [soundOn, setSoundOn] = useState(true);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('tr-TR', { hour12: false })
  );
  const [showEconomics, setShowEconomics] = useState(false);
  const [showSponsorModal, setShowSponsorModal] = useState(false);
  const [busyAction, setBusyAction] = useState(null); // 'swarm' | 'start' | 'cancel' | null
  const [toast, setToast] = useState(null);
  const [hideVictoryCard, setHideVictoryCard] = useState(false);
  const [sessionReliefTotal, setSessionReliefTotal] = useState(0);
  const [playerBalances, setPlayerBalances] = useState({});
  const recordedReliefHashesRef = React.useRef(new Set());
  const lastSoundTxRef = React.useRef(null);
  const lastSoundWinRef = React.useRef(null);

  // Admin secret modal state (never hardcoded in bundle)
  const [pendingAction, setPendingAction] = useState(null);
  const [secretInput, setSecretInput] = useState('');

  const playUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://phantom-radar.vercel.app/play';
    return `${window.location.origin}/play`;
  }, []);

  useEffect(() => {
    const unsub = subscribeStageWS({
      onData: (payload) => {
        setStageData(payload);
      },
      onStatus: setWsStatus,
    });
    return unsub;
  }, []);

  // Live C4ISR tactical clock
  useEffect(() => {
    const id = setInterval(() => {
      setClockText(new Date().toLocaleTimeString('tr-TR', { hour12: false }));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Sync Web Audio sound toggle
  useEffect(() => {
    setSoundEnabled(soundOn);
  }, [soundOn]);

  // Play crisp sonar/alert sound when new TX arrives
  useEffect(() => {
    const newest = stageData?.txFeed?.[0];
    if (!newest?.txHash || newest.txHash === lastSoundTxRef.current) return;
    if (lastSoundTxRef.current !== null) {
      if (newest.type === 'JAMMER') {
        playJammerAlert();
      } else if (newest.type === 'SPONSOR') {
        playSponsorChime();
      } else {
        const lastPing = stageData?.pings?.[stageData.pings.length - 1];
        playPingSonar(lastPing?.rssi ?? 0.5);
      }
    }
    lastSoundTxRef.current = newest.txHash;
  }, [stageData?.txFeed, stageData?.pings]);

  const result = useMemo(() => normalizeResult(stageData), [stageData]);

  // Re-show victory overlay, play lock chord & accumulate on-chain relief fund total
  useEffect(() => {
    if (result) {
      setHideVictoryCard(false);
      const key = result.finishTxHash || `round-${stageData?.roundId}`;
      if (lastSoundWinRef.current !== key) {
        lastSoundWinRef.current = key;
        playTargetLockChord();
      }
      if (!recordedReliefHashesRef.current.has(key)) {
        recordedReliefHashesRef.current.add(key);
        const amt = Number(result.reliefFundMon || 0);
        if (Number.isFinite(amt) && amt > 0) {
          setSessionReliefTotal((prev) => Number((prev + amt).toFixed(4)));
        }
      }
    }
  }, [result?.finishTxHash, stageData?.roundId]);

  const showToast = useCallback((text, tone = 'info') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  }, []);

  const executeAdminAction = useCallback(
    async (action, secret) => {
      setBusyAction(action);
      try {
        if (action === 'swarm') {
          const res = await adminRunSwarm(secret);
          const count = res?.wallets ?? res?.txCount ?? res?.txHashes?.length ?? 12;
          const blk = res?.blockNumber ? ` · Blok #${res.blockNumber}` : '';
          showToast(`⚡ Swarm tamamlandı: ${count} cüzdan paralel TX attı${blk}`, 'success');
        } else if (action === 'start') {
          const res = await adminStartRound(secret);
          showToast(`Yeni Tur #${res?.roundId ?? ''} başlatıldı!`, 'success');
        } else if (action === 'cancel') {
          await adminCancelRound(secret);
          showToast('Tur iptal edildi, ödül havuzu sonraki tura devredildi.', 'warn');
        }
      } catch (err) {
        if (err?.status === 401 || err?.status === 403) {
          sessionStorage.removeItem(ADMIN_SECRET_KEY);
          showToast('Admin şifresi hatalı — tekrar girin.', 'error');
        } else {
          showToast(err?.message || 'Admin işlemi başarısız.', 'error');
        }
      } finally {
        setBusyAction(null);
      }
    },
    [showToast]
  );

  const requestAdminAction = (action) => {
    const stored = sessionStorage.getItem(ADMIN_SECRET_KEY);
    if (stored) {
      executeAdminAction(action, stored);
      return;
    }
    setPendingAction(action);
    setSecretInput('');
  };

  const handleSecretSubmit = (e) => {
    e.preventDefault();
    const cleaned = secretInput.trim();
    if (!cleaned || !pendingAction) return;
    sessionStorage.setItem(ADMIN_SECRET_KEY, cleaned);
    const action = pendingAction;
    setPendingAction(null);
    setSecretInput('');
    executeAdminAction(action, cleaned);
  };

  const clearStoredSecret = () => {
    sessionStorage.removeItem(ADMIN_SECRET_KEY);
    showToast('Kayıtlı admin şifresi temizlendi.', 'info');
  };

  const handleSponsorFund = useCallback(
    async (amountMon, sponsorLabel) => {
      const res = await fundPrizePoolTx(amountMon, sponsorLabel);
      playSponsorChime();
      showToast(
        `💼 ${sponsorLabel}: +${res.amountMon} MON havuza eklendi (${res.latencyMs}ms)`,
        'success'
      );
      return res;
    },
    [showToast]
  );

  // Subtle demo keyboard shortcuts: S=Swarm, N=Yeni Tur, M=Ses, E=Ekonomi
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'm') {
        setSoundOn((v) => !v);
      } else if (k === 'e') {
        setShowEconomics((v) => !v);
      } else if (k === 's' && stageData?.roundActive && !busyAction) {
        requestAdminAction('swarm');
      } else if (k === 'n' && !busyAction) {
        requestAdminAction('start');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stageData?.roundActive, busyAction]);

  const uncertainty = Number(stageData?.uncertaintyPercent ?? 100);
  const uncertaintyColor =
    uncertainty <= 25
      ? 'bg-[#00ff9d]'
      : uncertainty <= 55
      ? 'bg-amber-400'
      : 'bg-[#ff3b5c]';

  const txFeed = stageData?.txFeed || [];
  const leaderboard = stageData?.leaderboard || [];
  const activeJammersCount = stageData?.jammers?.length || 0;

  // Fetch real on-chain MON wallet balance for every player listed in leaderboard
  const leaderboardAddrsKey = leaderboard
    .map((p) => (p.address || '').toLowerCase())
    .filter(Boolean)
    .join(',');

  useEffect(() => {
    const addrs = leaderboard
      .map((p) => p.address)
      .filter((a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a));
    if (!addrs.length) return;

    let cancelled = false;
    const loadBalances = async () => {
      const entries = await Promise.all(
        addrs.map(async (addr) => {
          try {
            const bal = await fetchMonBalance(addr);
            return [addr.toLowerCase(), bal];
          } catch {
            return [addr.toLowerCase(), null];
          }
        })
      );
      if (cancelled) return;
      setPlayerBalances((prev) => {
        const next = { ...prev };
        for (const [k, v] of entries) {
          if (v != null) next[k] = v;
        }
        return next;
      });
    };

    loadBalances();
    return () => {
      cancelled = true;
    };
  }, [leaderboardAddrsKey, txFeed.length, result?.finishTxHash]);

  // Group txFeed by blockNumber to highlight Monad's same-block parallel execution proof
  const parallelBlockStat = useMemo(() => {
    const counts = new Map();
    for (const tx of txFeed) {
      const blk = Number(tx?.blockNumber || 0);
      if (blk > 0) {
        counts.set(blk, (counts.get(blk) || 0) + 1);
      }
    }
    let bestBlock = null;
    let bestCount = 0;
    for (const [blk, cnt] of counts.entries()) {
      if (cnt > bestCount || (cnt === bestCount && blk > (bestBlock || 0))) {
        bestCount = cnt;
        bestBlock = blk;
      }
    }
    return bestBlock ? { blockNumber: bestBlock, count: bestCount } : null;
  }, [txFeed]);

  const poolNum = Number(stageData?.prizePoolMon || 0);
  const splitWinner = (poolNum * 0.6).toFixed(3);
  const splitMvp = (poolNum * 0.2).toFixed(3);
  const splitRelief = (poolNum * 0.2).toFixed(3);

  return (
    <div className="min-h-screen bg-[#07090d] text-zinc-100 flex flex-col">
      {/* Matte Hairline Command Header (Anduril Lattice / Hyperliquid aesthetic) */}
      <header className="border-b border-zinc-800/90 bg-[#090b0f] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="h-7 w-7 rounded-sm bg-zinc-900 border border-zinc-700/80 flex items-center justify-center text-emerald-400">
            <Radio className="h-3.5 w-3.5" />
          </div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h1 className="text-xs font-mono font-bold tracking-[0.16em] text-zinc-100 uppercase">
              PHANTOM RADAR
            </h1>
            <span className="text-[10px] font-mono text-zinc-500 border-l border-zinc-800 pl-2.5 hidden sm:inline">
              Doğrulanabilir Paralel Sinyal Lokalizasyon Protokolü · 2D Tatbikat
            </span>
            <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 bg-zinc-900 border border-zinc-800 text-zinc-400">
              {CONFIG.MOCK_MODE ? 'SIM' : 'TESTNET'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="hidden xl:inline-block px-2.5 py-1.5 bg-[#0c0f14] border border-zinc-800 text-zinc-300 tabular-nums">
            {clockText} TRT
          </span>
          <span className="px-2.5 py-1.5 bg-[#0c0f14] border border-zinc-800 text-zinc-400 tabular-nums">
            0.3s BLK · 0.6s FIN · ID {CONFIG.CHAIN_ID}
          </span>
          <button
            type="button"
            onClick={() => setShowEconomics(true)}
            title="B2B Ekonomi & Sürdürülebilirlik Modeli (E)"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0c0f14] hover:bg-zinc-900 border border-zinc-600/90 text-zinc-100 font-semibold transition cursor-pointer"
          >
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            B2B Model
          </button>
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            title={soundOn ? 'Sonar Sesini Kapat (M)' : 'Sonar Sesini Aç (M)'}
            className={`inline-flex items-center justify-center px-3 py-1.5 bg-[#0c0f14] border transition cursor-pointer ${
              soundOn
                ? 'border-zinc-600 text-zinc-100 hover:bg-zinc-900'
                : 'border-zinc-800 text-zinc-600 hover:text-zinc-400'
            }`}
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 border bg-[#0c0f14] font-semibold ${
              wsStatus === 'connected'
                ? 'border-emerald-500/40 text-emerald-400'
                : 'border-amber-500/40 text-amber-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                wsStatus === 'connected' ? 'bg-emerald-400' : 'bg-amber-400 animate-ping'
              }`}
            />
            {wsStatus === 'connected' ? 'LIVE' : 'SYNC...'}
          </span>
          <a
            href="/play"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-zinc-100 hover:bg-white text-zinc-950 font-bold tracking-wide transition"
          >
            <Smartphone className="h-4 w-4" />
            /play
          </a>
        </div>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50">
          <div
            className={`rounded-xl border px-4 py-2 text-xs font-mono shadow-2xl backdrop-blur ${
              toast.tone === 'error'
                ? 'border-[#ff3b5c]/60 bg-[#2a0b14]/95 text-rose-200'
                : toast.tone === 'success'
                ? 'border-[#00ff9d]/50 bg-[#07261c]/95 text-emerald-200'
                : toast.tone === 'warn'
                ? 'border-amber-400/50 bg-amber-950/95 text-amber-200'
                : 'border-slate-700 bg-slate-900/95 text-slate-200'
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Main Split Layout: Full Tactical Radar | Unified Docked Console Rail */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_340px] xl:grid-cols-[1fr_360px] w-full">
        {/* LEFT COLUMN: Circular 2D Tactical Radar over Erciyes Dağı */}
        <section className="relative flex flex-col items-center justify-center p-4 lg:p-5">
          <div className="absolute top-3 left-4 z-20 inline-flex items-center bg-[#090b0f] border border-zinc-800 text-[10px] font-mono divide-x divide-zinc-800">
            {[
              { id: 's', label: 'UYDU' },
              { id: 'p', label: 'ARAZİ' },
              { id: 'n', label: 'GECE' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapType(opt.id)}
                className={`px-2.5 py-1 tracking-wider transition cursor-pointer ${
                  mapType === opt.id
                    ? 'bg-zinc-800 text-zinc-100 font-semibold'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <RadarCanvas stageData={stageData} mapType={mapType} />

          {result && hideVictoryCard && (
            <button
              onClick={() => setHideVictoryCard(false)}
              className="mt-2.5 inline-flex items-center gap-1.5 border border-emerald-500/50 bg-[#090b0f] px-3 py-1 text-[11px] font-mono text-emerald-400 hover:bg-zinc-900 transition cursor-pointer"
            >
              <Trophy className="h-3 w-3" />
              TUR SONUCU &amp; ON-CHAIN KANIT
            </button>
          )}
        </section>

        {/* RIGHT COLUMN: Docked Hairline Engineering Console (Zero Neon Card-Soup) */}
        <aside className="bg-[#090b0f] border-t lg:border-t-0 lg:border-l border-zinc-800/90 flex flex-col divide-y divide-zinc-800/80 text-xs">
          {/* SECTION 1: ROUND TELEMETRY & POOL ALLOCATION */}
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-zinc-500">
                  OPERASYON DURUMU
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-base font-mono font-bold text-zinc-100 tabular-nums">
                    TUR #{String(stageData?.roundId ?? 0).padStart(2, '0')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border ${
                      stageData?.roundActive
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/5'
                        : 'border-zinc-700 text-zinc-500 bg-zinc-900'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        stageData?.roundActive ? 'bg-emerald-400' : 'bg-zinc-600'
                      }`}
                    />
                    {stageData?.roundActive ? 'AKTİF' : 'BEKLEME'}
                  </span>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[9px] font-mono uppercase tracking-[0.14em] text-zinc-500">
                  ÖDÜL HAVUZU
                </div>
                <div className="flex items-center justify-end gap-1.5 mt-0.5">
                  <span className="text-sm font-mono font-bold text-zinc-100 tabular-nums">
                    {stageData?.prizePoolMon ?? '0.100'}{' '}
                    <span className="text-zinc-500 text-[10px]">MON</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSponsorModal(true)}
                    title="Kontrattaki fundPrizePool() ile B2B ödül havuzu fonla"
                    className="inline-flex items-center gap-0.5 border border-zinc-700 hover:border-zinc-500 bg-zinc-900 hover:bg-zinc-800 px-1.5 py-0.5 text-[9px] font-mono font-semibold text-zinc-200 transition cursor-pointer"
                  >
                    +FONLA
                  </button>
                </div>
              </div>
            </div>

            {/* Uncertainty Bar (Crisp 2px precision gauge) */}
            <div>
              <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                <span className="text-zinc-500 uppercase tracking-wider">ARAMA BELİRSİZLİĞİ</span>
                <span className="text-zinc-200 font-semibold tabular-nums">
                  {uncertainty.toFixed(1)}%
                </span>
              </div>
              <div className="h-1 w-full bg-zinc-900 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    uncertainty <= 25
                      ? 'bg-emerald-400'
                      : uncertainty <= 55
                      ? 'bg-amber-400'
                      : 'bg-rose-500'
                  }`}
                  style={{ width: `${Math.max(3, Math.min(100, uncertainty))}%` }}
                />
              </div>
            </div>

            {/* Technical Metadata Row */}
            <div className="grid grid-cols-2 gap-2 pt-1 text-[10px] font-mono">
              <div className="bg-[#0d1016] border border-zinc-800/80 px-2 py-1">
                <div className="text-[8px] text-zinc-500 uppercase tracking-wider">COMMIT HASH</div>
                <div className="text-zinc-300 truncate mt-0.5">
                  {shortHex(stageData?.commitHash, 8, 5) || '—'}
                </div>
              </div>
              <div className="bg-[#0d1016] border border-zinc-800/80 px-2 py-1 flex items-center justify-between">
                <div>
                  <div className="text-[8px] text-zinc-500 uppercase tracking-wider">PARAZİT</div>
                  <div
                    className={`font-semibold mt-0.5 tabular-nums ${
                      activeJammersCount > 0 ? 'text-rose-400' : 'text-zinc-300'
                    }`}
                  >
                    {activeJammersCount} JAMMER
                  </div>
                </div>
                {sessionReliefTotal > 0 && (
                  <div className="text-right">
                    <div className="text-[8px] text-zinc-500 uppercase">AFET FONU</div>
                    <div className="text-emerald-400 font-semibold mt-0.5 tabular-nums">
                      {sessionReliefTotal.toFixed(3)}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Proportional 3-Way Payout Split Gauge (Clean Hardware Bar, Zero Rainbow Pills) */}
            <div className="pt-0.5">
              <div className="flex h-1 w-full overflow-hidden bg-zinc-900 mb-1.5">
                <div className="w-[60%] bg-emerald-500/80" />
                <div className="w-[20%] bg-zinc-400" />
                <div className="w-[20%] bg-sky-500/80" />
              </div>
              <div className="grid grid-cols-3 text-[9px] font-mono text-zinc-400 tabular-nums">
                <div>
                  <span className="text-emerald-400">60%</span> BULAN{' '}
                  <span className="text-zinc-200">{splitWinner}</span>
                </div>
                <div className="text-center">
                  <span className="text-zinc-200">20%</span> MVP{' '}
                  <span className="text-zinc-200">{splitMvp}</span>
                </div>
                <div className="text-right">
                  <span className="text-sky-400">20%</span> AFET{' '}
                  <span className="text-zinc-200">{splitRelief}</span>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: COMMAND CONTROLS (Matte Hardware Buttons) */}
          <div className="p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-zinc-500">
                KOMUTA KONTROLÜ
              </span>
              <button
                onClick={clearStoredSecret}
                className="inline-flex items-center gap-1 text-[9px] font-mono text-zinc-500 hover:text-zinc-300 cursor-pointer"
                title="Kayıtlı admin şifresini sıfırla"
              >
                <KeyRound className="h-2.5 w-2.5" />
                AUTH SIFIRLA
              </button>
            </div>

            <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
              <button
                onClick={() => requestAdminAction('swarm')}
                disabled={busyAction !== null || !stageData?.roundActive}
                title="12 ayrı cüzdandan paralel TX başlat (Kısayol: S)"
                className="inline-flex items-center justify-center gap-1.5 bg-zinc-100 hover:bg-white disabled:opacity-35 disabled:cursor-not-allowed px-2.5 py-1.5 text-[10px] font-mono font-bold text-zinc-950 tracking-wide transition cursor-pointer whitespace-nowrap"
              >
                <Zap className="h-3 w-3 shrink-0" />
                {busyAction === 'swarm' ? 'SWARM...' : 'SWARM (12 TX)'}
              </button>

              <button
                onClick={() => requestAdminAction('start')}
                disabled={busyAction !== null}
                title="Yeni tur başlat (Kısayol: N)"
                className="inline-flex items-center justify-center gap-1 border border-zinc-700 hover:border-zinc-500 bg-[#0f131a] hover:bg-zinc-900 disabled:opacity-35 px-2.5 py-1.5 text-[10px] font-mono font-medium text-zinc-200 transition cursor-pointer whitespace-nowrap"
              >
                <Play className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
                {busyAction === 'start' ? '...' : 'YENİ TUR'}
              </button>

              <button
                onClick={() => requestAdminAction('cancel')}
                disabled={busyAction !== null || !stageData?.roundActive}
                title="Aktif turu iptal et"
                className="inline-flex items-center justify-center gap-1 border border-zinc-800 hover:border-rose-500/60 bg-[#0f131a] hover:bg-rose-950/30 disabled:opacity-35 px-2 py-1.5 text-[10px] font-mono font-medium text-zinc-400 hover:text-rose-400 transition cursor-pointer whitespace-nowrap"
              >
                <XCircle className="h-2.5 w-2.5 shrink-0" />
                {busyAction === 'cancel' ? '...' : 'İPTAL'}
              </button>
            </div>
          </div>

          {/* SECTION 3: LIVE TELEMETRY TAPE & SPARKLINE */}
          <div className="p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-zinc-500">
                ON-CHAIN İŞLEM AKIŞI
              </span>
              <span className="text-[9px] font-mono text-zinc-500 tabular-nums">
                {txFeed.length} KAYIT
              </span>
            </div>

            <SignalSparkline pings={stageData?.pings || []} txFeed={txFeed} />

            {parallelBlockStat && parallelBlockStat.count >= 2 && (
              <div className="border-l-2 border-emerald-400 bg-[#0d1218] px-2.5 py-1.5 flex items-center justify-between text-[10px] font-mono">
                <span className="text-zinc-200 font-semibold">
                  PARALEL BLOK: {parallelBlockStat.count} TX / 0.3s
                </span>
                <span className="text-emerald-400 tabular-nums">
                  #{parallelBlockStat.blockNumber}
                </span>
              </div>
            )}

            {/* Terminal-Style 4-Column Tape (Zero Emojis) */}
            <div className="max-h-36 overflow-y-auto border border-zinc-800/80 bg-[#07090d]">
              {txFeed.length === 0 ? (
                <div className="text-zinc-600 py-4 text-center text-[10px] font-mono">
                  İŞLEM BEKLENİYOR — /play VEYA SWARM
                </div>
              ) : (
                <div className="divide-y divide-zinc-900 text-[10px] font-mono tabular-nums">
                  {txFeed.slice(0, 20).map((tx, idx) => {
                    const tag =
                      tx.type === 'JAMMER'
                        ? { code: 'JMR', cls: 'text-rose-400 border-rose-500/30' }
                        : tx.type === 'SWARM'
                        ? { code: 'SWM', cls: 'text-emerald-400 border-emerald-500/30' }
                        : tx.type === 'SPONSOR'
                        ? { code: 'FND', cls: 'text-sky-400 border-sky-500/30' }
                        : { code: 'PNG', cls: 'text-zinc-300 border-zinc-700' };
                    return (
                      <a
                        key={`${tx.txHash}-${idx}`}
                        href={txExplorerUrl(tx.txHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-2 px-2 py-1 hover:bg-zinc-900/90 transition"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`text-[8px] px-1 border leading-tight ${tag.cls}`}
                          >
                            {tag.code}
                          </span>
                          <span className="text-zinc-200 truncate">{tx.nickname}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-emerald-400/90">
                            {tx.latencyMs ?? 300}ms
                          </span>
                          <span className="text-zinc-500">{shortHex(tx.txHash, 5, 3)}</span>
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* SECTION 4: INFORMATION GAIN & LIVE ON-CHAIN WALLET BALANCES */}
          <div className="p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-zinc-500">
                OPERATÖRLER &amp; CÜZDAN BAKİYELERİ (MVP %20)
              </span>
              <span className="text-[9px] font-mono text-zinc-600">MON · GAIN</span>
            </div>

            {leaderboard.length === 0 ? (
              <div className="text-[10px] font-mono text-zinc-600 py-2 text-center border border-zinc-800/70 bg-[#07090d]">
                İLK SENSÖR VERİSİ BEKLENİYOR
              </div>
            ) : (
              <div className="border border-zinc-800/80 bg-[#07090d] divide-y divide-zinc-900 text-[10px] font-mono tabular-nums max-h-40 overflow-y-auto">
                <div className="flex items-center justify-between px-2 py-1 text-[8px] text-zinc-500 uppercase bg-[#0b0e13]">
                  <span>OPERATÖR</span>
                  <div className="flex items-center gap-3">
                    <span>CÜZDAN</span>
                    <span className="w-10 text-right">GAIN</span>
                  </div>
                </div>
                {leaderboard.slice(0, 8).map((p, i) => {
                  const bal = p.address ? playerBalances[p.address.toLowerCase()] : null;
                  return (
                    <div
                      key={`${p.address || p.nickname}-${i}`}
                      className={`flex items-center justify-between px-2 py-1.5 gap-2 ${
                        i === 0 ? 'bg-zinc-900/70' : ''
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-zinc-500 w-4 shrink-0">0{i + 1}</span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="text-zinc-100 truncate">{p.nickname}</span>
                            {i === 0 && (
                              <span className="text-[8px] uppercase tracking-wider px-1 border border-emerald-500/40 text-emerald-400 shrink-0">
                                MVP
                              </span>
                            )}
                          </div>
                          {p.address && (
                            <div className="text-[8px] text-zinc-500">
                              {shortHex(p.address, 6, 4)} · {p.pings} TX
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className="text-sky-300 font-medium"
                          title="Monad Testnet canlı on-chain cüzdan bakiyesi"
                        >
                          {bal != null ? `${bal.toFixed(4)} MON` : '—'}
                        </span>
                        <span className="text-emerald-400 font-semibold w-10 text-right">
                          +{Number(p.infoGain || 0).toFixed(1)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 5: TERMINAL ACCESS (QR FOOTER) */}
          <div className="p-3.5 mt-auto bg-[#07090d] flex items-center gap-3">
            <div className="bg-white p-1 border border-zinc-700 shrink-0">
              <QRCodeSVG value={playUrl} size={50} level="M" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-mono font-semibold uppercase tracking-wider text-zinc-200">
                SAHA TERMİNALİ · /play
              </div>
              <p className="text-[10px] text-zinc-500 mt-0.5 leading-snug">
                Otomatik Burner Wallet · 0.03 MON fonlu
              </p>
              <a
                href={playUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block mt-0.5 text-[9px] font-mono text-zinc-400 hover:text-zinc-200 underline decoration-zinc-700 truncate max-w-full"
              >
                {playUrl}
              </a>
            </div>
          </div>
        </aside>
      </main>

      {/* Full-Focus Aesthetic Victory Modal (z-40 — zero overlap with canvas) */}
      {result && !hideVictoryCard && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#03070b]/82 backdrop-blur-md">
          <div className="relative w-full max-w-xl rounded-3xl p-[1px] bg-gradient-to-br from-[#00ff9d]/70 via-[#836ef9]/60 to-sky-400/50 shadow-[0_0_80px_rgba(0,255,157,0.22)]">
            <div className="relative rounded-[23px] bg-[#071119] p-6 overflow-hidden">
              {/* Subtle top ambient glow */}
              <div
                className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-40 w-80 rounded-full blur-3xl opacity-25"
                style={{ background: 'linear-gradient(90deg, #00ff9d, #836ef9)' }}
              />

              <button
                onClick={() => setHideVictoryCard(true)}
                className="absolute top-4 right-4 rounded-full border border-slate-800 bg-slate-900/80 p-1.5 text-slate-400 hover:text-white hover:border-slate-600 transition cursor-pointer"
                title="Radarı incelemek için kapat"
              >
                <X className="h-4 w-4" />
              </button>

              {/* Header Celebration */}
              <div className="relative flex flex-col items-center text-center mb-5">
                <div className="h-14 w-14 rounded-2xl bg-[#00ff9d]/15 border border-[#00ff9d]/50 flex items-center justify-center text-[#00ff9d] shadow-[0_0_30px_rgba(0,255,157,0.3)] mb-3">
                  <Trophy className="h-7 w-7" />
                </div>
                <span className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#00ff9d]">
                  Tur #{stageData?.roundId} Tamamlandı
                </span>
                <h2 className="text-2xl font-extrabold tracking-tight text-white mt-1">
                  SOS Sinyali Kilitlendi!
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs font-mono text-slate-400">
                  <span>
                    Koordinat:{' '}
                    <strong className="text-slate-200">
                      ({result.targetX}, {result.targetY})
                    </strong>
                  </span>
                  {result.distanceSq != null && (
                    <>
                      <span>·</span>
                      <span>
                        Mesafe karesi:{' '}
                        <strong className="text-[#00ff9d]">d² = {result.distanceSq} ≤ 1600</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* On-Chain Trustless Verification Banner */}
              <div className="rounded-2xl bg-[#00ff9d]/10 border border-[#00ff9d]/35 px-4 py-2.5 mb-5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div className="flex items-center gap-2 text-[#00ff9d] font-semibold">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>On-Chain Verified: Commit-Reveal ✓ | dx²+dy² ≤ 1600 ✓</span>
                </div>
                {result.finishTxHash && (
                  <a
                    href={txExplorerUrl(result.finishTxHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#050a0e]/70 border border-[#00ff9d]/40 px-2.5 py-1 text-[11px] text-[#00ff9d] hover:bg-[#00ff9d]/20 transition"
                  >
                    Explorer: {shortHex(result.finishTxHash, 6, 4)}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {/* 3-Way Automatic Payout Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
                <div className="rounded-2xl border border-[#00ff9d]/35 bg-gradient-to-b from-[#00ff9d]/10 to-[#0a1822] p-3.5 text-center">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300/80">
                    {result.sameWinnerAndMvp ? '%80 Kazanan + MVP' : '%60 Hedefi Bulan'}
                  </div>
                  <div className="text-base font-bold text-white mt-1 truncate">
                    {result.winnerNickname}
                  </div>
                  {result.winnerAddress && (
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                      {shortHex(result.winnerAddress, 6, 4)}
                    </div>
                  )}
                  <div className="mt-2 inline-block rounded-full bg-[#00ff9d]/15 border border-[#00ff9d]/40 px-2.5 py-0.5 text-xs font-mono font-bold text-[#00ff9d]">
                    +{result.winnerPrizeMon} MON
                  </div>
                </div>

                <div className="rounded-2xl border border-[#836ef9]/40 bg-gradient-to-b from-[#836ef9]/15 to-[#0a1822] p-3.5 text-center">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-[#c4b5fd]">
                    %20 Bilgi Kazancı MVP
                  </div>
                  <div className="text-base font-bold text-white mt-1 truncate">
                    {result.mvpNickname}
                  </div>
                  {result.mvpAddress && (
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                      {shortHex(result.mvpAddress, 6, 4)}
                    </div>
                  )}
                  <div className="mt-2 inline-block rounded-full bg-[#836ef9]/20 border border-[#836ef9]/45 px-2.5 py-0.5 text-xs font-mono font-bold text-[#ddd6fe]">
                    {result.sameWinnerAndMvp
                      ? 'Kazananla aynı'
                      : `+${result.mvpPrizeMon} MON`}
                  </div>
                </div>

                <div className="rounded-2xl border border-sky-400/35 bg-gradient-to-b from-sky-400/10 to-[#0a1822] p-3.5 text-center">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-sky-300">
                    %20 Sosyal Etki Fonu
                  </div>
                  <div className="text-base font-bold text-white mt-1">Afet Cüzdanı</div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                    Aracısız Akıllı Kontrat
                  </div>
                  <div className="mt-2 inline-block rounded-full bg-sky-400/15 border border-sky-400/40 px-2.5 py-0.5 text-xs font-mono font-bold text-sky-300">
                    +{result.reliefFundMon} MON
                  </div>
                </div>
              </div>

              {/* Clean Footer Actions */}
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => requestAdminAction('start')}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00ff9d] hover:bg-[#00e68d] disabled:opacity-50 px-5 py-2.5 text-xs font-bold text-[#04120c] shadow-[0_0_24px_rgba(0,255,157,0.3)] transition cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  {busyAction === 'start' ? 'Başlatılıyor...' : 'Yeni Tur Başlat'}
                </button>
                <button
                  type="button"
                  onClick={() => setHideVictoryCard(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/80 hover:bg-slate-800 px-4 py-2.5 text-xs font-mono text-slate-200 transition cursor-pointer"
                >
                  Radarı İncele
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* B2B Economics & Financial Model Modal */}
      {showEconomics && (
        <EconomicsModal
          onClose={() => setShowEconomics(false)}
          onOpenSponsor={() => setShowSponsorModal(true)}
        />
      )}

      {/* Live B2B Sponsor Fund Modal (fundPrizePool) */}
      {showSponsorModal && (
        <SponsorFundModal
          onClose={() => setShowSponsorModal(false)}
          onFund={handleSponsorFund}
        />
      )}

      {/* Admin Secret Modal */}
      {pendingAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSecretSubmit}
            className="w-full max-w-sm rounded-2xl border border-[#836ef9]/50 bg-[#09131c] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <KeyRound className="h-4 w-4 text-[#836ef9]" />
                Admin Şifresi Gerekli
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Şifre koda gömülü değildir; yalnızca bu tarayıcı oturumunda (sessionStorage) saklanır.
            </p>
            <input
              type="password"
              autoFocus
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Backend ADMIN_SECRET girin..."
              className="w-full rounded-xl border border-slate-700 bg-[#050a0e] px-3 py-2.5 text-sm font-mono text-white focus:border-[#836ef9] focus:outline-none mb-3"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#836ef9] hover:bg-[#735bf5] px-4 py-2 text-xs font-bold text-white"
              >
                Onayla &amp; Çalıştır
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
