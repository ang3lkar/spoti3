---
name: spoti3
description: >-
  Download music as MP3 files with the spoti3 CLI. Use when the user wants to download, save or get an MP3
  of a song, album or playlist, or gives a Spotify or YouTube link or an Apple Music library .xml with that
  intent, even if they do not name spoti3. Not for developing spoti3's own code, and not for music questions
  with no download intent.
---

# Downloading music with spoti3

## Run

```bash
DOWNLOADS_DIR="<absolute dir>" spoti3 mp3 -y "<url>"   # user named a destination
spoti3 mp3 -y "<url>"                                  # otherwise, so their configured default applies
```

- Always pass `-y`. Without it the CLI prompts for a folder name (and tags, for a single YouTube video) and hangs.
- Quote URLs and paths. Use `$HOME`, not a quoted `~`, which creates a folder literally named `~`.
- With no configured default, files go to `./downloads` under the current directory, possibly the user's project.
- Files land in a subfolder named after the playlist or album, or `Misc` for a single track or video.
- If `spoti3` is not found, tell the user (their active Node version may lack it). Do not install it unasked.

## Inputs

- Spotify: `https://open.spotify.com/<track|album|playlist>/<id>`. Remove any `/intl-xx/` segment. Convert `spotify:` URIs and short links to this form.
- YouTube: video or playlist links from `youtube.com/watch`, `youtu.be` or `music.youtube.com`. A URL containing `list=` downloads the WHOLE playlist, so for one song use `https://www.youtube.com/watch?v=<id>`. Rewrite `/shorts/<id>` the same way.
- Apple Music library export: the path to the `.xml`, plus `--playlist "<name>"` unless they want the whole library. A wrong name fails with a list of the available ones.
- Not supported: `music.apple.com` links and YouTube channels.

## Only a song name

The CLI has no search. Find the video, then pass `https://www.youtube.com/watch?v=<id>` to spoti3:

```bash
yt-dlp "ytsearch5:<artist> <title>" --flat-playlist --print "%(id)s | %(title)s | %(channel)s | %(duration_string)s"
```

Prefer official or Topic uploads over live, cover or remix versions unless asked. If it is ambiguous, ask the user.

## Verify

Exit 0 means every track was downloaded or skipped. Exit 1 (130 if interrupted) means at least one track failed or the run aborted.

- Read `Done: X downloaded, Y skipped, Z failed` and the `✖` lines. Report counts, reasons and the folder (shown after `→`).
- After an aborted run, `Done:` may omit untried tracks. Compare it with the `N tracks` line at the start.
- Spotify takes the top YouTube result, and YouTube links take tags from Spotify's top match when its keys exist. Check the printed titles are the songs asked for.
- Library XML runs also list missing tracks in `failed.txt` in the folder.

## Long runs and reruns

- Tracks download one at a time, so run playlists in the background.
- Rerunning the same command resumes without re-downloading. Spotify and YouTube runs do rewrite existing files' tags and cover.
- Each Spotify track uses one YouTube search (about 100 a day), so warn the user before a bigger playlist. YouTube links and XML use no search quota.
- Use `--force` (re-download and overwrite) only when asked. `--album-tag "<name>"` overrides the album tag.

## Troubleshooting

- "YouTube daily quota exceeded" is a real quota error: wait until tomorrow. A missing key prints a hint; other errors show their own reason (a 400 or 403 status may mean a bad `YOUTUBE_API_KEY`, or quota while reading a YouTube link).
- Needs `yt-dlp`, and ffmpeg at `/opt/homebrew/bin/ffmpeg` (hardcoded).
- Keys: Spotify links need `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` and `YOUTUBE_API_KEY`. YouTube links (including the song-name route) need `YOUTUBE_API_KEY`. XML needs none.
- Missing keys go in `~/.config/spoti3/config.env`, or `.spoti3.env` in the current or a parent folder. Ask the user to add them there; never open or print these files, or ask for keys in chat.
- Without Spotify keys, offer the song-name route for a few tracks. A "skipping Spotify metadata lookup" warning on YouTube links is harmless.
- A sandbox needs network access and write access to the download folder and `~/.cache/spoti3` (or set `XDG_CACHE_HOME` to a writable folder). An `EPERM` on the cache is this.
- "Failed to download image" leaves the track without its cover yet still counts as success, so mention it. Behind a sandbox proxy, rerun with `NODE_USE_ENV_PROXY=1` to add it.
- Some Spotify-made playlists are unavailable through the API.

## Related commands

- `spoti3 covers --dry-run <paths>`, then without `--dry-run`: replace or add cover art on MP3s (exit 1 if any file fails or Apple rate limits).
- `spoti3 latinize --dry-run <dir>`, then without: Greek to Latin in file names and tags (changes files).
- `spoti3 import "<url>"`: save a Spotify or YouTube track list to `./playlists` (or `PLAYLISTS_DIR`), no audio; `--force` overwrites a saved list.
