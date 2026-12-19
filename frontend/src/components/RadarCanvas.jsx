import React, { useEffect, useRef } from 'react';

function rssiToColor(rssi) {
  if (rssi >= 0.75) return '#ff3b5c'; // Çok Sıcak
  if (rssi >= 0.52) return '#f59e0b'; // Sıcak
  if (rssi >= 0.32) return '#38bdf8'; // Ilık
  return '#64748b'; // Soğuk
}

export default function RadarCanvas({ stageData }) {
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

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(280, Math.floor(Math.min(rect.width, rect.height)));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return size;
    };

    const draw = (now) => {
      const size = resize();
      const half = size / 2;
      const scale = size / 1000;
      const data = dataRef.current;
      const result = data?.result || data?.winner || null;

      // 1. Tactical Dark Background
      ctx.fillStyle = '#050a0e';
      ctx.fillRect(0, 0, size, size);

      // Subtle radial glow
      const bgGrad = ctx.createRadialGradient(half, half, 10, half, half, half);
      bgGrad.addColorStop(0, 'rgba(0, 255, 157, 0.05)');
      bgGrad.addColorStop(0.65, 'rgba(131, 110, 249, 0.03)');
      bgGrad.addColorStop(1, 'rgba(5, 10, 14, 0.95)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, size, size);

      // 2. Grid lines (10x10 = 100-unit squares)
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.08)';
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

      // Concentric radar rings
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.14)';
      [0.2, 0.4, 0.6, 0.8, 0.96].forEach((r) => {
        ctx.beginPath();
        ctx.arc(half, half, half * r, 0, Math.PI * 2);
        ctx.stroke();
      });

      // Crosshair axes
      ctx.strokeStyle = 'rgba(0, 255, 157, 0.18)';
      ctx.beginPath();
      ctx.moveTo(half, 0);
      ctx.lineTo(half, size);
      ctx.moveTo(0, half);
      ctx.lineTo(size, half);
      ctx.stroke();

      // Axis coordinate labels
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('0,0', 6, 14);
      ctx.fillText('1000,0', size - 44, 14);
      ctx.fillText('0,1000', 6, size - 6);
      ctx.fillText('1000,1000', size - 62, size - 6);

      // 3. Rotating Neon Green Sweep Line (1 rev / 3.2s)
      const angle = ((now / 1000) * (Math.PI * 2)) / 3.2;
      const sweepArc = 0.55;
      const sweepSteps = 14;
      for (let s = 0; s < sweepSteps; s++) {
        const a0 = angle - (sweepArc * (s + 1)) / sweepSteps;
        const a1 = angle - (sweepArc * s) / sweepSteps;
        const alpha = ((sweepSteps - s) / sweepSteps) * 0.13;
        ctx.beginPath();
        ctx.moveTo(half, half);
        ctx.arc(half, half, half * 0.96, a0, a1);
        ctx.closePath();
        ctx.fillStyle = `rgba(0, 255, 157, ${alpha.toFixed(3)})`;
        ctx.fill();
      }

      ctx.strokeStyle = 'rgba(0, 255, 157, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.lineTo(half + Math.cos(angle) * half * 0.96, half + Math.sin(angle) * half * 0.96);
      ctx.stroke();

      // 4. Active Jammer Zones (Red Dashed Circles)
      const jammers = data?.jammers || [];
      for (const j of jammers) {
        const jx = j.x * scale;
        const jy = j.y * scale;
        const jr = (j.radius || 150) * scale;
        const pulse = 0.85 + Math.sin(now / 180) * 0.15;

        ctx.save();
        ctx.fillStyle = `rgba(255, 59, 92, ${(0.08 * pulse).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(jx, jy, jr, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 59, 92, 0.85)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(jx, jy, jr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Center Jammer marker & timer
        ctx.fillStyle = '#ff3b5c';
        ctx.beginPath();
        ctx.arc(jx, jy, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fda4af';
        const secLabel = j.remainingSec != null ? ` ${j.remainingSec}s` : '';
        ctx.fillText(`JAMMER${secLabel}`, jx, jy - 8);
        ctx.restore();
      }

      // 5. 500 Monad Purple Probability Particles
      const particles = data?.particles || [];
      if (particles.length > 0) {
        let sumX = 0;
        let sumY = 0;

        ctx.fillStyle = 'rgba(131, 110, 249, 0.82)';
        for (let i = 0; i < particles.length; i++) {
          const pt = particles[i];
          const px = pt[0] * scale;
          const py = pt[1] * scale;
          sumX += px;
          sumY += py;
          ctx.fillRect(px - 1.5, py - 1.5, 3, 3);
        }

        // Subtle centroid estimate reticle when uncertainty drops below 70%
        const unc = Number(data?.uncertaintyPercent ?? 100);
        if (unc < 70 && !result) {
          const cx = sumX / particles.length;
          const cy = sumY / particles.length;
          const estR = Math.max(12, (unc / 100) * size * 0.24);
          ctx.save();
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.65)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(cx, cy, estR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 6. Recent Pings (Expanding Heat Ripples)
      const pings = data?.pings || [];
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

        // Animated expanding ripple for first 2.2s
        if (ageSec < 2.2) {
          const progress = ageSec / 2.2;
          const rippleR = 6 + progress * 44;
          ctx.save();
          ctx.globalAlpha = (1 - progress) * 0.85;
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, rippleR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Solid ping dot
        ctx.save();
        ctx.globalAlpha = isLatest ? 0.95 : 0.48;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(px, py, isLatest ? 4.2 : 2.8, 0, Math.PI * 2);
        ctx.fill();

        if (isLatest && p.nickname) {
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillStyle = '#e2e8f0';
          ctx.fillText(p.nickname.slice(0, 10), px + 7, py + 3);
        }
        ctx.restore();
      }

      // 7. Target Lock Beacon when round is finished
      if (result && result.targetX != null && result.targetY != null) {
        const tx = result.targetX * scale;
        const ty = result.targetY * scale;
        const lockR = 40 * scale; // exact capture radius (dx^2 + dy^2 <= 1600)
        const blink = 0.55 + Math.abs(Math.sin(now / 220)) * 0.45;

        ctx.save();
        ctx.fillStyle = `rgba(0, 255, 157, ${(0.18 * blink).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(tx, ty, lockR, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(0, 255, 157, ${blink.toFixed(3)})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(tx, ty, lockR, 0, Math.PI * 2);
        ctx.stroke();

        // Crosshair lock on target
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
          ty - lockR - 8
        );
        ctx.restore();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="relative flex items-center justify-center w-full h-full aspect-square max-h-[78vh] mx-auto rounded-2xl border border-[#00ff9d]/25 bg-[#050a0e] shadow-[0_0_40px_rgba(0,255,157,0.08)] overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full block" />
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 rounded-full bg-[#050a0e]/85 border border-[#00ff9d]/30 px-3 py-1 text-[11px] font-mono text-[#00ff9d]">
        <span className="h-2 w-2 rounded-full bg-[#00ff9d] animate-pulse" />
        500 PARÇACIK · TRILATERATION
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-[#050a0e]/80 border border-slate-800 px-2.5 py-1 text-[10px] font-mono text-slate-400">
        Sıradaki Adım: Gerçek Mobil GPS/BLE &amp; RTL-SDR Sensör Entegrasyonu
      </div>
    </div>
  );
}
