# Phantom Radar — Backend (FastAPI + Calibration-Free RBPF + Monad Swarm)

## Kurulum ve Çalıştırma

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

- **Hızlı RBPF doğrulaması:** `python particle_filter.py`
- **Canlı Monad Testnet:** `.env` içinde `MOCK_MODE=false` yapıp `RPC_URL`, `CONTRACT_ADDRESS` ve `SPONSOR_PRIVATE_KEY` değerlerini girin.
- **Dışarı açma:** Ayrı terminalde `cloudflared tunnel --url http://localhost:8000`

## Akademik / Önceki Çalışma Bildirimi (Disclosure — Monad Blitz Kural 01)

`particle_filter.py` içindeki **Log-Mesafe Yol Kaybı (Log-Distance Path Loss)** ve **Kalibrasyonsuz Rao-Blackwellized Parçacık Filtresi (RBPF + Liu-West büzülme + Joseph formu KF)** matematiksel modeli, ekip üyemizin daha önceki akademik MATLAB/Simulink araştırmasından (TÜBİTAK 1002 RF kaynak lokalizasyonu) esinlenilerek Monad Blitz Kayseri etkinliği süresince Python/NumPy üzerinde sıfırdan yeniden kodlanmış ve on-chain kitle kaynaklı algılama mimarisine uyarlanmıştır.
