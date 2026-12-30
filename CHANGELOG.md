# Changelog

## [1.11.1] - 2026-12-30

### Added
- Agent skill in `skills/spoti3/` that teaches coding agents to download music with the CLI
- `import --force` overwrites an already saved track list

### Changed
- `mp3` (including `--covers`) and `covers` exit with code 1 when a track or file fails, instead of 0
- Playlists are always fetched fresh instead of being cached forever, so newly added tracks are picked up

### Fixed
- `--album-tag <name>` takes a value and sets the album tag for every source
- A missing YouTube API key shows where to add it
- YouTube search errors are reported as quota exceeded only when they are; others show their own reason

## [1.11.0] - 2026-12-30

### Added
- Apple Music library support: `mp3` accepts a library `.xml` export instead of a URL, and `--playlist <name>` narrows it to one playlist. Tracks are matched on YouTube by artist, title, version and duration, and tagged from the library
- `failed.txt` in the download folder lists the Apple Music tracks still missing; they are retried on the next run
- `--covers` flag for `mp3`: adds missing covers to files already downloaded from an Apple Music library
- `covers <paths...>` command: replaces or adds covers in existing MP3 files using Apple artwork, leaving other tags untouched (`--dry-run` to preview)

### Changed
- Covers for Spotify and YouTube downloads come from the iTunes Search API first, falling back to the previous image
- YouTube downloads with more than one track get a track number prefix in their filenames, like Spotify ones
- Single-track Spotify albums and playlists no longer get a track number prefix

### Fixed
- MP3 players reporting a wrong duration for tagged files
- Track names containing `%` are no longer misread by yt-dlp as output template fields

## [1.10.0] - 2026-12-15

### Added
- Global install support: config is read from `${XDG_CONFIG_HOME:-~/.config}/spoti3/config.env`, overridden per key by the nearest `.spoti3.env` (cwd or an ancestor); shell env wins
- `DOWNLOADS_DIR` / `PLAYLISTS_DIR` settings; downloads and playlists default to the current directory
- `spoti3 <url>` works without the `mp3` subcommand
- `--version` reports the real package version
- Loader shown while yt-dlp starts

### Changed
- API cache moved to `${XDG_CACHE_HOME:-~/.cache}/spoti3`
- Interactive prompt suggests the artist in title case (`The Weeknd`) and the title in sentence case (`Blinding lights`)

## [1.9.2] - 2026-12-05

### Changed
- YouTube playlists download in yolo mode automatically, skipping the folder and per-track prompts

### Fixed
- YouTube URLs with both a video and a playlist (`watch?v=X&list=Y`, `youtu.be/X?list=Y`) now download the whole playlist instead of only the video

## [1.9.1] - 2026-12-05

### Added
- `-v, --verbose` flag for `mp3`: shows debug logs and raw yt-dlp output
- yt-dlp download progress shown as a single line updated in place
- End-of-run summary with downloaded, skipped and failed counts, listing failed tracks with the reason; also shown on Ctrl+C and when the YouTube quota is exceeded
- Thumbnail preview in the interactive prompt now works in Rex (Kitty graphics protocol)

### Changed
- Default log level is now `info` instead of `debug`, hiding internal API and lookup messages
- Log lines no longer carry level badges or icons
- Each track shows a `[n/total]` header with an indented result line; with `--yolo`, one line per track
- Prompt labels no longer show `(source: youtube)`; Spotify-sourced matches are marked `· from Spotify`

## [1.9.0] - 2026-10-15

### Added
- `--yolo` flag for `mp3`: skips interactive prompts and accepts the calculated tags
- Greek-to-Latin transliteration of track titles and artists, download folder names, file names and ID3 tags
- `latinize` command: replaces Greek characters with Latin ones in file/folder names and MP3 tags of a directory (`--dry-run` to preview)
- After a failed download, a hint to upgrade yt-dlp is shown when the installed version is more than 45 days old
- Thumbnail preview in the interactive prompt now works in Ghostty, Kitty and herdr (Kitty graphics protocol), alongside iTerm2 and WezTerm

### Changed
- Single-track downloads no longer offer "remember for next tracks" options in the artist and thumbnail prompts

### Fixed
- Kitty is no longer treated as an iTerm2-compatible terminal for the thumbnail preview, since it does not support that image protocol

### Removed
- Interactive prompt auto-accept timeout and the `PROMPT_TIMEOUT_SECONDS` env var; prompts now wait for input

## [1.8.3] - 2026-06-26

### Added
- Interactive metadata prompts for YouTube downloads: confirm or edit the artist, title, and thumbnail before tagging, each with an "accept and remember for next tracks" option
- Custom thumbnail URL option in the thumbnail prompt
- Prompt to confirm the download folder name before a download starts
- Artist is inferred from a YouTube "Artist - Topic" channel name, preferring the video owner channel and never suggesting "YouTube" as the artist
- Interactive prompts auto-accept after a timeout for unattended downloads, configurable via the `PROMPT_TIMEOUT_SECONDS` env var (default 5s; `0` waits indefinitely)

### Fixed
- Ctrl+C during an interactive prompt now exits the program with code 130 instead of letting the track loop continue
- `/` in a track title or artist (e.g. "AC/DC") is sanitized so files no longer land in unintended subfolders
- Hyphenated titles (e.g. "Re-Hash", "Spider-Man") are kept whole when parsing YouTube metadata

### Changed
- Metadata (artist, title, thumbnail) is set up before the audio is downloaded, so tracks download straight to their final filename and the post-download rename step is gone

## [1.8.2] - 2026-06-21

### Added
- YouTube thumbnails are now center-cropped to square before embedding in MP3 tags
- Spotify credentials are optional when downloading YouTube URLs; a warning is emitted once if they are not configured
