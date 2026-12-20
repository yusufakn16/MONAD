# Phantom Radar

Phantom Radar, Monad Blitz Kayseri v2 için geliştirdiğimiz çok oyunculu bir sinyal bulma tatbikatıdır. Oyuncular telefonlarından haritaya ping gönderir. Sahne ekranındaki radar, gelen ölçümlerle gizli sinyal kaynağının tahmini konumunu günceller.

[Canlı demo — Sahne](https://phantom-radar-navy.vercel.app/stage) · [Oyuncu ekranı](https://phantom-radar-navy.vercel.app/play)

## Nasıl çalışır?

1. **Tur başlar.** Backend gizli hedefi seçer ve hedefin kriptografik taahhüdünü Monad Testnet’teki akıllı kontrata kaydeder.
2. **Oyuncular ping atar.** Monad zinciri oyuncu adresini, tur numarasını ve ping koordinatlarını kaydeder. Backend, simüle edilen sinyal ölçümlerini Rao–Blackwellized parçacık filtresi (RBPF) ile işler. Radar ekranındaki parçacıklar hedefin olası konumlarını gösterir.
3. **Tur sonuçlanır.** Kontrat, açıklanan hedefin başlangıçtaki taahhütle eşleştiğini ve kazananın son pinginin hedefe en fazla 40 harita birimi uzaklıkta olduğunu doğrular. Ardından ödülü dağıtır ve sonucu zincire kaydeder. Bilgi kazancına dayalı MVP puanını backend hesaplar.

Backend ayrıca 12 ayrı test cüzdanıyla ping göndermeyi denemek için bir Swarm akışı sunar. Prototipte sinyal ölçümleri simüle edilir. Bu çalışma, gerçek RF/BLE ve SDR ölçümlerini arama kurtarma tatbikatlarına ve saha sensör ağlarına bağlamak için altyapı sağlar.

## Monad Testnet

- Ağ kimliği `10143`
- Kontrat adresi `0x5F4c37C2936019A74186bcc699Be3642AeFBc210`
- [Doğrulanmış kaynak kodu — MonadVision](https://testnet.monadvision.com/address/0x5F4c37C2936019A74186bcc699Be3642AeFBc210?tab=Contract) · [Monadscan](https://testnet.monadscan.com/address/0x5F4c37C2936019A74186bcc699Be3642AeFBc210#code)
- [Başarılı tur kapanışı ve ödül işlemi](https://testnet.monadvision.com/tx/0xd94008c4880a9b3cbd65fb02008b11feb7573f48f983c245df758d3ec10b3740)

## Depo yapısı

| Klasör | İçerik |
| --- | --- |
| [`frontend/`](frontend/README.md) | React/Vite sahne ve oyuncu ekranları, viem ile cüzdan ve zincir işlemleri |
| [`backend/`](backend/README.md) | FastAPI, Python/NumPy parçacık filtresi, Swarm ve WebSocket kanalları |
| [`contracts/`](contracts/README.md) | Solidity kontratı, testnet bilgileri ve [ABI](contracts/abi.json) |

Arayüzü yerelde denemek için `frontend/` klasöründe `npm ci` çalıştır, `.env.example` dosyasını `.env` olarak kopyala ve `VITE_MOCK_MODE=true` ayarla. Ardından `npm run dev` ile uygulamayı başlat. Canlı testnet ayarları ve backend kurulumu ilgili klasörlerin README dosyalarında yer alıyor.

Parçacık filtresinin akademik esin kaynağı ve etkinlikte yapılan uygulama çalışması [backend açıklamasında](backend/README.md) belgelenmiştir.

## Ekip

| İsim | Sorumluluk | GitHub |
| --- | --- | --- |
| Yusuf Akın | Akıllı kontrat, testnet dağıtımı ve doğrulama | [@yusufakn16](https://github.com/yusufakn16) |
| Burak Erol | Frontend, sahne ve oyuncu arayüzleri | [@burakerol52](https://github.com/burakerol52) |
| Muhammed Enes Erkoç | Backend, parçacık filtresi ve Swarm | [@Meneser66](https://github.com/Meneser66) |
