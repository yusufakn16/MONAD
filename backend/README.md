# Phantom Radar — Backend (FastAPI + Particle Filter + Monad Swarm)

## Kurulum ve Çalıştırma

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

- Canlı Monad Testnet için `.env` içinde `MOCK_MODE=false` yapıp `RPC_URL`, `CONTRACT_ADDRESS` ve `SPONSOR_PRIVATE_KEY` değerlerini girin.
- Dışarı açmak için ayrı terminalde: `cloudflared tunnel --url http://localhost:8000`
