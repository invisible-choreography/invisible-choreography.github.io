# Prototype 14.3 — Assets and provenance

## Current runtime models

This project uses models supplied by the user in the earlier Invisible
Choreography archives. The NYC street frontage derivatives from `nyc_demo-1.glb`
and `procedural_city_6.glb` remain the main street environments. The original
source inventory and provenance records are retained in `docs/history/`.

`ASSET_MANIFEST_VR14.json` is the authoritative inventory of the current 14.3
package, with relative paths, sizes and SHA-256 hashes. Historical inventories
describe older source files, not necessarily this runtime's filenames or hashes.

## Prototype 14.3 optimization

Twenty-seven derived GLBs reduce geometry, material and texture work. The four
principal commuters use their compact `commuter_*_vr.glb` versions in both
computer and headset views. Their heavy, unused originals are excluded from
this new runtime folder and preserved unchanged in the separate complete 14.2
backup. All necessary runtime files remain included.

The train, route frontages, skyline, vehicles and street props have dedicated
`*_vr.glb` variants selected automatically in immersive WebXR. Recognized Quest
browsers use these assets before entering VR as well. Desktop environment detail
uses the retained original variants. Additional supplied walking people remain
available for desktop crowd settings.

The four main identities, clothing colors, rigs and seven clips per person are
retained. Texture atlases and simpler materials intentionally reduce fine detail.
The train's exact navigation deck is preserved, with simpler surrounding surfaces
and glass without transmission/refraction. Source and reduced static model world
bounds match. Current transformations, counts, hashes and visual comparisons are
in **VR143_ASSET_OPTIMIZATION.md** and `qa/vr143_*` reports.

No new third-party model downloads were added for this update. Offline processing
scripts are included in `tools/offline-vr143/`; they are development tools, not
runtime dependencies.

## Earlier supplied character derivatives

`walking_man_inplace.glb` corrects the supplied walking man's looping root motion.
`walking_woman.glb` and `casual_walker.glb` derive from supplied animated people
in earlier Archive uploads. Their original processing evidence remains in the
complete 14.2 backup. The three are used for optional desktop background crowds;
VR reuses the four compact principal model sources.

## Recorded audio

The recorded ambience and its source/CC0 records are in **AUDIO_CREDITS.md**.
The local MP3 derivatives in `assets/audio/` are unchanged in 14.3. No fabricated
announcement or replacement soundtrack was added during this optimization.

## Engine and font

- A-Frame **1.7.1**, official release: https://aframe.io/releases/1.7.1/aframe.min.js
- A-Frame source and MIT license: https://github.com/aframevr/aframe
- The engine license is included at `vendor/AFRAME-LICENSE.txt`.
- Mozilla VR font files are vendored from the official A-Frame distribution:
  https://cdn.aframe.io/fonts/mozillavr.fnt and
  https://cdn.aframe.io/fonts/mozillavr.png.

The engine, font, models, textures and recorded audio use local relative paths.
There is no new runtime model decoder or required engine/font CDN request.

## Source records

The supplied archives did not include complete author/source/license evidence
for every 3D model. The update preserves the available provenance without inventing
creators or certifying missing permissions. Audio license records are separate
from model provenance. Representational landmarks remain representational.

## Development and evidence

Three.js, glTF Transform, Meshoptimizer, Sharp, Khronos glTF Validator, Playwright,
Chromium and IWER were used for processing or testing. Their Node modules and
browser binaries are not included as application dependencies. See the testing
report for the exact software scope and physical-headset limitations.
