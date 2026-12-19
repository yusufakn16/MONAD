# Phantom Radar — Frontend (v2.2 Final)

Monad Testnet (`Chain ID: 10143`) üzerinde çalışan **Doğrulanabilir Paralel Sinyal Lokalizasyon Protokolü (2D Canlı Tatbikat)** web arayüzü.

## Ekranlar
- `/stage` (ve `/`): 60 FPS HTML5 Canvas 2D radar, 500 parçacık bulutu, aktif Jammer bölgeleri, canlı Monad TX akışı, Bilgi Kazancı (MVP %20) liderlik tablosu, QR kod, Admin kontrolü (**⚡ Swarm Başlat (12 Cüzdan)**, **Yeni Tur Başlat**, **Turu İptal Et**) ve On-Chain doğrulama zafer kartı.
- `/play`: Mobil kumanda — arka planda otomatik `viem` Burner Wallet, hafif `WS /ws/play` senkronizasyonu, ücretsiz SOS Ping ve `0.005 MON` Jammer (bakiye `< 0.006 MON` korumalı), son 5 ping sıcaklık haritası.

## Kurulum & Lokal Test (Mock Mod)
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Varsayılan olarak `VITE_MOCK_MODE=true` ile backend/kontrat beklemeden iki sekmede (`/stage` ve `/play`) canlı test edilebilir.

## Canlı Ortam & Vercel Deploy
1. Kontrat deploy edildikten sonra gerçek ABI dosyasını `src/abi/PhantomRadar.json` içine yapıştırın.
2. Vercel → Root Directory: `frontend` seçin ve şu 5 Environment Variable'ı ekleyin:
   - `VITE_MOCK_MODE=false`
   - `VITE_API_URL=https://xxxx.trycloudflare.com`
   - `VITE_CONTRACT_ADDRESS=0x...`
   - `VITE_RPC_URL=https://...`
   - `VITE_EXPLORER_URL=https://...`
