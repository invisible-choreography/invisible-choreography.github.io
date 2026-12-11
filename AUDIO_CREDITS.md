# Prototype 14 — Audio sources and credits

The project uses the three field recordings supplied by Paridhi for this update. Their original Freesound pages were opened and checked on December 9, 2026. Each page explicitly identifies the recording as **Creative Commons 0 (CC0)**. The working project contains compressed derivatives, with local paths, rather than remote audio hotlinks.

| Packaged file | Recording and author | Original source | License |
| --- | --- | --- | --- |
| assets/audio/nyc-sidewalk.mp3 | NYC Ambience — purpleaux | https://freesound.org/people/purpleaux/sounds/697390/ | CC0 1.0 |
| assets/audio/nyc-w41-street.mp3 | New York City W 41 St. at 8th Ave NYC 06:2024 — eyesplice | https://freesound.org/people/eyesplice/sounds/759088/ | CC0 1.0 |
| assets/audio/subway-platform.mp3 | Subway platform — timothyd4y | https://freesound.org/people/timothyd4y/sounds/468914/ | CC0 1.0 |

License: https://creativecommons.org/publicdomain/zero/1.0/

## Location accuracy

- purpleaux identifies the first recording as a busy New York sidewalk, without identifying East 31st Street.
- eyesplice identifies the second recording as West 41st Street at Eighth Avenue. It supplies NYC atmosphere for the final street stage, but it is **not a field recording of Union Square or East 13th Street**.
- timothyd4y describes waiting on a subway platform, with distant voices and trains on other tracks. The page does **not identify the station as 33rd Street or Union Square**.
- No recording made inside the moving downtown 6 carriage was supplied. Stage 3 uses the platform source at a quieter level with a low-pass filter as a general transit ambience. It is not presented as an authentic on-board 6-train recording.

## Derivatives made for the prototype

All three recordings remain stereo. A 1.5-second circular overlap blends each recording's tail with its head to soften the loop seam. Files are encoded as 128-kbps MP3 at 44.1 kHz. The W41 source is reduced by 4.5 dB to moderate its louder horns; the other sources retain their original gain before the application's ambient level control. No speech, announcements, footsteps or engine sounds were synthesized.

The three MP3s total **2,705,577 bytes**. The original supplied 24-bit WAVs total **51,345,914 bytes** and remain available in the original uploads; they are not required for runtime. Exact file hashes, processing and metadata are in assets/audio/audio-manifest.json.

Credit is retained here as provenance even though CC0 does not require attribution. This audio record does not change or certify the licenses of the pre-existing 3D models.
