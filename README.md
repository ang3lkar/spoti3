# Spoti3

[![Tests](https://github.com/ang3lkar/spoti3/workflows/Run%20Tests/badge.svg)](https://github.com/ang3lkar/spoti3/actions) [![Version](https://img.shields.io/github/package-json/v/ang3lkar/spoti3)](https://github.com/ang3lkar/spoti3) [![License](https://img.shields.io/badge/license-ISC-blue.svg)](LICENSE)

> A simple CLI tool to download songs from Spotify playlists to MP3 format using YouTube

This tool combines several APIs to achieve seamless playlist downloading:

- **Spotify API** - to get playlist contents
- **YouTube Search API** - to find matching songs
- **yt-dlp** - to download songs from YouTube in MP3 format

## ✨ Features

- 🎵 Download entire Spotify playlists as MP3 files
- 🏷️ Automatic MP3 tagging with song metadata
- 🔍 Smart YouTube search matching
- 🎛️ Configurable album tagging
- 🚀 Fast concurrent downloads

## 📋 Requirements

- [Node.js](https://nodejs.org/) (v18 or higher)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp)
- [ffmpeg](https://ffmpeg.org/)
- Spotify Developer Account
- YouTube Developer Account

## 🚀 Installation

### Development Setup

```bash
git clone https://github.com/ang3lkar/spoti3.git
cd spoti3
npm install
```

### Global Install

From the cloned repository, install the `spoti3` command globally:

```bash
npm install -g .   # or: npm link  (symlinks, handy while developing)
spoti3 mp3 <url>   # mp3 is the default command, so `spoti3 <url>` works too
```

## ⚙️ Configuration

Put your keys in a global config file at `~/.config/spoti3/config.env`
(`$XDG_CONFIG_HOME/spoti3/config.env` if `XDG_CONFIG_HOME` is set):

```env
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
YOUTUBE_API_KEY=your_youtube_api_key
```

See `config.env.sample` for all options.

### Per-folder overrides

A `.spoti3.env` file in the current folder (or the nearest ancestor folder) overrides the global config key by key.
Precedence: shell environment variables > `.spoti3.env` > global `config.env`.

### Where files go

- Downloads: `./downloads` in the current folder (override with `DOWNLOADS_DIR`)
- Imported playlists: `./playlists` in the current folder (override with `PLAYLISTS_DIR`)
- API cache: `~/.cache/spoti3` (`$XDG_CACHE_HOME/spoti3` if set)

`DOWNLOADS_DIR` and `PLAYLISTS_DIR` may be absolute or relative to the current folder.

### Getting API Keys

1. **Spotify**: Visit [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. **YouTube**: Visit [Google Cloud Console](https://console.cloud.google.com/) and enable YouTube Data API v3

## 📖 Usage

### Basic Usage

```bash
# Download playlist to MP3
npm run start <spotify_playlist_url>
npm run start <spotify_album_url>
npm run start <spotify_track_url>

# Example
npm run start https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M
```

**Note**: playlists made by Spotify are not always available to download.

### Import a Track List

Save the track list of a Spotify or YouTube URL to a text file in the playlists folder, without downloading audio:

```bash
spoti3 import <url>
spoti3 import --force <url>   # overwrite an already saved file
```

### Apple Music / iTunes Library

Export your library as XML (Music → File → Library → Export Library...), then:

```bash
spoti3 path/to/library.xml                        # every track
spoti3 path/to/library.xml --playlist "My Mix"    # one playlist, in order
```

- MP3s are tagged from the XML and named `Artist - Title` (plus ` (Album)` when the same song is on several albums).
- Local files and music videos are skipped.
- YouTube matches are found with yt-dlp, so no YouTube API quota is used. A result must name the artist, match the title, not be a different version (live, remix, cover, ...) and be within 5 seconds of the track's length. Otherwise the track is reported and not downloaded.
- Cover art comes from the iTunes Search API (no key needed) when the artist and album match, otherwise from the chosen video's thumbnail. No Spotify credentials are used.
- `--covers` adds covers to already downloaded files that have none, without downloading audio or changing other tags: `spoti3 path/to/library.xml --covers`. Use the same `--playlist` and download folder as before. Files that already have a picture are never touched, even with `--force`.
- You can stop and rerun at any time. Existing files are skipped without being looked up or retagged (`--force` replaces them), and an MP3 gets its final name only once it is fully downloaded and tagged.
- `failed.txt` in the download folder lists what is still missing (artist, title, album, reason, tab-separated). Failed tracks are retried on the next run and removed from the list once they succeed.

### Cover Art

For every source, the cover comes from Apple's iTunes Search API first (no key needed). When Apple has no match, fails or is rate limiting, the source's own image is used: the Spotify album art, or the video thumbnail.

- Spotify tracks are matched on artist and album.
- YouTube videos have no real album, so they are matched on artist and title. Live, remix, acoustic, cover and karaoke versions must agree, and the artist's own release is preferred over compilations. In the prompts, the artist and title you confirm are the ones looked up.
- Apple allows about 20 requests a minute, so the first run over a long list is slower.

To replace (or add) the covers of MP3 files you already have, using Apple only:

```bash
spoti3 covers path/to/song.mp3 path/to/folder   # folders are scanned recursively
spoti3 covers --dry-run path/to/folder          # only print what would change
```

Files are matched on their artist and album tags (artist and title when there is no album). Other tags and the audio are not changed. A file without a match is left as it is. Note that playlist downloads use the playlist name as the album tag, which Apple usually cannot match.

### Advanced Options

```bash
spoti3 mp3 [options] <playlistUrl>

Options:
  -a, --album-tag <name>  Set custom album name (defaults to playlist name)
  -f, --force             Force download all tracks (ignore existing files)
  -h, --help              Show help information
```

`spoti3 mp3` exits with code 1 if any track failed to download (skipped tracks count as success), 0 otherwise. `--covers` and `spoti3 covers` also exit 1 if a file could not be updated, and `covers` if Apple rate limits it; a cover that is not found is not a failure.

### Examples

```bash
# Custom album name
spoti3 mp3 --album-tag "My Favorite Songs" https://open.spotify.com/playlist/...

# Force re-download existing files
spoti3 mp3 --force https://open.spotify.com/playlist/...
```

## 🔧 Troubleshooting

### Common Issues

**"yt-dlp not found"**

```bash
# Install yt-dlp
pip install yt-dlp
# or
brew install yt-dlp
```

**"ffmpeg not found"**

```bash
# macOS
brew install ffmpeg

# Ubuntu/Debian
sudo apt install ffmpeg

# Windows
# Download from https://ffmpeg.org/download.html
```

**Rate limit errors**

- YouTube API has daily quotas (100 songs/day)
- Consider getting a higher quota from Google Cloud Console

## 🤝 Contributing

We welcome contributions! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## 📄 License

This project is licensed under the ISC License - see the [LICENSE](LICENSE) file for details.

## ⚠️ Legal Notice

This tool is for educational purposes. Please respect:

- Artist and label copyrights
- Platform terms of service
- Local laws regarding media downloading

## 🙏 Acknowledgments

- [yt-dlp](https://github.com/yt-dlp/yt-dlp) for YouTube downloading
- [Spotify Web API](https://developer.spotify.com/documentation/web-api/) for playlist data
- [YouTube Data API](https://developers.google.com/youtube/v3) for video search
