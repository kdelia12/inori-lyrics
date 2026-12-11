# Inori Lyrics

[Bahasa Indonesia](README.id.md)

A browser extension for Edge and Chrome that shows synced lyrics next to the song you're playing, with a romanization and a translation under each line. It works on YouTube, YouTube Music and SoundCloud, and on Spotify Web as a beta.

![The Inori Lyrics panel next to a YouTube video, then lyrics as subtitles on the video, then the appearance settings](.github/media/demo.gif)

[Watch a longer version as an MP4](.github/media/demo.mp4)

## Features

- Lyrics that follow the song. When a source has word timing, each word lights up as it is sung.
- A romanization under each line (romaji, pinyin, romanized Korean and so on) and a translation into one of 12 languages: Indonesian, English, Japanese, Korean, Simplified Chinese, Spanish, Brazilian Portuguese, French, German, Thai, Vietnamese and Malay.
- Four ways to show the lyrics on YouTube and YouTube Music: a panel, a panel docked beside the video, subtitles on the video, or a floating window. On SoundCloud and Spotify you get the panel, the floating window and a lyrics bar above the player.
- Seven built-in themes, room for 12 of your own, and an option to take colors from the song's cover. Lyrics can use a font installed on your computer (you type its name) or up to 6 font files you import.
- A library in your browser. Every song you play is saved with its lyrics, translations and timing, and the next time it plays they load from there.
- Search for another version when the lyrics are wrong, with the source and the kind of timing (per word or per line) shown on each result.
- Genius annotations in a panel of their own.
- Settings in Indonesian or English, light or dark.

![The lyrics panel on YouTube, with the sung word highlighted, a romanization and an English translation](.github/media/panel.png)

![Subtitles over the YouTube video, with the sung word highlighted, a romanization and an English translation](.github/media/subtitles.png)

![The Appearance section of the settings, with a live preview](.github/media/settings-appearance.png)

## Sites

| Site | Status |
|---|---|
| YouTube | On by default. All four display modes work here. |
| YouTube Music | On by default. Same as YouTube. |
| SoundCloud | On by default, no sign-in needed. Many tracks are remixes or 30-second previews, so synced lyrics are often missing. |
| Spotify Web | Beta, off by default. Turn it on in Settings > Sites. Its sync has not been tested with a real account yet. |

Each site can be switched off on its own in Settings > Sites.

## Install

Inori Lyrics is not on the Chrome Web Store yet, so you load this repo as an unpacked extension.

You need Edge or Chrome 140 or newer.

1. Download this repo (Code > Download ZIP on GitHub, then unzip it) or clone it:

   ```
   git clone https://github.com/kdelia12/inori-lyrics.git
   ```

2. Open `edge://extensions` in Edge, or `chrome://extensions` in Chrome.
3. Turn on Developer mode. In Edge the switch is in the left sidebar, in Chrome it is at the top right.
4. Click Load unpacked and choose the folder you downloaded, the one with `manifest.json` in it.
5. Open a song on one of the sites above and click the Inori Lyrics button in the toolbar, or press Alt+L.

Keep the folder where it is. The browser reads the extension from there, and removes it if the folder is deleted. To update, run `git pull` or download the repo again, then press the reload button on the extension's card.

Translations need an AI key or Google Translate. See the next section.

## Translation and AI

Lyrics come from public sources and need no key. Readings and translations come from a service you pick in Settings > Lyrics and translation:

- **Google Translate.** No key. Pick this first if you just want to try it. Readings use Google's Latin transliteration.
- **AI.** Bring your own API key in Settings > AI. Providers: OpenAI, DeepSeek, Google Gemini, OpenRouter, Groq, Mistral, xAI and Claude, plus Ollama and LM Studio running on your computer (no key needed), or any other server that speaks the OpenAI or Claude format. The AI reads the whole song before translating, writes the readings and works out the song from messy video titles.
- **No translation.** Lyrics and readings only.

The settings can also offer DeepL, but only when a separate local DeepL bridge is running on your computer. That bridge is not part of this repo.

With Google Translate and no key you still get synced lyrics, word timing, readings and translations. Recognizing songs from messy video titles and translating Genius annotations need the AI.

Your key is stored only in this browser and is never shown again after saving. Export files do not include it.

## What leaves your browser

There are no analytics, no accounts and no server behind it.

| Where | What is sent |
|---|---|
| LRCLIB, Apple Music (through Paxsenix and the iTunes Search API), LyricsPlus, Unison | Song title, artist and duration. Some sources also get their own track id, and Unison gets the YouTube video id. |
| Genius | The title and artist to find the song, then the id of the page for its annotations. |
| Google Translate | The lyric lines, for translation if you picked it, and for readings when the AI is off. |
| The AI provider you picked | The lyric lines with the song's title and artist, the video title and channel name to recognize the song, and the text of Genius annotations if you ask for them in Indonesian. |
| DeepL, only if you run the local bridge | The lyric lines go to the bridge on your computer, which sends them to DeepL. |

Songs, settings, themes and fonts stay in your browser's own storage. When you save an AI provider whose address is not allowed yet, the browser asks you to allow it. The permission covers only that address.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Alt+L | Open or close the lyrics panel |
| Alt+, | Lyrics 0.5 seconds later |
| Alt+. | Lyrics 0.5 seconds sooner |
| Alt+R | Open or close the Genius annotations |

You can change them at `edge://extensions/shortcuts` or `chrome://extensions/shortcuts`.

## Credits

- [LRCLIB](https://lrclib.net), the main source of synced lyrics.
- Apple Music lyrics through [Paxsenix](https://lyrics.paxsenix.org), found with Apple's public iTunes Search API.
- LyricsPlus and Unison, community sources of word-timed lyrics.
- [Genius](https://genius.com) for annotations.
- Google Translate for translation and Latin transliteration.
- [liquidglass](https://github.com/ybouane/liquidglass) by ybouane, MIT license. `vendor/liquidglass/glass-renderer.js` is a modified fork of its renderer. The license text is in the same folder.
- [Yusei Magic](https://github.com/tanukifont/YuseiMagic), SIL Open Font License 1.1, used for the Marker subtitle font.

Full notices are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

## License

MIT. See [LICENSE](LICENSE). Third-party parts keep their own licenses, listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
