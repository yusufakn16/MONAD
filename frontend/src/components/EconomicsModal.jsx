import React, { useState } from 'react';
import {
  Building2,
  Coins,
  ExternalLink,
  HeartHandshake,
  Loader2,
  Plane,
  RadioTower,
  Shield,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { CONFIG, shortHex, txExplorerUrl } from '../config.js';

const B2B_SCENARIOS = [
  {
    id: 'telecom',
    label: 'Telekom 5G Parazit Avı',
    short: 'Telekom 5G',
    defaultMon: '0.10',
    desc: 'Kaçak sinyal yükseltici / baz istasyonu parazit lokalizasyonu',
  },
  {
    id: 'airport',
    label: 'Havalimanı GPS Jammer Taraması',
    short: 'Havalimanı',
    defaultMon: '0.15',
    desc: 'Uçuş koridoru GNSS karıştırma & drone RF tespiti',
  },
  {
    id: 'afad',
    label: 'AFAD / Erciyes SOS Tatbikatı',
    short: 'AFAD / SOS',
    defaultMon: '0.05',
    desc: 'Kitle kaynaklı acil durum vericisi lokalizasyon ödül havuzu',
  },
  {
    id: 'defense',
    label: 'Savunma / Üniversite RF Yarışması',
    short: 'RF Yarışması',
    defaultMon: '0.25',
    desc: 'Hilesiz Commit-Reveal & Bilgi Kazancı hakemli öğrenci arenası',
  },
];

export function EconomicsModal({ onClose, onOpenSponsor }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#03070b]/85 backdrop-blur-md">
      <div className="relative w-full max-w-2xl rounded-3xl p-[1px] bg-gradient-to-br from-[#836ef9]/70 via-[#00ff9d]/45 to-sky-400/50 shadow-[0_0_70px_rgba(131,110,249,0.22)]">
        <div className="relative rounded-[23px] bg-[#071119] p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 rounded-full border border-slate-800 bg-slate-900/80 p-1.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Header */}
          <div className="flex items-center gap-2.5 mb-4">
            <div className="h-10 w-10 rounded-xl bg-[#836ef9]/20 border border-[#836ef9]/50 flex items-center justify-center text-[#c4b5fd]">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-[#00ff9d]">
                B2B Sürdürülebilir Ekonomi &amp; DePIN İş Modeli
              </div>
              <h2 className="text-lg font-extrabold text-white">
                Phantom Radar — Kurumsal RF Lokalizasyon &amp; DePIN Modeli
              </h2>
            </div>
          </div>

          {/* Market Reality Banner */}
          <div className="rounded-2xl border border-slate-800 bg-[#0b1620] p-3.5 mb-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-[10px] font-mono text-slate-400">KÜRESEL PAZAR</div>
              <div className="text-base font-mono font-bold text-white mt-0.5">$1.8B → $3.7B</div>
              <div className="text-[10px] text-slate-400">Spektrum izleme &amp; parazit avı</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-slate-400">GELENEKSEL MALİYET</div>
              <div className="text-base font-mono font-bold text-[#ff8599] mt-0.5">$20K–$150K</div>
              <div className="text-[10px] text-slate-400">Tek sabit RF istasyonu (kör nokta çok)</div>
            </div>
            <div>
              <div className="text-[10px] font-mono text-slate-400">PHANTOM RADAR AVANTAJI</div>
              <div className="text-base font-mono font-bold text-[#00ff9d] mt-0.5">~100x Ucuz</div>
              <div className="text-[10px] text-slate-400">Kitle kaynaklı sensör + Kalibrasyonsuz RBPF</div>
            </div>
          </div>

          {/* 4 B2B Customer Verticals */}
          <div className="mb-5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-2">
              Yarışma Dışı 4 B2B Müşteri Kanalı
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#0b1620] p-2.5">
                <RadioTower className="h-4 w-4 text-[#00ff9d] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-white">Telekom Operatörleri (5G)</div>
                  <div className="text-[11px] text-slate-400">
                    Kaçak repeater &amp; baz istasyonu parazit avı için görev başı ödül havuzu.
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#0b1620] p-2.5">
                <Plane className="h-4 w-4 text-[#c4b5fd] shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-white">Havalimanları &amp; Lojistik</div>
                  <div className="text-[11px] text-slate-400">
                    Canlı GPS jamming/spoofing &amp; drone RF ısı haritası için B2B API aboneliği.
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#0b1620] p-2.5">
                <Shield className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-white">Savunma &amp; Öğrenci Yarışmaları</div>
                  <div className="text-[11px] text-slate-400">
                    ASELSAN / TEKNOFEST tarzı RF tatbikatlarında Commit-Reveal hilesiz hakemlik.
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-[#0b1620] p-2.5">
                <HeartHandshake className="h-4 w-4 text-sky-300 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-white">AFAD, Belediyeler &amp; ESG</div>
                  <div className="text-[11px] text-slate-400">
                    Dağ/afet SOS tatbikatları + her görevde aracısız %20 şeffaf Afet Fonu.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* CTA Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
            <span className="text-[10px] font-mono text-slate-400">
              Honest Pitch: Bugün 2D tatbikat + gerçek <code className="text-slate-200">fundPrizePool()</code> kontratı çalışıyor.
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSponsor();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00ff9d] hover:bg-[#00e68d] px-4 py-2 text-xs font-bold text-[#04120c] transition cursor-pointer"
            >
              <Coins className="h-3.5 w-3.5" />
              Canlı B2B Havuz Fonla (fundPrizePool)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SponsorFundModal({ onClose, onFund }) {
  const [selectedId, setSelectedId] = useState(B2B_SCENARIOS[0].id);
  const [amountMon, setAmountMon] = useState(B2B_SCENARIOS[0].defaultMon);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [receipt, setReceipt] = useState(null);

  const selectedScenario =
    B2B_SCENARIOS.find((s) => s.id === selectedId) || B2B_SCENARIOS[0];

  const handleSelectScenario = (sc) => {
    setSelectedId(sc.id);
    setAmountMon(sc.defaultMon);
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await onFund(amountMon, selectedScenario.short);
      setReceipt(res);
    } catch (err) {
      setError(err?.shortMessage || err?.message || 'Havuz fonlama başarısız oldu.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#03070b]/85 backdrop-blur-md">
      <div className="relative w-full max-w-md rounded-2xl border border-[#00ff9d]/45 bg-[#08131c] p-5 shadow-[0_0_55px_rgba(0,255,157,0.18)]">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2 mb-3">
          <div className="h-8 w-8 rounded-lg bg-[#00ff9d]/15 border border-[#00ff9d]/40 flex items-center justify-center text-[#00ff9d]">
            <Building2 className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">B2B Sponsor Havuzu Fonla</h3>
            <p className="text-[10px] font-mono text-slate-400">
              PhantomRadar.sol → fundPrizePool() payable
            </p>
          </div>
        </div>

        {receipt ? (
          <div className="space-y-3 py-2">
            <div className="rounded-xl border border-[#00ff9d]/45 bg-[#00ff9d]/10 p-3.5 text-center">
              <Sparkles className="h-6 w-6 text-[#00ff9d] mx-auto mb-1.5" />
              <div className="text-sm font-bold text-white">
                +{receipt.amountMon} MON Ödül Havuzuna Eklendi!
              </div>
              <div className="text-[11px] font-mono text-slate-300 mt-1">
                Görev: {selectedScenario.label} · {receipt.latencyMs}ms
              </div>
              {receipt.txHash && (
                <a
                  href={txExplorerUrl(receipt.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 mt-2 text-[11px] font-mono text-[#00ff9d] hover:underline"
                >
                  Monad Explorer: {shortHex(receipt.txHash, 8, 6)}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl bg-[#00ff9d] hover:bg-[#00e68d] py-2 text-xs font-bold text-[#04120c] cursor-pointer"
            >
              Radara Dön
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <div className="text-[10px] font-mono text-slate-400 mb-1.5">
                KURUMSAL GÖREV SENARYOSU
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {B2B_SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleSelectScenario(sc)}
                    className={`rounded-xl border p-2 text-left transition cursor-pointer ${
                      selectedId === sc.id
                        ? 'border-[#00ff9d]/60 bg-[#00ff9d]/12 text-white'
                        : 'border-slate-800 bg-[#050a0e] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-[11px] font-bold truncate">{sc.short}</div>
                    <div className="text-[9px] font-mono text-[#00ff9d] mt-0.5">
                      Önerilen: {sc.defaultMon} MON
                    </div>
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-400 mt-1.5">{selectedScenario.desc}</p>
            </div>

            <div>
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-1">
                <span>FON TUTARI (MON)</span>
                <div className="flex gap-1">
                  {['0.01', '0.05', '0.10', '0.25'].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setAmountMon(v)}
                      className={`rounded px-1.5 py-0.5 border cursor-pointer ${
                        amountMon === v
                          ? 'border-[#836ef9] bg-[#836ef9]/25 text-white'
                          : 'border-slate-800 text-slate-400'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                step="0.01"
                min="0.005"
                value={amountMon}
                onChange={(e) => setAmountMon(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-[#050a0e] px-3 py-2 text-sm font-mono text-white focus:border-[#00ff9d] focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-[#ff3b5c]/50 bg-[#ff3b5c]/10 px-3 py-2 text-[11px] text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 pt-1">
              <span>
                {CONFIG.MOCK_MODE ? 'Mock Simülasyon TX' : 'Gerçek Monad Testnet TX'}
              </span>
              <span>%60 Bulan · %20 MVP · %20 Afet</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#00ff9d] hover:bg-[#00e68d] disabled:opacity-50 py-2.5 text-xs font-bold text-[#04120c] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  fundPrizePool() Gönderiliyor...
                </>
              ) : (
                <>
                  <Coins className="h-3.5 w-3.5" />
                  +{amountMon} MON Havuzu Fonla
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
