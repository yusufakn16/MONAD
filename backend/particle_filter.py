import math
import os
from typing import Dict, List, Optional, Tuple

import numpy as np


class ParticleFilter:
    """
    Phantom Radar 2D Parcacik Filtresi (Sequential Monte Carlo).
    - Hedef (target_x, target_y) tur boyunca sabittir (Commit-Reveal + On-Chain dx^2+dy^2 <= 1600 uyumlu).
    - Resampling: %92 sistematik resampling + jitter, %8 rastgele serpme (Jammer kilitlenmesini onler).
    """

    MAP_MIN = 0.0
    MAP_MAX = 1000.0
    NUM_PARTICLES = 500
    WIN_RADIUS = 40.0
    JAMMER_RADIUS = 150.0

    def __init__(self, num_particles: int = NUM_PARTICLES) -> None:
        self.num_particles = num_particles
        self.target_x: int = 500
        self.target_y: int = 500
        self.salt: bytes = os.urandom(32)
        self.particles: np.ndarray = np.empty((0, 2), dtype=np.float64)
        self.initial_std: float = 288.7
        self.reset()

    def reset(
        self,
        target_x: Optional[int] = None,
        target_y: Optional[int] = None,
    ) -> Tuple[int, int, bytes]:
        self.target_x = (
            int(target_x) if target_x is not None else int(np.random.randint(150, 851))
        )
        self.target_y = (
            int(target_y) if target_y is not None else int(np.random.randint(150, 851))
        )
        self.salt = os.urandom(32)
        self.particles = np.random.uniform(
            self.MAP_MIN, self.MAP_MAX, size=(self.num_particles, 2)
        )
        self.initial_std = max(float(np.mean(np.std(self.particles, axis=0))), 1.0)
        return self.target_x, self.target_y, self.salt

    def get_uncertainty_percent(self) -> float:
        cur_std = float(np.mean(np.std(self.particles, axis=0)))
        pct = (cur_std / self.initial_std) * 100.0
        return round(float(np.clip(pct, 0.0, 100.0)), 1)

    def get_particles_list(self) -> List[List[int]]:
        rounded = np.rint(self.particles).astype(int)
        return rounded.tolist()

    def get_estimated_center(self) -> Tuple[int, int]:
        mean_xy = np.mean(self.particles, axis=0)
        ex = int(np.clip(round(float(mean_xy[0])), 0, 1000))
        ey = int(np.clip(round(float(mean_xy[1])), 0, 1000))
        return ex, ey

    @staticmethod
    def _systematic_resample(weights: np.ndarray, count: int) -> np.ndarray:
        positions = (np.random.random() + np.arange(count)) / count
        cumulative_sum = np.cumsum(weights)
        cumulative_sum[-1] = 1.0
        return np.searchsorted(cumulative_sum, positions)

    @staticmethod
    def _rssi_to_hint(rssi: float) -> str:
        if rssi > 0.72:
            return "COK SICAK"
        if rssi > 0.45:
            return "SICAK"
        if rssi > 0.25:
            return "ILIK"
        return "SOGUK"

    def update(
        self,
        px: int,
        py: int,
        active_jammers: Optional[List[Dict]] = None,
    ) -> Dict:
        jammers = active_jammers or []
        d_true = math.hypot(px - self.target_x, py - self.target_y)

        in_jammer = any(
            math.hypot(px - j["x"], py - j["y"]) <= j.get("radius", self.JAMMER_RADIUS)
            for j in jammers
        )
        sigma = 160.0 if in_jammer else 55.0

        d_meas = max(0.0, d_true + float(np.random.normal(0.0, sigma * 0.35)))
        rssi = round(float(math.exp(-d_meas / 350.0)), 3)

        std_before = float(np.mean(np.std(self.particles, axis=0)))

        d_p = np.hypot(self.particles[:, 0] - px, self.particles[:, 1] - py)
        weights = np.exp(-0.5 * ((d_p - d_meas) / sigma) ** 2) + 1e-12
        weights /= np.sum(weights)

        # %92 sistematik resampling + %8 rastgele serpme (degeneracy onleyici)
        n_resamp = int(self.num_particles * 0.92)
        n_inject = self.num_particles - n_resamp

        indices = self._systematic_resample(weights, n_resamp)
        resampled = self.particles[indices] + np.random.normal(0.0, 10.0, size=(n_resamp, 2))
        injected = np.random.uniform(self.MAP_MIN, self.MAP_MAX, size=(n_inject, 2))

        self.particles = np.clip(
            np.vstack([resampled, injected]),
            self.MAP_MIN,
            self.MAP_MAX,
        )

        std_after = float(np.mean(np.std(self.particles, axis=0)))
        info_gain = round(max(0.0, (std_before - std_after) * 0.5), 2)
        won = d_true <= self.WIN_RADIUS

        return {
            "rssi": rssi,
            "hint": self._rssi_to_hint(rssi),
            "infoGain": info_gain,
            "won": won,
            "inJammer": in_jammer,
            "uncertaintyPercent": self.get_uncertainty_percent(),
        }


if __name__ == "__main__":
    # Hizli lokal dogrulama testi: python particle_filter.py
    pf = ParticleFilter()
    tx, ty, _ = pf.reset(target_x=640, target_y=380)
    print(f"Hedef: ({tx}, {ty}) | Baslangic belirsizligi: %{pf.get_uncertainty_percent()}")
    test_pings = [(200, 200), (800, 200), (500, 700), (620, 410), (645, 385)]
    for i, (px, py) in enumerate(test_pings, start=1):
        res = pf.update(px, py)
        cx, cy = pf.get_estimated_center()
        print(
            f"Ping #{i} ({px},{py}) -> RSSI={res['rssi']} ({res['hint']}) | "
            f"InfoGain={res['infoGain']} | Belirsizlik=%{res['uncertaintyPercent']} | "
            f"Tahmin=({cx},{cy}) | Kazandi={res['won']}"
        )
