import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  Award,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Play,
  Radio,
  ShieldCheck,
  Smartphone,
  Trophy,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import RadarCanvas from '../components/RadarCanvas.jsx';
import { CONFIG, shortHex, txExplorerUrl } from '../config.js';
import {
  adminCancelRound,
  adminRunSwarm,
  adminStartRound,
  subscribeStageWS,
} from '../lib/api.js';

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
  const [mapType, setMapType] = useState('s'); // 's' = Google Satellite, 'p' = Google Terrain
  const [busyAction, setBusyAction] = useState(null); // 'swarm' | 'start' | 'cancel' | null
  const [toast, setToast] = useState(null);
  const [hideVictoryCard, setHideVictoryCard] = useState(false);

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

  const result = useMemo(() => normalizeResult(stageData), [stageData]);

  // Re-show victory overlay whenever a new round finishes
  useEffect(() => {
    if (result) {
      setHideVictoryCard(false);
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

  return (
    <div className="min-h-screen bg-[#050a0e] text-slate-100 flex flex-col">
      {/* Top Honest-Pitch Header */}
      <header className="border-b border-slate-800/80 bg-[#070f15]/90 backdrop-blur px-4 lg:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-[#836ef9]/20 border border-[#836ef9]/50 flex items-center justify-center text-[#836ef9]">
            <Radio className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm lg:text-base font-bold tracking-wider text-white">
                PHANTOM RADAR
              </h1>
              <span className="rounded bg-[#836ef9]/20 border border-[#836ef9]/40 px-1.5 py-0.5 text-[9px] font-mono text-[#c4b5fd]">
                {CONFIG.MOCK_MODE ? 'MOCK SİMÜLASYON' : 'MONAD TESTNET'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Monad Üzerinde Doğrulanabilir Paralel Sinyal Lokalizasyon Protokolü (2D Canlı Tatbikat)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          <span className="rounded-md border border-slate-800 bg-[#0b161f] px-2 py-0.5 text-slate-300">
            0.3s Blok · 0.6s Finality · Chain {CONFIG.CHAIN_ID}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 ${
              wsStatus === 'connected'
                ? 'border-[#00ff9d]/35 bg-[#00ff9d]/10 text-[#00ff9d]'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                wsStatus === 'connected' ? 'bg-[#00ff9d]' : 'bg-amber-400 animate-ping'
              }`}
            />
            {wsStatus === 'connected' ? 'WS Canlı' : 'Yeniden bağlanıyor...'}
          </span>
          <a
            href="/play"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-[#836ef9]/40 bg-[#836ef9]/15 hover:bg-[#836ef9]/25 px-2 py-0.5 text-[#d8ccff] transition"
          >
            <Smartphone className="h-3 w-3" />
            /play Aç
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

      {/* Main Split Grid: Large Circular Radar | Sleek Compact Sidebar */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_340px] gap-4 px-4 py-3 max-w-[1680px] w-full mx-auto items-center">
        {/* LEFT COLUMN: Circular 2D Tactical Radar over Erciyes Dağı */}
        <section className="relative flex flex-col items-center justify-center">
          <div className="absolute top-1 left-2 z-20 flex items-center gap-1 rounded-full border border-slate-800 bg-[#08121a]/90 p-0.5 text-[10px] font-mono">
            <button
              type="button"
              onClick={() => setMapType('s')}
              className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                mapType === 's'
                  ? 'bg-[#00ff9d]/20 text-[#00ff9d] border border-[#00ff9d]/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Uydu
            </button>
            <button
              type="button"
              onClick={() => setMapType('p')}
              className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                mapType === 'p'
                  ? 'bg-[#00ff9d]/20 text-[#00ff9d] border border-[#00ff9d]/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Arazi
            </button>
          </div>

          <RadarCanvas stageData={stageData} mapType={mapType} />

          {result && hideVictoryCard && (
            <button
              onClick={() => setHideVictoryCard(false)}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[#00ff9d]/50 bg-[#00ff9d]/15 px-3.5 py-1 text-xs font-mono font-semibold text-[#00ff9d] hover:bg-[#00ff9d]/25 shadow-[0_0_20px_rgba(0,255,157,0.18)] transition cursor-pointer"
            >
              <Trophy className="h-3.5 w-3.5" />
              Zafer &amp; On-Chain Doğrulama Ekranını Aç
            </button>
          )}
        </section>

        {/* RIGHT COLUMN: Sleek Compact Command Panel */}
        <aside className="flex flex-col gap-2 self-start w-full">
          {/* 1. Round Status & Uncertainty Bar */}
          <div className="rounded-xl border border-slate-800 bg-[#08121a] p-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-mono text-slate-400">TUR</span>
                <span className="text-sm font-mono font-bold text-white">
                  #{stageData?.roundId ?? '-'}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-mono font-semibold ${
                    stageData?.roundActive
                      ? 'bg-[#00ff9d]/15 text-[#00ff9d] border border-[#00ff9d]/40'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  {stageData?.roundActive ? 'AKTİF' : 'BEKLİYOR'}
                </span>
              </div>
              <div className="text-right">
                <div className="text-[9px] font-mono text-slate-400 leading-none">HAVUZ</div>
                <div className="text-xs font-mono font-bold text-[#c4b5fd] mt-0.5">
                  {stageData?.prizePoolMon ?? '0.100'} MON
                </div>
              </div>
            </div>

            {/* Uncertainty Progress Bar */}
            <div className="mb-1.5">
              <div className="flex justify-between text-[10px] font-mono mb-0.5">
                <span className="text-slate-400">Belirsizlik</span>
                <span className="text-slate-200 font-semibold">%{uncertainty.toFixed(1)}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${uncertaintyColor}`}
                  style={{ width: `${Math.max(4, Math.min(100, uncertainty))}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 pt-1.5 border-t border-slate-800/80">
              <span>Commit: {shortHex(stageData?.commitHash, 8, 4) || '—'}</span>
              <span className={activeJammersCount > 0 ? 'text-[#ff3b5c]' : ''}>
                Jammer: {activeJammersCount}
              </span>
            </div>
          </div>

          {/* 2. Compact Admin Controls (12-Wallet Swarm + Start + Cancel) */}
          <div className="rounded-xl border border-[#836ef9]/35 bg-[#0b1320] px-2.5 py-2">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[9px] font-mono font-semibold text-[#c4b5fd] uppercase tracking-wider">
                Kontrol (Admin)
              </span>
              <button
                onClick={clearStoredSecret}
                className="inline-flex items-center gap-1 text-[9px] font-mono text-slate-400 hover:text-slate-200 cursor-pointer"
                title="Kayıtlı admin şifresini sıfırla"
              >
                <KeyRound className="h-2.5 w-2.5" />
                Şifre Sıfırla
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => requestAdminAction('swarm')}
                disabled={busyAction !== null || !stageData?.roundActive}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#836ef9] hover:bg-[#735bf5] disabled:opacity-45 disabled:cursor-not-allowed px-2 py-1 text-[10px] font-bold text-white shadow-[0_0_12px_rgba(131,110,249,0.25)] transition cursor-pointer whitespace-nowrap"
              >
                <Zap className="h-3 w-3 shrink-0" />
                {busyAction === 'swarm' ? 'Swarm...' : 'Swarm (12)'}
              </button>

              <button
                onClick={() => requestAdminAction('start')}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#00ff9d]/40 bg-[#00ff9d]/10 hover:bg-[#00ff9d]/20 disabled:opacity-45 px-2 py-1 text-[10px] font-mono font-semibold text-[#00ff9d] transition cursor-pointer whitespace-nowrap"
              >
                <Play className="h-2.5 w-2.5 shrink-0" />
                {busyAction === 'start' ? '...' : 'Yeni Tur'}
              </button>

              <button
                onClick={() => requestAdminAction('cancel')}
                disabled={busyAction !== null || !stageData?.roundActive}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#ff3b5c]/40 bg-[#ff3b5c]/10 hover:bg-[#ff3b5c]/20 disabled:opacity-45 px-2 py-1 text-[10px] font-mono font-semibold text-[#ff8599] transition cursor-pointer whitespace-nowrap"
              >
                <XCircle className="h-2.5 w-2.5 shrink-0" />
                {busyAction === 'cancel' ? '...' : 'İptal'}
              </button>
            </div>
          </div>

          {/* 3. Live Monad TX Feed */}
          <div className="rounded-xl border border-slate-800 bg-[#08121a] p-2.5 flex flex-col max-h-44">
            <div className="flex items-center justify-between mb-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-slate-300 uppercase">
                <Activity className="h-3 w-3 text-[#00ff9d]" />
                Canlı TX Akışı
              </span>
              <span className="text-[9px] font-mono text-slate-500">
                {txFeed.length} kayıt
              </span>
            </div>

            <div className="overflow-y-auto space-y-1 pr-0.5 text-[10px] font-mono">
              {txFeed.length === 0 ? (
                <div className="text-slate-500 py-2 text-center text-[10px]">
                  Henüz işlem yok — /play veya Swarm başlat.
                </div>
              ) : (
                txFeed.slice(0, 20).map((tx, idx) => (
                  <a
                    key={`${tx.txHash}-${idx}`}
                    href={txExplorerUrl(tx.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-1.5 rounded-md bg-[#0d1b26] hover:bg-[#122434] border border-slate-800/80 px-2 py-1 transition"
                  >
                    <div className="flex items-center gap-1 min-w-0">
                      <span>
                        {tx.type === 'JAMMER' ? '🚨' : tx.type === 'SWARM' ? '⚡' : '📡'}
                      </span>
                      <span className="text-slate-200 truncate">{tx.nickname}</span>
                      {tx.blockNumber && (
                        <span className="text-[9px] text-[#c4b5fd]/80">
                          #{tx.blockNumber}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[#00ff9d]">{tx.latencyMs ?? 300}ms</span>
                      <span className="text-slate-400">{shortHex(tx.txHash, 5, 3)}</span>
                    </div>
                  </a>
                ))
              )}
            </div>
          </div>

          {/* 4. Information Gain Leaderboard */}
          <div className="rounded-xl border border-slate-800 bg-[#08121a] p-2.5">
            <div className="flex items-center justify-between mb-1.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-slate-300 uppercase">
                <Award className="h-3 w-3 text-[#836ef9]" />
                Liderlik (MVP %20)
              </span>
              <span className="text-[9px] font-mono text-slate-500">Info Gain</span>
            </div>

            {leaderboard.length === 0 ? (
              <div className="text-[10px] font-mono text-slate-500 py-1.5 text-center">
                İlk ping sonrası sıralama oluşur.
              </div>
            ) : (
              <div className="space-y-1 text-[11px] font-mono">
                {leaderboard.slice(0, 5).map((p, i) => (
                  <div
                    key={`${p.address || p.nickname}-${i}`}
                    className={`flex items-center justify-between rounded-md px-2 py-1 border ${
                      i === 0
                        ? 'border-[#836ef9]/45 bg-[#836ef9]/15'
                        : 'border-slate-800/80 bg-[#0d1b26]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-slate-400 text-[10px]">#{i + 1}</span>
                      <span className="text-white truncate">{p.nickname}</span>
                      {i === 0 && (
                        <span className="rounded bg-[#836ef9]/30 px-1 text-[8px] text-[#e9d5ff]">
                          MVP
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-slate-400 text-[9px]">{p.pings}p</span>
                      <span className="text-[#00ff9d] font-bold">
                        +{Number(p.infoGain || 0).toFixed(1)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. Compact QR Card */}
          <div className="rounded-xl border border-slate-800 bg-[#08121a] p-2 flex items-center gap-2.5">
            <div className="rounded-lg bg-white p-1 shrink-0">
              <QRCodeSVG value={playUrl} size={52} level="M" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-white flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 text-[#00ff9d] shrink-0" />
                Mobil Kumanda (/play)
              </div>
              <p className="text-[10px] text-slate-400 leading-tight mt-0.5">
                Otomatik Burner Wallet · 0.03 MON fonlu
              </p>
              <a
                href={playUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block mt-0.5 text-[9px] font-mono text-[#c4b5fd] hover:underline truncate max-w-full"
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
