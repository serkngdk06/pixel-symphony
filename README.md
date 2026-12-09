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
| `styles.css`, `tokens.css`, `base.css` | Styling (pixel / arcade theme) |
| `sunucu.js`, `baslat.bat` | Optional local server |

## Türkçe özet

Bu proje, bir resimdeki renkleri müziğe ve müziği piksel resme dönüştüren bir görüntü işleme ödevidir. `index.html` dosyasını tarayıcıda açmak yeterlidir. Kullanılan teknikler: alan ortalamasıyla pikselleştirme, RGB → HSV dönüşümü, kanal ayrıştırma, FFT ile spektrogram, sahte renklendirme, dithering ve Goertzel ile geri kurma.

## License

MIT
