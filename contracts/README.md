
# Phantom Radar kontratı

`PhantomRadar.sol` Monad Testnet için yazılmıştır. Ekipteki backend ve frontend ABI dosyaları bu kaynaktan üretilir. Kontratın önceki hazırlığı etkinlik öncesinde başladı. Teslimde bu geçmişi açıklayın.

## Kurulum

Remix'te Solidity **0.8.28**, EVM **Shanghai**, optimizer **kapalı** ayarlarıyla derleyin. MetaMask'ta Monad Testnet ağ kimliği **10143** olmalı. Kurucu yalnızca destek fonunun açık adresini alır. **Deploy eden cüzdan admin olur.** Backend'in kullandığı `SPONSOR_PRIVATE_KEY` bu admin cüzdanına ait olmalıdır. Gerekirse admin yetkisini `transferAdmin(newAdmin)` ile devredin.

Deploy sonrası kontrat adresini backend ve frontend ortam ayarlarına girin. Explorer'da kaynak doğrulamasında aynı derleyici ve ayarları kullanın. Test turunda `startRound`, `sendPing`, `deployJammer`, `finishRound` ve `cancelRound` işlemlerini deneyin.

## İşleyiş

Koordinatlar 0–1000 aralığındadır. `startRound(commitHash)` işleminin commit değeri `keccak256(abi.encodePacked(uint16 targetX, uint16 targetY, bytes32 salt))` olmalıdır. `finishRound`, açıklanan hedefin commit'e uyduğunu ve kazananın bu turdaki son ping'inin hedefe en fazla 40 birim uzakta olduğunu doğrular. Geçerli ayrı bir MVP varsa havuz %60 kazanan, %20 MVP ve %20 destek adresi arasında dağılır. MVP kazananla aynıysa kazanan %80 alır. `cancelRound` havuzu sonraki tura taşır. `fundPrizePool` sponsorlardan fon kabul eder.

Kazananın ilk başarılı ping'i, MVP bilgi kazancı ve gerçek RF ölçümü zincir üzerinde doğrulanmaz. Backend bu kararları verir. Mainnet için önerilen %5 protokol payı bu kontratta uygulanmamıştır.
