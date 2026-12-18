# Installer screenshots

Six images are 560 × 315 captures of the local app’s LiveProjectionOnly
component with sample content. They use embedded mode with full-screen
styling, brightness 52 and no blur. The installer adds the collaboration
cursors separately. Keep the captures local so builds work offline.

| Image | Slide layout | Background in public/collage |
| --- | --- | --- |
| welcome | Heading and subtitle | collage-img-6.webp |
| bible | Bible, Psalm 23:1 | collage-img-13.webp |
| songs | Full text, Amazing Grace | collage-img-5.webp |
| offline | Bible, Psalm 46:10 | collage-img-4.webp |
| voice | Bible, Genesis 1:1 | collage-img-6.webp |
| stream | Full text over a worship photo | collage-img-7.webp |

The service image isolates the schedule from the homepage recording
at `https://media.cloudofworship.com/open/marketing/landscape-songs-hymns.mp4`.

```sh
ffmpeg -ss 19.3 -i landscape-songs-hymns.mp4 -frames:v 1 -vf 'crop=416:312:1158:384' -quality 96 service.webp
```
