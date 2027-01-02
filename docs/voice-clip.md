# Record the voice clip

The listen button plays one dry voice clip in the bare room and in the treated room.
"Dry" means recorded with almost no echo, because the app adds the echo.
Any echo in the recording is heard in both rooms and makes the difference smaller.

| | |
|---|---|
| File | `public/voice/voice.wav` |
| Format | WAV, 16-bit, 48,000 Hz, one channel |
| Length | 8 to 12 seconds (the app cuts anything after 30 seconds) |
| Size | About 1 MB |

## Read this

Speak clearly at a normal classroom pace.
Leave a full second of silence at each slash, because the echo is easiest to hear in the gaps.

> Good morning, everyone. / Please open your books to page nine. / Ready? / Who can read the first sentence?

## Record it on an iPhone

1. In Settings, open Apps, then Voice Memos, and set Audio Quality to Compressed.
2. Pick the softest, quietest room you have: a closet full of clothes is best, and a bedroom with the curtains closed is next.
3. Turn off fans and air conditioning.
4. Hold the phone about 15 cm (6 inches) from your mouth, a little to one side, so that breath does not hit it.
5. Record two seconds of silence, then the text, then two seconds of silence. Do a few takes and keep the best.
6. Trim the silence to about a fifth of a second at each end.
7. Send the recording to your Mac with AirDrop. It arrives in Downloads as an `.m4a` file.

## Add it to the app

Rename the recording to `voice.m4a`, then run this in the project folder:

```bash
afconvert -f WAVE -d LEI16@48000 -c 1 --mix ~/Downloads/voice.m4a public/voice/voice.wav
```

Reload the page.
The note about a missing clip, or about a computer voice, goes away.
Then commit `public/voice/voice.wav`, because the public site needs it too.

The volume of the recording does not matter, because the app sets one volume for both rooms.

## Test before you have a recording

This makes a computer voice for local testing only.
Git ignores it, because the license for publishing that voice is unclear.

```bash
mkdir -p public/voice && say -o public/voice/stand-in.wav --data-format=LEI16@48000 "Good morning, everyone. [[slnc 700]] Please open your books to page nine. [[slnc 700]] Ready? [[slnc 700]] Who can read the first sentence?"
```

The app uses `voice.wav` if it exists, then `stand-in.wav`, and labels the computer voice on the screen.
