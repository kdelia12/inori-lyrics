# Inori Lyrics

[English](README.md)

Ekstensi Edge dan Chrome yang menampilkan lirik berjalan di samping lagu yang kamu putar, lengkap dengan cara baca dan terjemahan di bawah tiap baris. Jalan di YouTube, YouTube Music, dan SoundCloud. Spotify Web masih Beta.

![Panel Inori Lyrics di samping video YouTube, lalu lirik sebagai subtitle di video, lalu pengaturan tampilan](.github/media/demo.gif)

[Tonton versi yang lebih panjang dalam MP4](.github/media/demo.mp4)

## Fitur

- Lirik yang mengikuti lagu. Kalau sumbernya punya waktu per kata, tiap kata menyala saat dinyanyikan.
- Cara baca di bawah tiap baris (romaji, pinyin, romanisasi Korea, dan tulisan Latin lain) dan terjemahan ke 12 bahasa: Indonesia, Inggris, Jepang, Korea, Tionghoa (Sederhana), Spanyol, Portugis (Brasil), Prancis, Jerman, Thai, Vietnam, dan Melayu.
- Empat cara menampilkan lirik di YouTube dan YouTube Music: panel, panel yang menempel di samping video, subtitle di atas video, dan jendela mengambang. Di SoundCloud dan Spotify ada panel, jendela mengambang, dan bilah lirik di atas pemutar.
- Tampilan kaca Bening dengan tujuh tema bawaan. Kamu bisa membuat sampai 12 tema sendiri, atau memakai Warna ikut lagu supaya warnanya mengikuti sampul. Liriknya bisa memakai font yang terpasang di komputermu (ketik namanya) atau sampai 6 file font yang kamu impor.
- Pustaka di browser. Setiap lagu yang kamu putar disimpan lengkap dengan lirik, terjemahan, dan setelan waktunya, jadi saat diputar lagi semuanya dimuat dari situ.
- Cari versi lain kalau liriknya salah. Tiap hasil menunjukkan sumbernya dan apakah waktunya per kata atau per baris.
- Anotasi dari Genius, dibuka di panel terpisah.
- Pengaturan dalam bahasa Indonesia atau Inggris, terang atau gelap.

![Panel lirik di YouTube, kata yang sedang dinyanyikan menyala, dengan cara baca dan terjemahan Inggris](.github/media/panel.png)

![Subtitle di atas video YouTube, kata yang sedang dinyanyikan menyala, dengan cara baca dan terjemahan Inggris](.github/media/subtitles.png)

![Bagian Tampilan di pengaturan, dengan pratinjau yang ikut berubah](.github/media/settings-appearance.png)

## Situs

| Situs | Keterangan |
|---|---|
| YouTube | Sudah aktif. Keempat cara menampilkan lirik bisa dipakai di sini. |
| YouTube Music | Sudah aktif. Sama seperti YouTube. |
| SoundCloud | Sudah aktif, tanpa login. Banyak lagu di sana remix atau cuplikan 30 detik, jadi lirik yang sinkron sering tidak ada. |
| Spotify Web | Beta, belum aktif. Nyalakan di Pengaturan > Situs. Waktu liriknya belum diuji dengan akun sungguhan. |

Tiap situs bisa dimatikan sendiri-sendiri di Pengaturan > Situs.

## Pasang

Inori Lyrics belum ada di Chrome Web Store, jadi repo ini kamu muat sebagai ekstensi yang belum dipaket.

Kamu butuh Edge atau Chrome versi 140 ke atas.

1. Unduh repo ini (tombol Code > Download ZIP di GitHub, lalu ekstrak) atau kloning dengan git:

   ```
   git clone https://github.com/kdelia12/inori-lyrics.git
   ```

2. Buka `edge://extensions` di Edge, atau `chrome://extensions` di Chrome.
3. Nyalakan Mode pengembang (Developer mode). Di Edge tombolnya ada di panel kiri, di Chrome di pojok kanan atas.
4. Klik Muat yang belum dipaket (Load unpacked), lalu pilih folder yang kamu unduh, yang berisi `manifest.json`.
5. Buka lagu di salah satu situs di atas, lalu klik tombol Inori Lyrics di toolbar atau tekan Alt+L.

Jangan pindahkan foldernya. Browser membaca ekstensi dari situ, dan ekstensinya hilang kalau folder dihapus. Untuk memperbarui, jalankan `git pull` atau unduh ulang repo-nya, lalu tekan tombol muat ulang di kartu ekstensinya.

Terjemahan baru jalan setelah kamu mengisi kunci AI atau memilih Google Translate. Lihat bagian berikutnya.

## Terjemahan dan AI

Lirik diambil dari sumber publik dan tidak butuh kunci. Cara baca dan terjemahan dibuat oleh layanan yang kamu pilih di Pengaturan > Lirik dan terjemahan:

- **Google Translate.** Tanpa kunci. Pilih ini dulu kalau kamu cuma mau mencoba. Cara baca memakai transliterasi Latin dari Google.
- **AI.** Pakai kunci API milikmu, diisi di Pengaturan > AI. Pilihan layanan: OpenAI, DeepSeek, Google Gemini, OpenRouter, Groq, Mistral, xAI, dan Claude. Ollama dan LM Studio di komputermu juga bisa dipakai tanpa kunci, begitu juga server lain yang memakai format OpenAI atau Claude. AI membaca seluruh lagu dulu, jadi terjemahannya lebih pas. AI juga menulis cara bacanya.
- **Tanpa terjemahan.** Hanya lirik dan cara baca.

Pengaturan juga bisa menawarkan DeepL, tapi hanya kalau ada jembatan DeepL lokal yang berjalan di komputermu. Jembatan itu tidak ada di repo ini.

Dengan Google Translate tanpa kunci, kamu tetap dapat lirik yang sinkron dengan lagu, waktu per kata, cara baca, dan terjemahan. Yang butuh AI hanya pengenalan lagu dari judul video yang berantakan dan terjemahan anotasi Genius.

Kuncimu disimpan hanya di browser ini dan tidak ditampilkan lagi setelah disimpan. File ekspor tidak menyertakannya.

## Data yang keluar dari browser

Tidak ada analitik, tidak ada akun, dan tidak ada server di baliknya.

| Tujuan | Yang dikirim |
|---|---|
| LRCLIB, Apple Music (lewat Paxsenix dan iTunes Search API), LyricsPlus, Unison | Judul lagu, artis, dan durasi. Beberapa sumber juga menerima id lagunya sendiri, dan Unison menerima id video YouTube. |
| Genius | Judul dan artis untuk mencari lagunya, lalu id halaman untuk anotasinya. |
| Google Translate | Baris lirik, untuk terjemahan kalau kamu memilihnya dan, kalau AI dimatikan, untuk cara baca. |
| Penyedia AI pilihanmu | Baris lirik beserta judul dan artis lagunya, judul video dan nama kanal untuk mengenali lagunya, dan, hanya kalau kamu minta anotasi Genius dalam bahasa Indonesia, teks anotasi itu. |
| DeepL, hanya kalau kamu menjalankan jembatan lokalnya | Baris lirik dikirim ke jembatan di komputermu, lalu jembatan itu meneruskannya ke DeepL. |

Lagu, pengaturan, tema, dan font tetap di penyimpanan browser. Saat kamu menyimpan penyedia AI yang alamatnya belum diizinkan, browser akan meminta izinmu. Izinnya hanya untuk alamat itu.

## Pintasan keyboard

| Tombol | Fungsi |
|---|---|
| Alt+L | Buka atau tutup panel lirik |
| Alt+, | Tunda lirik 0,5 detik |
| Alt+. | Majukan lirik 0,5 detik |
| Alt+R | Buka atau tutup anotasi Genius |

Pintasannya bisa diganti di `edge://extensions/shortcuts` atau `chrome://extensions/shortcuts`.

## Kredit

- [LRCLIB](https://lrclib.net), sumber utama lirik yang sinkron dengan lagu.
- Lirik Apple Music lewat [Paxsenix](https://lyrics.paxsenix.org), dicari dengan iTunes Search API milik Apple.
- LyricsPlus dan Unison, sumber komunitas untuk lirik dengan waktu per kata.
- [Genius](https://genius.com) untuk anotasi.
- Google Translate untuk terjemahan dan transliterasi Latin.
- [liquidglass](https://github.com/ybouane/liquidglass) oleh ybouane, lisensi MIT. `vendor/liquidglass/glass-renderer.js` adalah fork renderer itu yang sudah dimodifikasi. Teks lisensinya ada di folder yang sama.
- [Yusei Magic](https://github.com/tanukifont/YuseiMagic), SIL Open Font License 1.1, dipakai untuk font subtitle Spidol.

Daftar lisensi pihak ketiga ada di [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

## Lisensi

MIT. Lihat [LICENSE](LICENSE). Bagian dari pihak ketiga tetap memakai lisensinya sendiri, yang tercantum di [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
