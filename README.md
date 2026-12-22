# Pixel Symphony: Image ⇄ Music Converter

A browser-based image processing project that turns the colours of an image into music, and turns music back into a pixel-art image. Everything runs in the browser with plain HTML, CSS and JavaScript: no build step, no server, no libraries.

**Live demo:** https://serkngdk06.github.io/pixel-symphony/

![Image to music: the pixel grid with the playhead column](docs/screenshots/1-image-to-music.png)

> Developed as an image processing course assignment: *"Convert the colours in an image into music and, conversely, convert music into an image."*

## Features

- **Image → Music**, two methods
  - **Scan (spectral synthesis):** the image is read left to right; each column is a beat, each row a note, brightness is loudness.
  - **Colour melody (HSV):** each column's average hue picks the note name, brightness picks the octave, saturation sets the velocity, plus a bass line from the dominant hue of every 8 columns.
  - Scales: major pentatonic, major, natural minor, Hicaz makam, chromatic. Adjustable tempo, pixel resolution, polyphony and waveform.
  - Click any column to play from there; export the result as **WAV**.
- **Music → Image**, from an audio file or a live **microphone**
  - **Spectrogram:** time on the x axis, log frequency on the y axis, pitch shown as hue and level as brightness.
  - **Pixel landscape:** each column is a tower whose height is the energy and whose colour is the dominant pitch class, with stars from high-frequency energy and a dithered sky.
  - Export the image as **PNG**.
- **Genre match and song recommendations**, for both directions
  - The sound made from an image, an audio file or a microphone recording is reduced to a 53-number fingerprint (MFCC, spectral shape, rhythm, chroma).
  - The app shows the closest genre and the most similar real songs from a catalogue of 566 songs in 24 genres, 12 of them from Turkey (pop, Anatolian rock, folk, arabesque, classical Turkish music, rap, rock, alternative, protest, Black Sea, Roman dance music, Sufi/ney), with 30-second iTunes previews, and explains *why* each song is similar.
  - A clickable **sound map** (PCA) places your sound among all the songs. With the microphone on, the guess refreshes every 4 seconds.
  - Scale, tempo and waveform are picked from the image itself (brightness, colour warmth, edge density), so different images lead to different music. Untick "Ayarları resimden seç" to set them by hand.
- **Ready-made samples:** six images and six sounds in the app, also as files in `ornekler/`. Your own files work as before.
- **Round trip:** image → music → image, with a measured similarity score that shows how much information the conversion keeps.
- An **image processing steps** strip showing the original image and its separate H, S and V channels.

## Screenshots

### Image → Music
The image is pixelated by area averaging; the orange playhead column shows which pixels are sounding, with the live note, frequency and column colour below.

![Image to music](docs/screenshots/1-image-to-music.png)

### Image processing steps
The original image and its hue, saturation and value channels, each shown as a separate image.

![Original image and its H, S, V channels](docs/screenshots/2-processing-steps.png)

### Music → Image: spectrogram
Time runs left to right, frequency bottom (red, low) to top (violet, high), brightness is the level in dB.

![Spectrogram view](docs/screenshots/3-spectrogram.png)

### Music → Image: pixel landscape
Tower height is the energy, colour is the dominant pitch class, stars come from high-frequency energy.

![Pixel landscape view](docs/screenshots/4-pixel-landscape.png)

### Round trip: image → music → image
The sound made from the image is measured again with the Goertzel algorithm and compared with the original.

![Round trip with similarity score](docs/screenshots/5-round-trip.png)

### How it works
The in-app mapping table between image features and sound features.

![Mapping table](docs/screenshots/6-how-it-works.png)

## Image processing techniques used

| Step | Technique |
| --- | --- |
| Resampling | The image is downscaled to at most 480 px |
| Pixelation | Area averaging (box filter): each cell is the mean of the pixels it covers |
| Colour space conversion | RGB → HSV (hue, saturation, value) |
| Channel separation | H, S and V channels rendered as separate images |
| Spectrogram | Short-time Fourier transform with a Hann window (own radix-2 FFT), log-frequency axis, dB normalisation |
| Colour mapping | Frequency → hue (pseudo-colouring) |
| Dithering | Checkerboard dither in the pixel landscape |
| Reconstruction | Goertzel algorithm at the note frequencies; Pearson correlation for similarity |

## Mapping

| Image feature | Scan | Colour melody |
| --- | --- | --- |
| Column (x) | Time: one eighth note, 30 / BPM seconds | Time |
| Row (y) | Pitch: top = high, bottom = low, snapped to the scale | Not used (column average) |
| Hue (H) | Stereo position | Note name: H / 30° → 12 semitones (red = C) |
| Saturation (S) | Low-pass cutoff: 300 + S × 5000 Hz | Velocity; grey columns take their pitch from brightness |
| Value (V) | Loudness: V^1.6, silent below 0.15 | Octave: 3 + ⌊V × 3⌋ |

## Genre match: how it works and how well

1. The sound is resampled to 22,050 Hz mono (30 seconds at most) and measured by `analiz.js`: 13 MFCC means and deviations, 6 spectral-shape values, 6 rhythm values (tempo from the autocorrelation of spectral flux) and 15 harmony values (chroma rotated to the detected key).
2. The catalogue songs were measured from their iTunes previews with the same code. Only the numbers are stored in `katalog.js`, no audio.
3. **Genre:** linear discriminant analysis with a shrunk covariance. **Songs:** cosine similarity of the weighted fingerprints.
4. Image sounds come from this app's synthesizer, so they are scaled with the mean and deviation of 96 image sounds instead of those of real recordings. Microphone recordings have their own scale as well.

| Check (8-fold, artists never seen in training) | Top 1 | Top 3 |
| --- | --- | --- |
| Genre, clean previews (566 songs, 24 genres) | 32% | 60% |
| Genre, simulated microphone (46 songs) | 26% | 33% |
| Random guess | 4% | 13% |

In the same microphone simulation (12 s, 250-7000 Hz, echo, noise), the song itself came first for 27 of 46 recordings. The built-in sample sounds are synthetic too, so their genre may differ from the style their name suggests. The simulation is not a test with a real phone and room. An image has no true genre, so the genre shown for an image is an interpretation.

Matching works offline. Previews and covers need an internet connection. To rebuild the catalogue, see `araclar/katalog-olustur.js`.

## Running it

1. Download or clone the repository.
2. Open `index.html` in Chrome or Edge.

For the microphone, some browsers require `localhost`. With Node.js installed, run:

```bash
node sunucu.js
```

then open http://localhost:5173 (on Windows you can also double-click `baslat.bat`).

## Files

| File | Purpose |
| --- | --- |
| `index.html` | User interface |
| `app.js` | All image and audio processing (FFT, Goertzel, HSV, synthesis, WAV encoder) |
| `analiz.js` | Sound fingerprint (MFCC, spectral shape, rhythm, chroma) |
| `oneri.js` | Genre match, song ranking, sound map and preview player |
| `katalog.js` | Measured fingerprints of the catalogue songs |
| `ornekler.js`, `ornekler/` | Sample images and sounds |
| `araclar/katalog-olustur.js` | Script that measured the catalogue |
| `styles.css`, `tokens.css`, `base.css` | Styling (pixel / arcade theme) |
| `sunucu.js`, `baslat.bat` | Optional local server |

## Sample credits

- Cat (Stefan van der Walt) and coffee (Rachel Michetti): CC0, from the scikit-image sample data. Astronaut Eileen Collins: NASA, public domain. Falcon 9 launch: SpaceX, public domain.
- *The Starry Night*, Vincent van Gogh, 1889: public domain.
- Sounds are generated by the code in this repository; "Bach prelüd" plays the opening of BWV 846.

## Türkçe özet

Bu proje, bir resimdeki renkleri müziğe ve müziği piksel resme dönüştüren bir görüntü işleme ödevidir. `index.html` dosyasını tarayıcıda açmak yeterlidir. Kullanılan teknikler: alan ortalamasıyla pikselleştirme, RGB → HSV dönüşümü, kanal ayrıştırma, FFT ile spektrogram, sahte renklendirme, dithering ve Goertzel ile geri kurma. Uygulama ayrıca resimden çıkan ya da kaydedilen sesi 566 gerçek şarkıyla karşılaştırır, en yakın türü ve benzer şarkıları önerir (MFCC, kroma, tempo, LDA, kosinüs benzerliği, PCA).

## License

MIT
