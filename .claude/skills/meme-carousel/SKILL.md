---
name: meme-carousel
description: Make a funny, shareable Cloud of Worship social carousel (GIF meme slides plus a closing poster) and deliver it as an ordered zip. Use whenever the user asks for carousel content, a meme carousel, a relatable or "viral" post, or social slides for Christmas, Easter, a new year service, a launch or any church moment, or says "/meme-carousel <theme>".
---

# Meme carousel

Two stages. Stage 1 is a conversation about the idea. Once the user says go, run stage 2 to the end without further questions and hand over a zip.

Read `design-system/brand-guidelines.md` first. No em dashes. Keep copy short.

## Stage 1: story and ideas first (the only time to ask)

Always settle the story before anything else. No GIF or photo hunting, downloads or building until the user has agreed it: memes are chosen to fit the story, and hunting early wastes work and pulls the talk away from the idea.

1. Offer about 5 concepts people see themselves in and would send to a church group chat (overheard quotes, POV, "which volunteer are you", bingo). Recommend one. Fun beats advertising; nobody can promise viral.
2. Tell the recommended one as a story: title hook, 5 to 7 beats that build, a "tag someone" slide, then an ending that pays off the title ("They saw Christmas. You saw everything."), not just an advert. Refine it with the user for as long as they like.

## Once the story is agreed: one go-ahead

1. Do the homework so one "yes" covers everything:
   - Find each GIF on giphy.com in the browser and look at it. Well-known reaction memes, never stock photos, for these slides.
   - Find one Pexels photo for the poster: one person, expressive, plain background, room at the top right for the note. Not "hands raised in worship" stock.
   - Get sizes with `curl -sI` (GIF URL: `https://media.giphy.com/media/<id>/giphy.gif`).
2. Ask once, showing: each slide's text and meme, the poster lines, and every file to download with source and size. Mention once that meme faces belong to other people, so a brand page carries some rights risk. Then wait.

Take edits (swap, cut or reword slides) and re-confirm only if new files are needed.

## Stage 2: build (no more questions)

1. Work folder: `design-system/carousels/<slug>/`. Download into a new empty scratchpad folder, then copy in as `1.gif`, `2.gif`, ... and `photo.jpg`.
2. Write `carousel.json` there (see `example.json` next to this file).
3. Run `python3 .claude/skills/meme-carousel/scripts/build.py design-system/carousels/<slug>` (needs Chrome, ffmpeg, Pillow, numpy).
4. Open `check.png` (frames of every slide) and the poster, and fix before sending:
   - text clipped or tiny, a meme's own caption or face cut off (set `"anchor"`: `left`, `center`, `right`)
   - a half-cut watermark
   - poster head cropped (`photo_focus`, 0 top to 1 bottom), or the note touching the face or button
5. Send the zip. Say the order, which files are videos, and give a caption that asks people to reply or tag. Don't post or commit.

## Look (learned from feedback, keep unless asked)

- 1080x1350. Meme slides: dark stage, Geist only, big text, 6s MP4 (Instagram carousels take no GIFs).
- No logo or product mention until the closing poster.
- Poster: light lavender background (full purple was too much), heavy/thin condensed headline, one photo in the lined purple duotone, cream note pinned to the photo's top right corner, night pill "Get started for free".
- Only claim what is true and free: don't promise Teams features. The poster person is a stock model, never a "user".
