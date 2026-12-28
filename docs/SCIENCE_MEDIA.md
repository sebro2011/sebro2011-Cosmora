# CosmoVision media credits

The short videos and posters in `public/shorts` were adapted from the original
NASA media linked below. Each H.264 excerpt lasts at most 20 seconds. The clips
are silent and the posters are stills taken from the excerpts. Cosmora supplies
its own explanatory text in three languages. NASA does not endorse Cosmora.

| Clip and original file | Credit | Changes in addition to resizing and re-encoding |
| --- | --- | --- |
| [star](https://science.nasa.gov/wp-content/uploads/2024/05/x1pt7-flare-may-14-2024-crop-banner.mp4) | NASA Solar Dynamics Observatory, 14 May 2024 flare | Cropped |
| [blackhole](https://assets.science.nasa.gov/content/dam/science/cds/svs/a010000/a014600/a014620/1-Orbiting_a_bare_black_hole-HD.mp4) | NASA, Robert Hurt (Caltech/IPAC), produced by Keith Miller and Chelsea Gohd | Cropped |
| [hubble](https://assets.science.nasa.gov/content/dam/science/missions/hubble/videos/Hubble%20Header%20720.mp4) | NASA Hubble Space Telescope mission | Excerpt |
| [moon](https://science.nasa.gov/wp-content/uploads/2023/06/103-moonphases2021.mp4) | NASA Scientific Visualization Studio, 2021 lunar phases and libration | Cropped, starts at 1 second, 1.55× speed |
| [orbit](https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a000500/a000556/a000556.mp4) | NASA Scientific Visualization Studio, Alex Kekesi, Earth at Night (1999) | 1.25× speed |
| [eclipse](https://assets.science.nasa.gov/content/dam/science/psd/lunar-science/2023/09/eclipse_oblique_360p30.mp4) | NASA lunar science, simulated path of the Moon’s shadow | Excerpt |

Before redistributing, review the [NASA media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/)
and any third-party notices on the original pages. Other videos in
CosmoVision remain on their providers’ services.

## Where these files are served from

Every clip and poster above is committed under `public/shorts/` (~8 MB in
total) and served by the app's own origin at `/shorts/<name>.mp4`. Three
consequences, stated so nobody has to rediscover them:

- **They are in the repository, not on a CDN.** A deploy ships them and a clone
  pays for them. Moving them to object storage is a deployment decision, not a
  code one: `ScienceReels.tsx` builds the URL as `/shorts/<id>.mp4`, so an
  environment variable for a media origin is the only change needed.
- **They are not precached.** `npm run check:pwa` asserts the PWA precache holds
  app shell assets only; a visitor on a metered connection should not download
  8 MB of video to read a page.
- **`public/media/nova-ai-ambient.mp4` is not NASA material.** It is the ambient
  workspace background (AI-produced, 320 kB) and is listed here only so the two
  folders are not confused.
