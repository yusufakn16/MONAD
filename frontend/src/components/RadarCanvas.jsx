import React, { useEffect, useRef } from 'react';
import MountainMapLayer from './MountainMapLayer.jsx';

function rssiToColor(rssi) {
  if (rssi >= 0.75) return '#ff3b5c'; // Çok Sıcak
  if (rssi >= 0.52) return '#f59e0b'; // Sıcak
  if (rssi >= 0.32) return '#38bdf8'; // Ilık
  return '#94a3b8'; // Soğuk
}

function estimateRangeUnits(ping, rfTelemetry) {
  if (ping?.rssiDbm != null) {
    const p0 = Number(rfTelemetry?.estimatedP0 ?? -40.0);
    const n = Math.max(1.5, Number(rfTelemetry?.estimatedN ?? 2.8));
    const d = Math.pow(10, (p0 - Number(ping.rssiDbm)) / (10 * n));
    if (Number.isFinite(d)) {
      return Math.max(24, Math.min(580, d));
    }
  }
  const rssi = Math.max(0.06, Math.min(0.99, Number(ping?.rssi ?? 0.45)));
  return Math.max(24, Math.min(580, -350 * Math.log(rssi)));
}

export default function RadarCanvas({ stageData, mapType = 's' }) {
  const canvasRef = useRef(null);
  const dataRef = useRef(stageData);
  const pingBirthRef = useRef(new Map());

  useEffect(() => {
    dataRef.current = stageData;
    const now = performance.now();
    const pings = stageData?.pings || [];
    for (const p of pings) {
      const key = p.txHash || `${p.x}-${p.y}-${p.nickname}`;
      if (!pingBirthRef.current.has(key)) {
        pingBirthRef.current.set(key, now);
      }
    }
    if (pingBirthRef.current.size > 120) {
      const entries = Array.from(pingBirthRef.current.entries()).slice(-60);
      pingBirthRef.current = new Map(entries);
    }
  }, [stageData]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let rafId = 0;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(260, Math.round(rect.width));
      const h = Math.max(260, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h, size: Math.min(w, h) };
    };

    const draw = (now) => {
      const { w, h, size } = syncSize();
      const cx = w / 2;
      const cy = h / 2;
      const radius = size / 2 - 4;
      const scale = size / 1000;
      const data = dataRef.current;
      const result = data?.result || data?.winner || null;

      ctx.clearRect(0, 0, w, h);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.clip();

      // 1. Subtle tactical grid
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.1)';
      ctx.lineWidth = 1;
      for (let g = 100; g < 1000; g += 100) {
        const pos = g * scale;
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, size);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(size, pos);
        ctx.stroke();
      }

      // 2. Concentric circular radar range rings
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.22)';
      ctx.lineWidth = 1;
      [0.2, 0.4, 0.6, 0.8, 0.98].forEach((r) => {
        ctx.beginPath();
        ctx.arc(cx, cy, radius * r, 0, Math.PI * 2);
        ctx.stroke();
      });

      // Crosshair axes
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.2)';
      ctx.beginPath();
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx, cy + radius);
      ctx.moveTo(cx - radius, cy);
      ctx.lineTo(cx + radius, cy);
      ctx.stroke();

      // Outer degree ticks around circular rim
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.35)';
      for (let deg = 0; deg < 360; deg += 15) {
        const rad = (deg * Math.PI) / 180;
        const inner = deg % 45 === 0 ? radius - 10 : radius - 5;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
        ctx.lineTo(cx + Math.cos(rad) * radius, cy + Math.sin(rad) * radius);
        ctx.stroke();
      }

      // Compass labels
      ctx.fillStyle = 'rgba(0, 255, 157, 0.85)';
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('K · 0°', cx, 18);
      ctx.fillText('G · 180°', cx, size - 18);
      ctx.fillText('D', size - 18, cy);
      ctx.fillText('B', 18, cy);

      // 3. Rotating Neon Green Sweep Cone
      const angle = ((now / 1000) * (Math.PI * 2)) / 3.2;
      const sweepArc = 0.55;
      const sweepSteps = 14;
      for (let s = 0; s < sweepSteps; s++) {
        const a0 = angle - (sweepArc * (s + 1)) / sweepSteps;
        const a1 = angle - (sweepArc * s) / sweepSteps;
        const alpha = ((sweepSteps - s) / sweepSteps) * 0.15;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, a0, a1);
        ctx.closePath();
        ctx.fillStyle = `rgba(0, 255, 157, ${alpha.toFixed(3)})`;
        ctx.fill();
      }

      ctx.strokeStyle = 'rgba(0, 255, 157, 0.82)';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.stroke();

      // 4. Active Jammer Zones (Red Dashed Circles)
      const jammers = data?.jammers || [];
      for (const j of jammers) {
        const jx = j.x * scale;
        const jy = j.y * scale;
        const jr = (j.radius || 150) * scale;
        const pulse = 0.85 + Math.sin(now / 180) * 0.15;

        ctx.save();
        ctx.fillStyle = `rgba(255, 59, 92, ${(0.14 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(jx, jy, jr, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 59, 92, 0.92)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(jx, jy, jr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = '#ff3b5c';
        ctx.beginPath();
        ctx.arc(jx, jy, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fecdd3';
        const secLabel = j.remainingSec != null ? ` ${j.remainingSec}s` : '';
        ctx.fillText(`JAMMER${secLabel}`, jx, jy - 10);
        ctx.restore();
      }

      // 5. Live Trilateration RSSI Distance Arcs (last 3 sensors — zero clutter!)
      const pings = data?.pings || [];
      const triPings = pings.slice(-3);
      if (triPings.length > 0 && !result) {
        ctx.save();
        ctx.setLineDash([4, 6]);
        ctx.lineWidth = 1.25;
        triPings.forEach((p, idx) => {
          const px = p.x * scale;
          const py = p.y * scale;
          const rangeR = estimateRangeUnits(p, data?.rfTelemetry) * scale;
          const col = rssiToColor(p.rssi ?? 0.5);
          ctx.strokeStyle = col;
          ctx.globalAlpha = idx === triPings.length - 1 ? 0.55 : 0.28;
          ctx.beginPath();
          ctx.arc(px, py, rangeR, 0, Math.PI * 2);
          ctx.stroke();
        });
        ctx.restore();
      }

      // 6. 500 Monad Purple Probability Particles + Centroid Estimation Lock
      const particles = data?.particles || [];
      if (particles.length > 0) {
        let sumX = 0;
        let sumY = 0;

        ctx.fillStyle = 'rgba(155, 135, 255, 0.92)';
        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          const px = pt[0] * scale;
          const py = pt[1] * scale;
          sumX += px;
          sumY += py;
          ctx.beginPath();
          ctx.arc(px, py, 2.1, 0, Math.PI * 2);
          ctx.fill();
        }

        // Estimated Target Centroid Reticle (EST: X, Y) once particles start converging
        const unc = Number(data?.uncertaintyPercent ?? 100);
        if (unc < 85 && pings.length > 0 && !result) {
          const mx = sumX / particles.length;
          const my = sumY / particles.length;
          const estX = Math.round(mx / scale);
          const estY = Math.round(my / scale);
          const estR = Math.max(14, (unc / 100) * size * 0.22);

          ctx.save();
          // Confidence ellipse ring
          ctx.strokeStyle = 'rgba(0, 255, 157, 0.55)';
          ctx.lineWidth = 1.3;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(mx, my, estR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Tactical corner lock brackets
          const b = 10;
          const c = 4;
          ctx.strokeStyle = '#00ff9d';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          // Top-left
          ctx.moveTo(mx - b, my - b + c);
          ctx.lineTo(mx - b, my - b);
          ctx.lineTo(mx - b + c, my - b);
          // Top-right
          ctx.moveTo(mx + b - c, my - b);
          ctx.lineTo(mx + b, my - b);
          ctx.lineTo(mx + b, my - b + c);
          // Bottom-left
          ctx.moveTo(mx - b, my + b - c);
          ctx.lineTo(mx - b, my + b);
          ctx.lineTo(mx - b + c, my + b);
          // Bottom-right
          ctx.moveTo(mx + b - c, my + b);
          ctx.lineTo(mx + b, my + b);
          ctx.lineTo(mx + b, my + b - c);
          ctx.stroke();

          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#00ff9d';
          ctx.fillText(`EST (${estX}, ${estY})`, mx, my - b - 7);
          ctx.restore();
        }
      }

      // 7. Recent Pings (Expanding Heat Ripples)
      const recentPings = pings.slice(-18);
      for (let i = 0; i < recentPings.length; i++) {
        const p = recentPings[i];
        const key = p.txHash || `${p.x}-${p.y}-${p.nickname}`;
        const birth = pingBirthRef.current.get(key) || now;
        const ageSec = (now - birth) / 1000;

        const px = p.x * scale;
        const py = p.y * scale;
        const color = rssiToColor(p.rssi ?? 0.5);
        const isLatest = i >= recentPings.length - 5;

        if (ageSec < 2.2) {
          const progress = ageSec / 2.2;
          const rippleR = 6 + progress * 44;
          ctx.save();
          ctx.globalAlpha = (1 - progress) * 0.9;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(px, py, rippleR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.globalAlpha = isLatest ? 0.98 : 0.58;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, isLatest ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();

        if (isLatest && p.nickname) {
          ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = 'left';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(p.nickname.slice(0, 10), px + 8, py + 1);
        }
        ctx.restore();
      }

      // 8. Target Lock Beacon when round is finished
      if (result && result.targetX != null && result.targetY != null) {
        const tx = result.targetX * scale;
        const ty = result.targetY * scale;
        const lockR = 40 * scale;
        const blink = 0.55 + Math.abs(Math.sin(now / 220)) * 0.45;

        ctx.save();
        ctx.fillStyle = `rgba(0, 255, 157, ${(0.22 * blink).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(tx, ty, lockR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(0, 255, 157, ${blink.toFixed(3)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(tx, ty, lockR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(tx - 14, ty);
        ctx.lineTo(tx + 14, ty);
        ctx.moveTo(tx, ty - 14);
        ctx.lineTo(tx, ty + 14);
        ctx.stroke();

        ctx.fillStyle = '#00ff9d';
        ctx.beginPath();
        ctx.arc(tx, ty, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `HEDEF KİLİTLENDİ (${result.targetX}, ${result.targetY})`,
          tx,
          ty - lockR - 10
        );
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const rf = stageData?.rfTelemetry || null;
  const lastPing = stageData?.pings?.length
    ? stageData.pings[stageData.pings.length - 1]
    : null;

  return (
    <div className="relative flex flex-col items-center justify-center w-full">
      {/* Strictly 1:1 Circular Radar Scope over Google Maps Erciyes Dağı */}
      <div className="relative w-[min(78vh,100%)] aspect-square rounded-full border border-zinc-700/80 bg-[#07090d] shadow-[inset_0_0_40px_rgba(0,0,0,0.9)] overflow-hidden ring-1 ring-emerald-500/20">
        <MountainMapLayer mapType={mapType} />
        <canvas ref={canvasRef} className="relative z-10 w-full h-full block" />
      </div>

      {/* Live RBPF Calibration-Free RF Telemetry Strip (Flat Hairline Console Style) */}
      <div className="mt-3 flex flex-wrap items-center justify-center bg-[#090b0f] border border-zinc-800 divide-x divide-zinc-800 text-[10px] font-mono tabular-nums">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-emerald-400">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          RBPF · 500p
        </span>

        <span
          className="px-2.5 py-1 text-zinc-300"
          title="Kalibrasyonsuz RBPF tarafından sahada canlı kestirilen RF kanal parametreleri"
        >
          <span className="text-zinc-500">P0</span>{' '}
          {rf?.estimatedP0 != null ? `${Number(rf.estimatedP0).toFixed(1)}dBm` : '-40.0dBm'}
          {' · '}
          <span className="text-zinc-500">n</span>{' '}
          {rf?.estimatedN != null ? Number(rf.estimatedN).toFixed(2) : '2.80'}
          {' · '}
          <span className="text-zinc-500">Neff</span>{' '}
          {rf?.neff != null ? Math.round(Number(rf.neff)) : 500}
        </span>

        {lastPing?.rssiDbm != null && (
          <span className="px-2.5 py-1 text-zinc-200">
            <span className="text-zinc-500">RSSI</span> {Number(lastPing.rssiDbm).toFixed(1)}dBm
          </span>
        )}

        <span className="px-2.5 py-1 text-zinc-500">
          ERCİYES 38.53°N 35.45°E · FAZ 2: GPS/BLE &amp; RTL-SDR
        </span>
      </div>
    </div>
  );
}
