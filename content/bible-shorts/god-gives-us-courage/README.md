# God Gives Us Courage — Bible lesson Short

A 15-second, 9:16 animated YouTube Short of David & Goliath, made in a warm, classic 2D feature-animation style with original characters and kid-friendly action.

**Key message:** *You are never too small when God is with you!* (1 Samuel 17)

## Files

| File | What it is |
| --- | --- |
| `god-gives-us-courage.mp4` | **Upload this one.** 1080×1920, 30 fps, exactly 15.0s, H.264 + AAC, music and sound effects mixed to about −14 LUFS |
| `cover.jpg` | Thumbnail frame showing the key message |
| `soundtrack.wav` | Music and effects track on its own, for adding a voice-over in CapCut or Premiere |
| `animation.html` | The animation source. Open it in Chrome to preview: click to play or pause, drag the slider to scrub |
| `audio.py` | Builds `soundtrack.wav` (original music and SFX, all synthesised) |
| `render.cjs` | Renders the MP4 frame by frame and adds the soundtrack |
| `fonts/` | Fredoka (SIL OFL) and Luckiest Guy (Apache 2.0), with their licence files |

## Shot list (follows the brief)

| Time | Beat | On screen | Sound |
| --- | --- | --- | --- |
| 0–3s | Goliath shouts | Low-angle close-up, fist raised, screen shake, soldiers cowering behind shields. Bubble: **"WHO'S BRAVE ENOUGH TO FIGHT ME?"** | Timpani, brass stinger, giant roar, ground rumble |
| 3–7s | Little David steps forward | Wide shot. The giant laughs as David walks out with his lamb, looks up bravely and takes a stone from his pouch (it glints). Caption: *"Little David steps forward…"* | Playful pizzicato walk, footsteps, giant's "ho-ho", suspense strings, *ting* |
| 7–11s | David swings! WHOOSH! The stone hits | Hero shot of the sling whirling overhead with **WHOOSH!**. The stone hits his helmet with **BONK!**, dizzy eyes and stars. He topples backwards with a **THUD!**, only his sandals sticking up out of the dust, and the soldiers cheer | Whirl, taiko drums, release *fwip*, bonk and helmet clang, slide whistle, boom, brass |
| 11–15s | David smiles | Golden close-up under rays of light, fist pump, the lamb pops up. Bubble: **"With God, I can be brave!"**, then the key message | Harp glissando, warm choir pad, bell melody |

## Voice-over script (optional)

The video already works without a voice-over: every line is on screen. To add voices, record over `soundtrack.wav` and lower the music by about 6 dB under the speech.

| Time | Who | Line | Direction |
| --- | --- | --- | --- |
| 0.5–2.4s | Goliath | "Who's brave enough to fight me?" | Deep and booming, a show-off villain rather than a scary one |
| 3.3–5.0s | Narrator *(optional)* | "Little David steps forward…" | Warm storyteller, slightly hushed |
| 11.3–12.6s | David | "With God, I can be brave!" | Bright, confident, smiling kid's voice |
| 12.9–14.6s | Narrator | "You are never too small when God is with you!" | Warm and encouraging. Land on "too small" |

## Posting kit

**Title:** God Gives Us Courage 💪 David & Goliath #Shorts

**Description:**
> Little David faced a GIANT — and he wasn't scared, because God was with him! 🙌
> You are never too small when God is with you.
> 📖 1 Samuel 17
> #BibleStory #KidsBibleLesson #DavidAndGoliath #SundaySchool #FaithForKids #Shorts

**Pinned comment:** What's one "giant" you need God's courage for this week? 👇

Keep "Disney" out of the title, description and tags. It is a trademark, and using it can get a video flagged or mislead viewers. "Animated Bible story" says the same thing safely.

## Editing and re-rendering

- **Change the words:** the text lives in `animation.html`. Search for the line you want, e.g. `WHO'S`, `steps forward`, `brave!`, `TOO SMALL`.
- **Re-render:** `python3 audio.py && node render.cjs` (needs Node with Playwright and Chromium, Python 3 with numpy, and ffmpeg). It takes about 3–4 minutes.

## Creative notes

- **Sling, not slingshot.** In 1 Samuel 17:40 David uses a shepherd's sling, which also fits the "David swings!" beat.
- **David** has auburn curls (he is described as "ruddy" in 1 Samuel 16:12). He also has a pet lamb, a nod to his shepherd life and a sidekick children can connect with.
- **Kid-safe action:** the stone bonks his helmet and he falls over with dizzy stars and his feet in the air. No injury is shown.
- **Shorts-safe layout:** all text sits in the upper and middle part of the frame, clear of YouTube's bottom caption area and the buttons on the right.
