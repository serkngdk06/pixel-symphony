/* Kataloğu yeniden ölçmek için: siteyi tarayıcıda aç, geliştirici konsoluna analiz.js'i ve bu dosyayı yapıştır,
 * sonra `await katalogOlustur()` yaz. Her şarkının iTunes önizlemesi bellekte ölçülür; ses dosyası saklanmaz.
 * Dönen metin katalog.js dosyasının içeriğidir. iTunes dakikada yaklaşık 20 aramaya izin verir. */
const KATALOG_KAYNAK = {
  'Türkçe pop': ['Tarkan', 'Sezen Aksu', 'Sertab Erener', 'Kenan Doğulu', 'Hadise', 'Murat Boz', 'Edis', 'Simge'],
  'Anadolu rock': ['Barış Manço', 'Cem Karaca', 'Erkin Koray', 'Moğollar', 'Selda Bağcan', 'Fikret Kızılok', 'Altın Gün', 'Edip Akbayram'],
  'Türkü / halk müziği': ['Neşet Ertaş', 'Aşık Veysel', 'Arif Sağ', 'Musa Eroğlu', 'Sabahat Akkiraz', 'Erdal Erzincan', 'Muharrem Ertaş', 'Belkıs Akkale'],
  'Arabesk': ['Müslüm Gürses', 'Orhan Gencebay', 'Ferdi Tayfur', 'İbrahim Tatlıses', 'Bergen', 'Ebru Gündeş', 'Hakkı Bulut', 'Kibariye'],
  'Türk sanat müziği': ['Zeki Müren', 'Müzeyyen Senar', 'Bülent Ersoy', 'Muazzez Abacı', 'Emel Sayın', 'Safiye Ayla', 'Münir Nurettin Selçuk', 'Nesrin Sipahi'],
  'Türkçe rap': ['Ceza', 'Sagopa Kajmer', 'Şanışer', 'Ezhel', 'Norm Ender', 'Gazapizm', 'Hidra', 'Allame'],
  'Türkçe rock': ['Duman', 'Mor ve Ötesi', 'maNga', 'Şebnem Ferah', 'Teoman', 'Athena', 'Kurban', 'Haluk Levent'],
  'Türkçe alternatif': ['Yüzyüzeyken Konuşuruz', 'Büyük Ev Ablukada', 'Dolu Kadehi Ters Tut', 'Adamlar', 'Son Feci Bisiklet', 'Kalben', 'Jakuzi', 'Pinhani'],
  'Özgün müzik': ['Ahmet Kaya', 'Zülfü Livaneli', 'Yeni Türkü', 'Ezginin Günlüğü', 'Onur Akın', 'İlkay Akkaya', 'Suavi', 'Grup Gündoğarken'],
  'Karadeniz': ['Kazım Koyuncu', 'Volkan Konak', 'Fuat Saka', 'Erkan Ocaklı', 'Selçuk Balcı', 'İsmail Türüt', 'Resul Dindar', 'Davut Güloğlu'],
  'Oyun havası / Roman': ['Hüsnü Şenlendirici', 'Selim Sesler', 'Kobra Murat', 'Burhan Öçal', 'Mustafa Kandıralı', 'Laço Tayfa', 'Ankaralı Namık', 'Balık Ayhan'],
  'Tasavvuf / ney': ['Mercan Dede', 'Kudsi Erguner', 'Niyazi Sayın', 'Ahmet Özhan', 'Ömer Faruk Tekbilek', 'Süleyman Erguner', 'Sadreddin Özçimi', 'Burcu Karadağ'],
  'Klasik': ['Lang Lang', 'Yo-Yo Ma', 'Glenn Gould', 'Fazıl Say', 'Hilary Hahn', 'Martha Argerich', 'İdil Biret', 'Herbert von Karajan'],
  'Caz': ['Miles Davis', 'John Coltrane', 'Bill Evans', 'Dave Brubeck', 'Chet Baker', 'Thelonious Monk', 'Duke Ellington', 'Oscar Peterson'],
  'Elektronik': ['Daft Punk', 'Avicii', 'deadmau5', 'Calvin Harris', 'The Prodigy', 'Justice', 'Kraftwerk', 'Eric Prydz'],
  'Ambient': ['Brian Eno', 'Stars of the Lid', 'Harold Budd', 'Hiroshi Yoshimura', 'Max Richter', 'Biosphere', 'Nils Frahm', 'Loscil'],
  '8-bit / chiptune': ['Anamanaguchi', 'Chipzel', 'Disasterpeace', 'Sabrepulse', 'Slime Girls', 'Nullsleep', 'Kubbi', 'Bit Shifter'],
  'Hip-hop': ['Eminem', 'Kendrick Lamar', 'Dr. Dre', '2Pac', 'JAY-Z', 'Snoop Dogg', 'A Tribe Called Quest', 'The Notorious B.I.G.', 'Wu-Tang Clan'],
  'Rock': ['Led Zeppelin', 'Nirvana', 'Queen', 'AC/DC', 'Foo Fighters', 'Red Hot Chili Peppers', 'Arctic Monkeys', 'The Rolling Stones'],
  'Metal': ['Metallica', 'Slayer', 'Iron Maiden', 'Pantera', 'Mastodon', 'Megadeth', 'Slipknot', 'Sepultura'],
  'Reggae': ['Bob Marley', 'Peter Tosh', 'Burning Spear', 'Toots', 'Jimmy Cliff', 'Gregory Isaacs', 'Steel Pulse', 'Black Uhuru'],
  'Blues': ['B.B. King', 'Muddy Waters', 'John Lee Hooker', "Howlin' Wolf", 'Buddy Guy', 'Albert King', 'Robert Johnson', 'Etta James'],
  'Funk / soul': ['James Brown', 'Stevie Wonder', 'Marvin Gaye', 'Aretha Franklin', 'Earth, Wind & Fire', 'Parliament', 'Al Green', 'Kool & The Gang'],
  'Dünya pop': ['Michael Jackson', 'Madonna', 'Dua Lipa', 'The Weeknd', 'ABBA', 'Taylor Swift', 'Adele', 'Bruno Mars'],
};
async function katalogOlustur({ basina = 3, ilerleme = (m) => console.log(m) } = {}) {
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  const sade = (s) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');
  const sarkilar = [], hatalar = [];
  const turler = Object.keys(KATALOG_KAYNAK);
  for (const [g, tur] of turler.entries()) for (const sanatci of KATALOG_KAYNAK[tur]) {
    const t0 = Date.now();
    try {
      const u = new URL('https://itunes.apple.com/search');
      u.search = new URLSearchParams({ term: sanatci, media: 'music', entity: 'song', attribute: 'artistTerm', limit: 25, country: 'TR' });
      let r = await fetch(u);
      if (!r.ok) { await bekle(30000); r = await fetch(u); }
      const gorulen = new Set();
      let n = 0;
      for (const s of (await r.json()).results) {
        if (n >= basina) break;
        const ad = sade(s.trackName.replace(/[([].*|\s-\s.*/, ''));
        if (!s.previewUrl || s.trackExplicitness === 'explicit' || !sade(s.artistName).includes(sade(sanatci)) || s.artistName.startsWith('Lil Nas') || gorulen.has(ad)) continue;
        if (/istiklal|ni\*|hit 'em up|remix|karaoke|live|canlı|commentary|interview/i.test(s.trackName + s.collectionName)) continue;
        gorulen.add(ad);
        const veri = await (await fetch(s.previewUrl)).arrayBuffer();
        const f = await PikselAnaliz.analyze(await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(veri));
        if (!f) continue;
        sarkilar.push({ g, id: s.trackId, a: s.artistName, t: s.trackName, y: +s.releaseDate.slice(0, 4), p: s.previewUrl, c: s.artworkUrl100, u: s.trackViewUrl.split('&uo=')[0], bpm: Math.round(f.bpm), v: Array.from(f.v, (x) => +x.toFixed(4)) });
        n++;
      }
      if (n < basina) hatalar.push(`${sanatci}: ${n} şarkı`);
    } catch (e) { hatalar.push(`${sanatci}: ${e.message}`); }
    ilerleme(`${tur} / ${sanatci}, toplam ${sarkilar.length}`);
    await bekle(Math.max(0, 3300 - (Date.now() - t0)));
  }
  return { turler, sarkilar, hatalar };
}
