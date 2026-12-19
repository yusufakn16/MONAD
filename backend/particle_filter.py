import math
import os
from typing import Dict, List, Optional, Tuple

import numpy as np


class ParticleFilter:
    """
    Phantom Radar — Kalibrasyonsuz Rao-Blackwellized Parcacik Filtresi (RBPF)
    + Log-Mesafe Yol Kaybi (Log-Distance Path Loss) RSSI Modeli.

    Ozellikler:
    - Hedef (target_x, target_y) tur boyunca sabittir (Commit-Reveal + On-Chain dx^2+dy^2 <= 1600 uyumlu).
    - Her turda gercek RF kanal parametreleri (P0_true dBm, n_true) bilinmez; filtre her parcacigin
      icindeki 2-durumlu Kalman Filtresi (KF) ile konumla birlikte (P0, n) parametrelerini de kestirir.
    - Sayisal kararlilik icin log-sum-exp agirlik normalizasyonu, N_eff kosullu sistematik
      yeniden ornekleme ve Liu-West buzulme (shrinkage) + %6 rastgele serpme kullanir.
    """

    MAP_MIN = 0.0
    MAP_MAX = 1000.0
    D0 = 1.0
    NUM_PARTICLES = 500
    WIN_RADIUS = 40.0
    JAMMER_RADIUS = 150.0

    # RSSI dBm -> [0, 1] goruntuleme olcegi (d in [1..1000] m, P0 ~ -40 dBm, n ~ 2.8)
    RSSI_DBM_MIN = -122.0
    RSSI_DBM_MAX = -75.0

    def __init__(self, num_particles: int = NUM_PARTICLES) -> None:
        self.num_particles = num_particles
        self.n_thresh = num_particles * 0.65
        self.delta_lw = 0.96
        self.q1 = 1e-4
        self.q2 = 1e-6

        self.target_x: int = 500
        self.target_y: int = 500
        self.salt: bytes = os.urandom(32)

        # Bilinmeyen gercek RF kanal parametreleri (filtre bunlari bilmez!)
        self.p0_true: float = -40.0
        self.n_true: float = 2.8

        # RBPF durumlari
        self.particles: np.ndarray = np.empty((2, 0), dtype=np.float64)
        self.logw: np.ndarray = np.empty((0,), dtype=np.float64)
        self.w: np.ndarray = np.empty((0,), dtype=np.float64)
        self.mu: np.ndarray = np.empty((2, 0), dtype=np.float64)
        self.s11: np.ndarray = np.empty((0,), dtype=np.float64)
        self.s12: np.ndarray = np.empty((0,), dtype=np.float64)
        self.s22: np.ndarray = np.empty((0,), dtype=np.float64)

        self.mu0 = np.array([-40.0, 2.8], dtype=np.float64)
        self.sigma0_diag = np.array([6.0**2, 0.35**2], dtype=np.float64)

        self.history: List[Tuple[int, int, float, float]] = []
        self.initial_std: float = 288.7
        self.last_neff: float = float(num_particles)
        self.est_p0: float = -40.0
        self.est_n: float = 2.8

        self.reset()

    def _sample_disk_particles(self, count: int, max_radius: float = 475.0) -> np.ndarray:
        """Dairesel Erciyes radar kapsamı icinde (merkez 500,500) homojen dagilim."""
        radii = max_radius * np.sqrt(np.random.uniform(0.0, 1.0, size=count))
        angles = np.random.uniform(0.0, 2.0 * math.pi, size=count)
        xs = 500.0 + radii * np.cos(angles)
        ys = 500.0 + radii * np.sin(angles)
        return np.clip(np.vstack([xs, ys]), self.MAP_MIN, self.MAP_MAX)

    def reset(
        self,
        target_x: Optional[int] = None,
        target_y: Optional[int] = None,
    ) -> Tuple[int, int, bytes]:
        if target_x is not None and target_y is not None:
            self.target_x = int(target_x)
            self.target_y = int(target_y)
        else:
            # Hedef her zaman dairesel Erciyes radarinin icinde kalir (yaricap 80..360)
            r = float(np.random.uniform(80.0, 360.0))
            ang = float(np.random.uniform(0.0, 2.0 * math.pi))
            self.target_x = int(round(500.0 + r * math.cos(ang)))
            self.target_y = int(round(500.0 + r * math.sin(ang)))
        self.salt = os.urandom(32)

        # Her turda hafif farkli verici gucu ve kanal yol kaybi (kalibrasyonsuz RBPF testi)
        self.p0_true = float(np.random.uniform(-43.0, -37.0))
        self.n_true = float(np.random.uniform(2.5, 3.1))

        self.particles = self._sample_disk_particles(self.num_particles)
        self.logw = np.full(self.num_particles, -math.log(self.num_particles), dtype=np.float64)
        self.w = np.full(self.num_particles, 1.0 / self.num_particles, dtype=np.float64)
        self._reset_kf_bank()

        self.history = []
        self.initial_std = max(self._weighted_std(), 1.0)
        self.last_neff = float(self.num_particles)
        self.est_p0 = float(self.mu0[0])
        self.est_n = float(self.mu0[1])
        return self.target_x, self.target_y, self.salt

    def _reset_kf_bank(self) -> None:
        self.mu = np.repeat(self.mu0[:, None], self.num_particles, axis=1)
        self.s11 = np.full(self.num_particles, self.sigma0_diag[0], dtype=np.float64)
        self.s12 = np.zeros(self.num_particles, dtype=np.float64)
        self.s22 = np.full(self.num_particles, self.sigma0_diag[1], dtype=np.float64)

    def _weighted_stats(self) -> Tuple[np.ndarray, np.ndarray]:
        xhat = self.particles @ self.w
        err = self.particles - xhat[:, None]
        pxx = (err * self.w) @ err.T
        return xhat, pxx

    def _weighted_std(self) -> float:
        _, pxx = self._weighted_stats()
        sx = math.sqrt(max(float(pxx[0, 0]), 0.0))
        sy = math.sqrt(max(float(pxx[1, 1]), 0.0))
        return 0.5 * (sx + sy)

    def get_uncertainty_percent(self) -> float:
        cur_std = self._weighted_std()
        pct = (cur_std / self.initial_std) * 100.0
        return round(float(np.clip(pct, 0.0, 100.0)), 1)

    def get_particles_list(self) -> List[List[int]]:
        # (2, Np) -> [[x, y], ...]
        rounded = np.rint(self.particles.T).astype(int)
        return rounded.tolist()

    def get_estimated_center(self) -> Tuple[int, int]:
        xhat, _ = self._weighted_stats()
        ex = int(np.clip(round(float(xhat[0])), 0, 1000))
        ey = int(np.clip(round(float(xhat[1])), 0, 1000))
        return ex, ey

    @staticmethod
    def _kf_step(
        particles: np.ndarray,
        px: float,
        py: float,
        zk_dbm: float,
        mu: np.ndarray,
        s11: np.ndarray,
        s12: np.ndarray,
        s22: np.ndarray,
        d0: float,
        sig2: float,
        q1: float,
        q2: float,
    ) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        p11 = s11 + q1
        p12 = s12
        p22 = s22 + q2

        d = np.maximum(np.hypot(particles[0] - px, particles[1] - py), d0)
        h2 = -10.0 * np.log10(d / d0)
        nu = zk_dbm - (mu[0] + mu[1] * h2)

        a1 = p11 + p12 * h2
        a2 = p12 + p22 * h2
        s_inn = np.maximum(a1 + a2 * h2 + sig2, 1e-12)

        k1 = a1 / s_inn
        k2 = a2 / s_inn

        mu_new = np.empty_like(mu)
        mu_new[0] = mu[0] + k1 * nu
        mu_new[1] = np.clip(mu[1] + k2 * nu, 1.5, 4.5)

        # Joseph formu kovaryans guncellemesi (sayisal pozitif-kesinlik garantisi)
        ap11 = p11 - k1 * a1
        ap12 = p12 - k1 * a2
        ap21 = p12 - k2 * a1
        ap22 = p22 - k2 * a2

        s11_new = np.maximum((1.0 - k1) * ap11 - (k1 * h2) * ap12 + sig2 * (k1**2), 1e-12)
        s12_new = -k2 * ap11 + (1.0 - k2 * h2) * ap12 + sig2 * (k1 * k2)
        s22_new = np.maximum(-k2 * ap21 + (1.0 - k2 * h2) * ap22 + sig2 * (k2**2), 1e-12)

        return mu_new, s11_new, s12_new, s22_new, nu, s_inn

    @staticmethod
    def _systematic_resample(weights: np.ndarray, count: int) -> np.ndarray:
        positions = (np.random.random() + np.arange(count)) / count
        cumulative_sum = np.cumsum(weights)
        cumulative_sum[-1] = 1.0
        return np.searchsorted(cumulative_sum, positions)

    @classmethod
    def _dbm_to_norm_rssi(cls, z_dbm: float) -> float:
        norm = (z_dbm - cls.RSSI_DBM_MIN) / (cls.RSSI_DBM_MAX - cls.RSSI_DBM_MIN)
        return round(float(np.clip(norm, 0.0, 1.0)), 3)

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
        d_true = max(math.hypot(px - self.target_x, py - self.target_y), self.D0)

        in_jammer = any(
            math.hypot(px - j["x"], py - j["y"]) <= j.get("radius", self.JAMMER_RADIUS)
            for j in jammers
        )
        # Normal kanal gurultusu 3.5 dB; Jammer bolgesinde 3x parazit (10.5 dB)
        sigma_true_db = 10.5 if in_jammer else 3.5
        sig2_filter = (8.5**2) if in_jammer else (4.0**2)

        z_dbm = (
            self.p0_true
            - 10.0 * self.n_true * math.log10(d_true / self.D0)
            + float(np.random.normal(0.0, sigma_true_db))
        )
        rssi_norm = self._dbm_to_norm_rssi(z_dbm)

        std_before = self._weighted_std()

        # 1) Parcacik ici KF + marjinal olabilirlik agirlik guncellemesi
        self.mu, self.s11, self.s12, self.s22, nu, s_inn = self._kf_step(
            self.particles,
            float(px),
            float(py),
            z_dbm,
            self.mu,
            self.s11,
            self.s12,
            self.s22,
            self.D0,
            sig2_filter,
            self.q1,
            self.q2,
        )
        self.history.append((int(px), int(py), z_dbm, sig2_filter))

        self.logw = self.logw - 0.5 * np.log(s_inn) - (nu**2) / (2.0 * s_inn)
        m_lw = float(np.max(self.logw))
        self.logw = self.logw - m_lw - math.log(float(np.sum(np.exp(self.logw - m_lw))))
        self.w = np.exp(self.logw)

        # 2) Yeniden orneklemeden ONCE tahmin ve bilgi kazanci (Arulampalam 2002)
        xhat, pxx = self._weighted_stats()
        std_after = self._weighted_std()
        neff = 1.0 / max(float(np.sum(self.w**2)), 1e-12)
        self.last_neff = round(neff, 1)

        th_hat = self.mu @ self.w
        self.est_p0 = round(float(th_hat[0]), 2)
        self.est_n = round(float(th_hat[1]), 2)

        info_gain = round(max(0.0, (std_before - std_after) * 0.5), 2)

        # 3) Kosullu sistematik yeniden ornekleme + Liu-West buzulme + %6 rastgele serpme
        if neff < self.n_thresh:
            n_resamp = int(self.num_particles * 0.94)
            n_inject = self.num_particles - n_resamp

            idx = self._systematic_resample(self.w, n_resamp)
            a_lw = (3.0 * self.delta_lw - 1.0) / (2.0 * self.delta_lw)
            h_lw = math.sqrt(max(1.0 - a_lw**2, 0.0))

            l11 = math.sqrt(max(float(pxx[0, 0]), 4.0))
            l21 = float(pxx[1, 0]) / l11
            l22 = math.sqrt(max(float(pxx[1, 1]) - l21**2, 4.0))
            chol = np.array([[l11, 0.0], [l21, l22]], dtype=np.float64)

            resampled = (
                a_lw * self.particles[:, idx]
                + (1.0 - a_lw) * xhat[:, None]
                + h_lw * (chol @ np.random.normal(0.0, 1.0, size=(2, n_resamp)))
            )
            injected = self._sample_disk_particles(n_inject)
            self.particles = np.clip(
                np.hstack([resampled, injected]),
                self.MAP_MIN,
                self.MAP_MAX,
            )

            self.logw = np.full(
                self.num_particles, -math.log(self.num_particles), dtype=np.float64
            )
            self.w = np.full(self.num_particles, 1.0 / self.num_particles, dtype=np.float64)

            # Yeniden orneklenen konumlar icin KF bankasini gecmisten tazele (RBPF)
            self._reset_kf_bank()
            for hx, hy, hz, hsig2 in self.history[-25:]:
                self.mu, self.s11, self.s12, self.s22, _, _ = self._kf_step(
                    self.particles,
                    float(hx),
                    float(hy),
                    hz,
                    self.mu,
                    self.s11,
                    self.s12,
                    self.s22,
                    self.D0,
                    hsig2,
                    self.q1,
                    self.q2,
                )

        won = d_true <= self.WIN_RADIUS

        return {
            "rssi": rssi_norm,
            "rssiDbm": round(z_dbm, 1),
            "hint": self._rssi_to_hint(rssi_norm),
            "infoGain": info_gain,
            "won": won,
            "inJammer": in_jammer,
            "neff": self.last_neff,
            "estimatedP0": self.est_p0,
            "estimatedN": self.est_n,
            "uncertaintyPercent": self.get_uncertainty_percent(),
        }


if __name__ == "__main__":
    pf = ParticleFilter()
    tx, ty, _ = pf.reset(target_x=640, target_y=380)
    print(
        f"Hedef=({tx},{ty}) | Gercek P0={pf.p0_true:.1f} dBm, n={pf.n_true:.2f} | "
        f"Baslangic belirsizligi=%{pf.get_uncertainty_percent()}"
    )
    test_pings = [
        (200, 200),
        (820, 210),
        (500, 740),
        (720, 460),
        (600, 340),
        (650, 390),
    ]
    for i, (px, py) in enumerate(test_pings, start=1):
        res = pf.update(px, py)
        cx, cy = pf.get_estimated_center()
        err = math.hypot(cx - tx, cy - ty)
        print(
            f"Ping #{i} ({px},{py}) -> {res['rssiDbm']} dBm (norm={res['rssi']}, {res['hint']}) | "
            f"InfoGain={res['infoGain']} | Neff={res['neff']} | "
            f"Est=({cx},{cy}, hata={err:.1f}m) | P0_hat={res['estimatedP0']}, n_hat={res['estimatedN']} | "
            f"Belirsizlik=%{res['uncertaintyPercent']} | Won={res['won']}"
        )
