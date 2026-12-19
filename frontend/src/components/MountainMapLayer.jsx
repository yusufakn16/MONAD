import React from 'react';

// Erciyes Dağı, Kayseri (38.5312°N, 35.4486°E) — Zoom 12 Slippy Tile Grid (3x3)
// Exact tile center: x=2451, y=1572
const TILES_X = [2450, 2451, 2452];
const TILES_Y = [1571, 1572, 1573];
const ZOOM = 12;

export default function MountainMapLayer({ mapType = 's' }) {
  // mapType: 's' = Google Satellite, 'p' = Google Terrain, 'n' = Night-Ops (NVD monochrome green)
  const lyrs = mapType === 'p' ? 'p' : 's';
  const mapFilter =
    mapType === 'n'
      ? 'grayscale(1) brightness(0.46) contrast(1.45) sepia(1) hue-rotate(95deg) saturate(2.1)'
      : mapType === 'p'
      ? 'invert(0.88) hue-rotate(175deg) brightness(0.68) contrast(1.25) saturate(0.85)'
      : 'brightness(0.56) contrast(1.22) saturate(0.82)';

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#061015]">
      {/* Offline/Fallback Topographic Mountain Contour SVG */}
      <svg
        viewBox="0 0 1000 1000"
        className="absolute inset-0 w-full h-full opacity-35"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <radialGradient id="peakGrad" cx="52%" cy="48%" r="55%">
            <stop offset="0%" stopColor="#1e3a3a" />
            <stop offset="55%" stopColor="#0d1f26" />
            <stop offset="100%" stopColor="#050a0e" />
          </radialGradient>
        </defs>
        <rect width="1000" height="1000" fill="url(#peakGrad)" />
        {[90, 160, 230, 310, 390, 470].map((r, i) => (
          <ellipse
            key={r}
            cx={510 + (i % 2 === 0 ? -15 : 20)}
            cy={490 + (i % 3 === 0 ? 12 : -14)}
            rx={r * 1.12}
            ry={r * 0.86}
            fill="none"
            stroke="rgba(0,255,157,0.16)"
            strokeWidth="1.5"
          />
        ))}
      </svg>

      {/* Real Google Maps 3x3 Mountain Tile Grid (Erciyes Dağı, Kayseri) */}
      <div
        className="absolute inset-0 grid grid-cols-3 grid-rows-3 w-full h-full scale-[1.04]"
        style={{ filter: mapFilter }}
      >
        {TILES_Y.map((ty) =>
          TILES_X.map((tx, idx) => (
            <img
              key={`${lyrs}-${tx}-${ty}`}
              src={`https://mt${idx % 4}.google.com/vt/lyrs=${lyrs}&x=${tx}&y=${ty}&z=${ZOOM}`}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover select-none block"
            />
          ))
        )}
      </div>

      {/* Subtle tactical radar night-vision vignette */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at center, rgba(5,10,14,0.12) 0%, rgba(5,10,14,0.34) 68%, rgba(5,10,14,0.78) 100%)',
        }}
      />
    </div>
  );
}
