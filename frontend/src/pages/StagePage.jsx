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
      <header className="border-b border-slate-800/80 bg-[#070f15]/90 backdrop-blur px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-[#836ef9]/20 border border-[#836ef9]/50 flex items-center justify-center text-[#836ef9]">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base lg:text-lg font-bold tracking-wider text-white">
                PHANTOM RADAR
              </h1>
              <span className="rounded-md bg-[#836ef9]/20 border border-[#836ef9]/40 px-2 py-0.5 text-[10px] font-mono text-[#c4b5fd]">
                {CONFIG.MOCK_MODE ? 'MOCK SİMÜLASYON' : 'MONAD TESTNET'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Monad Üzerinde Doğrulanabilir Paralel Sinyal Lokalizasyon Protokolü (2D Canlı Tatbikat)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="rounded-lg border border-slate-800 bg-[#0b161f] px-2.5 py-1 text-slate-300">
            0.3s Blok · 0.6s Finality · Chain {CONFIG.CHAIN_ID}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
              wsStatus === 'connected'
                ? 'border-[#00ff9d]/35 bg-[#00ff9d]/10 text-[#00ff9d]'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                wsStatus === 'connected' ? 'bg-[#00ff9d]' : 'bg-amber-400 animate-ping'
              }`}
            />
            {wsStatus === 'connected' ? 'WS Canlı' : 'Yeniden bağlanıyor...'}
          </span>
          <a
            href="/play"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#836ef9]/40 bg-[#836ef9]/15 hover:bg-[#836ef9]/25 px-2.5 py-1 text-[#d8ccff] transition"
          >
            <Smartphone className="h-3.5 w-3.5" />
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

      {/* Main Split Grid: Left ~68% Radar | Right ~32% Command Panel */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 lg:p-5 max-w-[1680px] w-full mx-auto">
        {/* LEFT COLUMN: 2D Tactical Radar */}
        <section className="lg:col-span-8 relative flex flex-col items-center justify-center">
          <RadarCanvas stageData={stageData} />

          {/* Round Finished / Victory Verification Overlay */}
          {result && !hideVictoryCard && (
            <div className="absolute inset-0 flex items-center justify-center p-4 bg-[#050a0e]/70 backdrop-blur-sm rounded-2xl">
              <div className="relative w-full max-w-lg rounded-2xl border border-[#00ff9d]/50 bg-[#08131b]/95 p-5 shadow-[0_0_50px_rgba(0,255,157,0.2)]">
                <button
                  onClick={() => setHideVictoryCard(true)}
                  className="absolute top-3 right-3 text-slate-400 hover:text-white p-1"
                  title="Radarı görmek için gizle"
                >
                  <X className="h-4 w-4" />
                </button>

                <div className="flex items-center gap-2.5 text-[#00ff9d] mb-2">
                  <Trophy className="h-6 w-6" />
                  <span className="text-sm font-mono font-bold tracking-wider uppercase">
                    SOS Sinyali Bulundu · Tur #{stageData?.roundId}
                  </span>
                </div>

                <div className="rounded-xl bg-[#00ff9d]/10 border border-[#00ff9d]/35 px-3 py-2 mb-4 flex flex-wrap items-center gap-2 text-xs font-mono text-[#00ff9d]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>
                    On-Chain Verified: Commit-Reveal ✓ | dx²+dy² ≤ 1600 ✓
                  </span>
                  {result.distanceSq != null && (
                    <span className="text-emerald-200/80">(d²={result.distanceSq})</span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-4 text-xs">
                  <div className="rounded-xl border border-[#00ff9d]/30 bg-[#0b1b26] p-3">
                    <div className="text-[10px] font-mono text-slate-400 uppercase">
                      {result.sameWinnerAndMvp ? '%80 Kazanan + MVP' : '%60 Hedefi Bulan'}
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5 truncate">
                      {result.winnerNickname}
                    </div>
                    <div className="text-[11px] font-mono text-[#00ff9d] mt-1">
                      +{result.winnerPrizeMon} MON
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#836ef9]/35 bg-[#0b1b26] p-3">
                    <div className="text-[10px] font-mono text-slate-400 uppercase">
                      %20 Bilgi Kazancı MVP
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5 truncate">
                      {result.mvpNickname}
                    </div>
                    <div className="text-[11px] font-mono text-[#c4b5fd] mt-1">
                      {result.sameWinnerAndMvp
                        ? 'Kazananla aynı (+%20 dahil)'
                        : `+${result.mvpPrizeMon} MON`}
                    </div>
                  </div>

                  <div className="rounded-xl border border-sky-400/30 bg-[#0b1b26] p-3">
                    <div className="text-[10px] font-mono text-slate-400 uppercase">
                      %20 Sosyal Etki Fonu
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">Afet Cüzdanı</div>
                    <div className="text-[11px] font-mono text-sky-300 mt-1">
                      +{result.reliefFundMon} MON
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono border-t border-slate-800 pt-3">
                  <span className="text-slate-400">
                    Hedef: ({result.targetX}, {result.targetY})
                  </span>
                  {result.finishTxHash && (
                    <a
                      href={txExplorerUrl(result.finishTxHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[#00ff9d] hover:underline"
                    >
                      Monad Explorer: {shortHex(result.finishTxHash, 8, 6)}
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {result && hideVictoryCard && (
            <button
              onClick={() => setHideVictoryCard(false)}
              className="mt-2 rounded-lg border border-[#00ff9d]/40 bg-[#00ff9d]/10 px-3 py-1 text-xs font-mono text-[#00ff9d] hover:bg-[#00ff9d]/20"
            >
              Tur Sonucu &amp; On-Chain Doğrulama Kartını Göster
            </button>
          )}
        </section>

        {/* RIGHT COLUMN: Live Command Panel */}
        <aside className="lg:col-span-4 flex flex-col gap-3">
          {/* 1. Round Status & Uncertainty Bar */}
          <div className="rounded-2xl border border-slate-800 bg-[#08121a] p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-slate-400">TUR</span>
                <span className="text-lg font-mono font-bold text-white">
                  #{stageData?.roundId ?? '-'}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold ${
                    stageData?.roundActive
                      ? 'bg-[#00ff9d]/15 text-[#00ff9d] border border-[#00ff9d]/40'
                      : 'bg-slate-800 text-slate-400 border border-slate-700'
                  }`}
                >
                  {stageData?.roundActive ? 'AKTİF' : 'BEKLİYOR'}
                </span>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-mono text-slate-400">ÖDÜL HAVUZU</div>
                <div className="text-base font-mono font-bold text-[#c4b5fd]">
                  {stageData?.prizePoolMon ?? '0.100'} MON
                </div>
              </div>
            </div>

            {/* Uncertainty Progress Bar */}
            <div className="mb-2.5">
              <div className="flex justify-between text-[11px] font-mono mb-1">
                <span className="text-slate-400">Arama Belirsizliği</span>
                <span className="text-slate-200 font-semibold">%{uncertainty.toFixed(1)}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-800">
                <div
                  className={`h-full transition-all duration-300 ${uncertaintyColor}`}
                  style={{ width: `${Math.max(4, Math.min(100, uncertainty))}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 pt-2 border-t border-slate-800/80">
              <span>Commit: {shortHex(stageData?.commitHash, 10, 6) || '—'}</span>
              <span className={activeJammersCount > 0 ? 'text-[#ff3b5c]' : ''}>
                Jammer: {activeJammersCount}
              </span>
            </div>
          </div>

          {/* 2. Admin Controls (12-Wallet Swarm + Start + Cancel) */}
          <div className="rounded-2xl border border-[#836ef9]/35 bg-[#0b1320] p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono font-semibold text-[#c4b5fd] uppercase tracking-wider">
                Tatbikat Kontrolü (Admin)
              </span>
              <button
                onClick={clearStoredSecret}
                className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-400 hover:text-slate-200"
                title="Kayıtlı admin şifresini sıfırla"
              >
                <KeyRound className="h-3 w-3" />
                Şifre Sıfırla
              </button>
            </div>

            <button
              onClick={() => requestAdminAction('swarm')}
              disabled={busyAction !== null || !stageData?.roundActive}
              className="w-full mb-2 inline-flex items-center justify-center gap-2 rounded-xl bg-[#836ef9] hover:bg-[#735bf5] disabled:opacity-45 disabled:cursor-not-allowed px-3 py-2.5 text-xs font-bold text-white shadow-[0_0_24px_rgba(131,110,249,0.35)] transition cursor-pointer"
            >
              <Zap className="h-4 w-4" />
              {busyAction === 'swarm'
                ? '12 Cüzdan Paralel TX Gönderiliyor...'
                : '⚡ Swarm Başlat (12 Cüzdan)'}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => requestAdminAction('start')}
                disabled={busyAction !== null}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#00ff9d]/40 bg-[#00ff9d]/10 hover:bg-[#00ff9d]/20 disabled:opacity-45 px-3 py-2 text-xs font-mono font-semibold text-[#00ff9d] transition cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                {busyAction === 'start' ? 'Başlatılıyor...' : 'Yeni Tur Başlat'}
              </button>
              <button
                onClick={() => requestAdminAction('cancel')}
                disabled={busyAction !== null || !stageData?.roundActive}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#ff3b5c]/40 bg-[#ff3b5c]/10 hover:bg-[#ff3b5c]/20 disabled:opacity-45 px-3 py-2 text-xs font-mono font-semibold text-[#ff8599] transition cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                {busyAction === 'cancel' ? 'İptal...' : 'Turu İptal Et'}
              </button>
            </div>
          </div>

          {/* 3. Live Monad TX Feed */}
          <div className="rounded-2xl border border-slate-800 bg-[#08121a] p-3.5 flex flex-col max-h-56">
            <div className="flex items-center justify-between mb-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-slate-300 uppercase">
                <Activity className="h-3.5 w-3.5 text-[#00ff9d]" />
                Canlı Monad TX Akışı
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                {txFeed.length} kayıt
              </span>
            </div>

            <div className="overflow-y-auto space-y-1.5 pr-1 text-[11px] font-mono">
              {txFeed.length === 0 ? (
                <div className="text-slate-500 py-4 text-center">
                  Henüz işlem yok — /play veya Swarm ile tarama başlat.
                </div>
              ) : (
                txFeed.slice(0, 20).map((tx, idx) => (
                  <a
                    key={`${tx.txHash}-${idx}`}
                    href={txExplorerUrl(tx.txHash)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 rounded-lg bg-[#0d1b26] hover:bg-[#122434] border border-slate-800/80 px-2.5 py-1.5 transition"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span>
                        {tx.type === 'JAMMER' ? '🚨' : tx.type === 'SWARM' ? '⚡' : '📡'}
                      </span>
                      <span className="text-slate-200 truncate">{tx.nickname}</span>
                      {tx.blockNumber && (
                        <span className="text-[10px] text-[#c4b5fd]/80">
                          #{tx.blockNumber}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[#00ff9d]">{tx.latencyMs ?? 300}ms</span>
                      <span className="text-slate-400">{shortHex(tx.txHash, 6, 4)}</span>
                    </div>
                  </a>
                ))
              )}
            </div>
          </div>

          {/* 4. Information Gain Leaderboard */}
          <div className="rounded-2xl border border-slate-800 bg-[#08121a] p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-slate-300 uppercase">
                <Award className="h-3.5 w-3.5 text-[#836ef9]" />
                Bilgi Kazancı Liderlik (MVP %20)
              </span>
              <span className="text-[10px] font-mono text-slate-500">Info Gain</span>
            </div>

            {leaderboard.length === 0 ? (
              <div className="text-[11px] font-mono text-slate-500 py-2 text-center">
                İlk ping sonrası sıralama oluşur.
              </div>
            ) : (
              <div className="space-y-1.5 text-xs font-mono">
                {leaderboard.slice(0, 5).map((p, i) => (
                  <div
                    key={`${p.address || p.nickname}-${i}`}
                    className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 border ${
                      i === 0
                        ? 'border-[#836ef9]/45 bg-[#836ef9]/15'
                        : 'border-slate-800/80 bg-[#0d1b26]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-slate-400">#{i + 1}</span>
                      <span className="text-white truncate">{p.nickname}</span>
                      {i === 0 && (
                        <span className="rounded bg-[#836ef9]/30 px-1.5 py-0.5 text-[9px] text-[#e9d5ff]">
                          MVP
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-slate-400 text-[10px]">{p.pings} ping</span>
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
          <div className="rounded-2xl border border-slate-800 bg-[#08121a] p-3 flex items-center gap-3">
            <div className="rounded-xl bg-white p-1.5 shrink-0">
              <QRCodeSVG value={playUrl} size={74} level="M" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#00ff9d]" />
                Mobil Kumanda (/play)
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                Burner Wallet otomatik açılır · 0.03 MON sponsor fonlu · MetaMask gerekmez.
              </p>
              <a
                href={playUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-block mt-1 text-[10px] font-mono text-[#c4b5fd] hover:underline truncate max-w-full"
              >
                {playUrl}
              </a>
            </div>
          </div>
        </aside>
      </main>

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
