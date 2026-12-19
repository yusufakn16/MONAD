import React from 'react';

// Flat hairline oscilloscope inspired by Anduril Lattice / Hyperliquid telemetry
export default function SignalSparkline({ pings = [], txFeed = [] }) {
  const recent = pings.slice(-18);
  const values = recent.map((p) => {
    if (p?.rssiDbm != null && Number.isFinite(Number(p.rssiDbm))) {
      return Math.max(0.05, Math.min(1, (Number(p.rssiDbm) + 125) / 60));
    }
    return Math.max(0.05, Math.min(1, Number(p?.rssi ?? 0.3)));
  });

  const avgLatency = (() => {
    const valid = txFeed
      .slice(0, 12)
      .map((t) => Number(t?.latencyMs || 0))
      .filter((v) => v > 0);
    if (!valid.length) return null;
    return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  })();

  const lastDbm = recent.length
    ? recent[recent.length - 1]?.rssiDbm != null
      ? `${Number(recent[recent.length - 1].rssiDbm).toFixed(1)} dBm`
      : `${Math.round(Number(recent[recent.length - 1]?.rssi ?? 0) * 100)}%`
    : '—';

  const width = 280;
  const height = 26;
  const points = values.map((v, i) => {
    const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
    const y = height - v * (height - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const areaPath =
    values.length >= 2
      ? `M 0,${height} L ${points.join(' L ')} L ${width},${height} Z`
      : '';

  return (
    <div className="bg-[#0b0e13] border border-zinc-800/80 px-2.5 py-1.5">
      <div className="flex items-center justify-between text-[10px] font-mono mb-1">
        <span className="text-zinc-500 uppercase tracking-wider">RSSI SPEKTRUM</span>
        <div className="flex items-center gap-2.5 tabular-nums">
          <span className="text-zinc-200">{lastDbm}</span>
          {avgLatency != null && (
            <span className="text-zinc-400">LAT {avgLatency}ms</span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-6 block overflow-visible"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="sparkFillMono" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
          </linearGradient>
        </defs>

        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="#27272a"
          strokeDasharray="2 3"
          strokeWidth="1"
        />

        {values.length >= 2 ? (
          <>
            <path d={areaPath} fill="url(#sparkFillMono)" />
            <polyline
              fill="none"
              stroke="#10b981"
              strokeWidth="1.4"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={points.join(' ')}
            />
          </>
        ) : (
          <line
            x1="0"
            y1={height - 3}
            x2={width}
            y2={height - 3}
            stroke="#27272a"
            strokeWidth="1"
          />
        )}
      </svg>
    </div>
  );
}
