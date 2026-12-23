# Tuner

A clean instrument tuner that runs in the browser and installs on a phone. No ads, no account, no tracking. Sound is analysed on the device and never leaves it.

## Install on iPhone

1. Open the site in Safari.
2. Open the Share menu and choose **Add to Home Screen**.
3. Launch it from the icon and allow the microphone.

After the first visit it also works offline.

## Use

- The string on screen sits below the line when you are flat and above it when you are sharp. The screen turns green within 3 cents.
- Tap the instrument name to change instrument or tuning. "Any instrument" detects every note.
- The nearest string is picked automatically. Tap a string to lock to it, and tap again to unlock.
- **Hear** plays the target note.
- Tap the frequency (440 Hz) to set concert pitch by swiping a dial, and for microphone sensitivity, sharps or flats, B or H note names, transposing instruments and language (English or Polish).

## Develop

Plain HTML, CSS and JavaScript with no build step or dependencies.

```sh
npm start   # http://localhost:8080
npm test
npm run stamp   # after changing any app file, before committing
```

The installed app opens from its offline copy and downloads a new version in the background, which is used from the next launch. That only happens when the version in `sw.js` changes; `npm run stamp` sets it, and a test fails if it is out of date.

Browsers only allow the microphone on `localhost` or over HTTPS, so testing on a phone needs a deployed copy. Any static host works.

| File | Role |
| --- | --- |
| `js/pitch.js` | Pitch detection (McLeod Pitch Method) |
| `js/tracker.js` | Smoothing and the in-tune decision |
| `js/music.js` | Notes, instruments and tunings: add new ones here |
| `js/i18n.js` | English and Polish text |
| `js/audio.js` | Microphone and reference tone |
| `js/field.js` | The string animation |
| `sw.js` | Offline copy: add new files to its list, then stamp |

The fonts are Bodoni Moda and Familjen Grotesk. Their licences are in `fonts/`.
