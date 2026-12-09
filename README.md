# Piksel Senfoni

Bir resimdeki renkleri müziğe, müziği de piksel resme dönüştüren görüntü işleme projesi. Her şey tarayıcıda çalışır; kurulum gerekmez.

## Çalıştırma

- **En kolay yol:** `index.html` dosyasına çift tıkla (Chrome ya da Edge önerilir).
- **Mikrofon için:** `baslat.bat` dosyasına çift tıkla. Node.js kuruluysa `http://localhost:5173` adresinde açılır (bazı tarayıcılar mikrofonu yalnızca localhost'ta açar).

## Kullanılan görüntü işleme teknikleri

| Adım | Teknik |
| --- | --- |
| Yeniden örnekleme | Resim en fazla 480 piksele küçültülür |
| Pikselleştirme | Alan ortalaması (box filter): her hücre, kapsadığı piksellerin ortalaması |
| Renk uzayı dönüşümü | RGB → HSV (ton, doygunluk, parlaklık) |
| Kanal ayrıştırma | H, S, V kanalları ayrı görüntüler olarak gösterilir |
| Spektrogram | Hann pencereli FFT (STFT), logaritmik frekans ekseni, dB normalizasyonu |
| Renk eşleme | Frekans → ton (sahte renklendirme / pseudo-color) |
| Dithering | Piksel manzarada dama tahtası titreşim deseni |
| Geri kurma | Goertzel algoritması ile nota frekanslarında güç ölçümü, Pearson korelasyonu ile benzerlik |

## Dosyalar

- `index.html`: arayüz
- `styles.css`, `tokens.css`, `base.css`: tasarım
- `app.js`: tüm görüntü ve ses işleme kodu (Türkçe yorumlu)
- `sunucu.js`, `baslat.bat`: isteğe bağlı yerel sunucu
