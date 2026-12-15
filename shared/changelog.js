/* InoriChangelog: the release notes shown in the settings page's "Catatan
   versi" and on the welcome page's "Yang baru", newest release first. Each
   entry lists its highlights in Indonesian (id) and English (en), item for
   item; date is the release day (YYYY-MM-DD). Pure data. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriChangelog = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const deepFreeze = value => {
    if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
  };

  return deepFreeze({
    entries: [
      {
        version: '0.7.4',
        date: '2026-12-15',
        id: [
          'Kaca sekarang lebih bening. Seberapa beningnya diatur lewat Kebeningan di Tampilan.',
          'Warna lirik dan warna utama bisa diganti langsung dari Tampilan, di panel dan di toolbar subtitle. Pilihanmu disimpan sebagai tema sendiri.',
          'Tulisan di toolbar subtitle sekarang ikut warna utama, dan toolbar-nya tetap terbaca di atas video yang terang.',
        ],
        en: [
          'The glass is clearer now. Set how clear it is with Clarity in Appearance.',
          'The lyric colour and the main colour can be changed right from Appearance, in the panel and in the subtitle toolbar. Your pick is saved as a theme of your own.',
          'The subtitle toolbar now uses the main colour, and stays readable over bright video.',
        ],
      },
      {
        version: '0.7.3',
        date: '2026-12-11',
        id: [
          'Waktu lirik bisa diatur dari toolbar subtitle, lewat tombol Waktu.',
          'Panel yang ditempel di YouTube sekarang tembus pandang. Mau sampul lagu seperti dulu? Pilih Sampul lagu di Di balik panel.',
          'Baris "nullnull" di daftar font sudah hilang.',
        ],
        en: [
          'Lyric timing can be set from the subtitle toolbar, with the Timing button.',
          'The panel docked on YouTube is now see-through. Want the song cover back? Choose Song cover in Behind the panel.',
          'The stray "nullnull" line in the font list is gone.',
        ],
      },
      {
        version: '0.7.2',
        date: '2026-12-11',
        id: ['Lirik tidak lagi sempat tampil sebagai teks polos waktu panel dibuka atau dipindah.'],
        en: ['Lyrics no longer flash as plain text when the panel opens or moves.'],
      },
      {
        version: '0.7.1',
        date: '2026-12-11',
        id: ['Kata yang sedang dinyanyikan di subtitle tidak lagi terlihat dobel.'],
        en: ['Words being sung in subtitles no longer look doubled.'],
      },
      {
        version: '0.7.0',
        date: '2026-12-11',
        id: [
          'Panel sekarang kaca bening. Mau tampilan lama? Pilih tema Klasik.',
          'Ada tujuh tema bawaan, dan kamu bisa membuat tema sendiri. Subtitle Neon klasik tetap seperti dulu, dan ada Neon baru untuk dicoba.',
          'Warna ikut lagu mengambil warna aksen dan warna kaca dari sampul lagu yang diputar.',
          'Lirik bisa memakai font yang terpasang di komputer atau file font sendiri. Huruf Jepang, Korea, dan Cina bisa diberi font masing-masing.',
          'Kaca 3D membiaskan video di belakang lirik. Pilihan ini mati dari awal, nyalakan di Tampilan kalau mau mencoba.',
          'Setiap lagu yang pernah kamu putar disimpan di Pustaka dan tidak lagi terhapus sendiri. Ekspor, impor, dan hapus ada di bagian Data.',
          'Terjemahan dan cara baca bisa memakai AI pilihanmu, misalnya OpenAI, Gemini, Claude, atau server AI di komputermu, dengan kunci API sendiri. Kalau tidak diubah, kunci bawaan tetap dipakai.',
          'Terjemahan bisa ke 12 bahasa. Pilih bahasanya di Lirik dan terjemahan.',
          'Pengaturan dibagi per bagian dan bisa memakai bahasa Indonesia atau Inggris, dengan halaman terang atau gelap.',
          'Namanya sekarang Inori Lyrics, karena lirik juga muncul di SoundCloud, tanpa perlu login. Banyak lagu di sana remix atau cuplikan 30 detik, jadi lirik bersinkron sering tidak ada.',
          'Spotify Web bisa dicoba sebagai Beta. Nyalakan di Pengaturan > Situs.',
          'Panel punya satu tombol untuk mode tampilan, dan alat di bawahnya diberi nama. Tombol refresh diganti "Lirik salah? Cari lagi" di Lagu.',
          'Lirik tetap terbaca di atas halaman dan video yang terang. Hasil pencarian menunjukkan sumbernya, dan pengaturan yang gagal disimpan memberi tahu sebabnya.',
          'Kembali ke versi lama tidak membawa pengaturan tampilan baru, data Spotify/SoundCloud, dan lagu yang tersimpan setelah pembaruan.',
        ],
        en: [
          'The panel is now clear glass. Prefer the old look? Choose the Classic theme.',
          'There are seven built-in themes, and you can make your own. Classic neon subtitles look the same as before, and there is a new Neon to try.',
          'With Colours follow the song, the accent and glass colours come from the cover of the song that is playing.',
          'Lyrics can use a font installed on your computer or a font file of your own. Japanese, Korean and Chinese text can each have their own font.',
          '3D glass bends the video behind the lyrics. It is off at first. Turn it on in Appearance to try it.',
          'Every song you play is kept in the library and no longer expires. Export, import or clear it in the Data section.',
          'Translations and readings can use the AI of your choice, such as OpenAI, Gemini, Claude or an AI server on your computer, with your own API key. If you change nothing, the built-in key is still used.',
          'Lyrics can be translated into 12 languages. Pick one in Lyrics and translation.',
          'Settings are split into sections and can be in Indonesian or English, on a light or dark page.',
          'The name is now Inori Lyrics, because lyrics also show on SoundCloud, with no sign-in needed. Many tracks there are remixes or 30-second previews, so synced lyrics are often missing.',
          'You can try Spotify Web as a beta. Turn it on in Settings > Sites.',
          'The panel has one button for the display mode, and the tools below it are labelled. The refresh button is now "Wrong lyrics? Search again" under Song.',
          'Lyrics stay readable over bright pages and bright video. Search results show where they come from, and a setting that fails to save tells you why.',
          'Going back to an older version leaves behind the new appearance settings, Spotify and SoundCloud data, and songs saved after the update.',
        ],
      },
      {
        version: '0.6.3',
        date: '2026-12-09',
        id: [
          'Karaoke per kata dari Apple Music kalau ada. Lagu tersimpan dicek ulang otomatis setelah ekstensi diperbarui.',
          'Anotasi Genius di panel sendiri: bisa digeser, diubah ukurannya, dan dikecilkan.',
          'Mode subtitle di atas video dengan gaya Kotak, Garis tepi, atau Neon, dan huruf Spidol.',
          'Panel lirik bisa ditempel di kolom samping YouTube dan YouTube Music.',
          'Entri Inori Lyrics di menu gerigi pemutar YouTube dan di menu ⋮ YouTube Music.',
        ],
        en: [
          'Word-by-word karaoke from Apple Music when available. Saved songs are checked again automatically after the extension updates.',
          'Genius annotations in a panel of their own, which can be moved, resized and folded.',
          'Subtitle mode over the video in the Box, Outline or Neon style, with the Marker font.',
          'The lyrics panel can be docked in the side column of YouTube and YouTube Music.',
          'An Inori Lyrics entry in the YouTube player’s gear menu and in the YouTube Music ⋮ menu.',
        ],
      },
    ],
  });
});
