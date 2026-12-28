# Jeb

Jeb (جیب) means pocket. One Chrome extension with your own tools: ad blocker, screenshots, colour picker, text from pictures, screen recording, element details and a CSS ruler. Nothing is uploaded and nothing is counted.

## Download

1. Download **[Jeb-Chrome.zip](https://github.com/mxbilal/jeb/releases/latest/download/Jeb-Chrome.zip)** and unzip it. You get a folder called `Jeb`. Keep it somewhere it can stay, because Chrome loads Jeb from there.
2. Open `chrome://extensions`
3. Switch on **Developer mode** (top right) and leave it on
4. Press **Load unpacked** and choose the `Jeb` folder
5. Press the puzzle icon in Chrome's toolbar and pin Jeb

The steps are the same on Windows and Mac. To update, replace the files in the folder with the new ones, then press the round arrow on Jeb's card.

## Build it yourself

Run `npm install` and `npm run build`, then load the `dist` folder in the same way.

After any change: run `npm run build`, then press the round arrow on Jeb's card at `chrome://extensions`.

Shortcuts: Alt+Shift+J opens Jeb, S selects an area, F takes the full page, T reads text. Change them at `chrome://extensions/shortcuts`. The CSS ruler has no key at first (Chrome allows four); give it one on that page. If another extension already uses a key, Chrome leaves Jeb's empty, so check that page once.

## CSS ruler

For checking a page against a design. Press **CSS ruler** in Jeb; press it again or Esc to close.

- **Hover** an element: its size, padding (green) and margin (amber), each side with its number
- **Click** to select it, then **hover another**: the distances between the two, in red
- **Arrow up** selects the parent, **arrow down** goes back
- **Drag** on the page to measure any area
- With an element selected: **Copy CSS**, **Copy details** (for an issue or a chat), **Picture** (just that element)

While the ruler is on, clicks do not reach the page, so links and buttons do nothing.

## What Jeb may do, and why

| Permission | Why |
|---|---|
| Block content on any page | Gives Chrome the block list. Chrome does the blocking; Jeb does not see your requests |
| The open page, only when you click Jeb | Screenshots, selecting, the ruler |
| Storage | Remembers switches, colours and the last five pictures on this computer |
| All sites, **only if you switch on "Hide empty ad boxes"** | Removes the empty space ads leave. Off at first, and you can take it back with the same switch |

Jeb's pages carry a rule (`connect-src 'self'`) that makes Chrome itself refuse uploads.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Makes `dist` |
| `npm run lists` | Downloads fresh ad lists. Do this about once a month, then build |
| `npm test` | Logic tests |
| `npm run test:browser` | Tries everything in a throwaway browser. Put `JEB_CHROME=1` in front to use real Chrome. It builds into `.test-build`, so the `dist` your Chrome has loaded is not touched |
| `node scripts/reading-report.ts` | Measures how well English and Urdu are read |

## Where things are

Each tool has its own folder in `src/tools`. To add one: make a folder, add a button in `src/popup/popup.html`, and if it works on the page add its name to `Tool` in `src/messages.ts` and one line in `runTool` in `src/background.ts`.

The name is one line in `src/manifest.ts`.

## Limits

- **YouTube video ads** are not handled. They need special code that changes often.
- Pop-up windows opened by ads are not closed.
- **Urdu**: plain type (Naskh) reads about 97 to 100% of words in our samples. **Nastaliq gets about half the words wrong.**
- Chrome's own pages and the Web Store allow only "Visible" and the colour picker.
- Inside an embedded frame, "Element" picks the whole frame.
- Full page stops after 40 screens.

Licences of the lists and libraries are in `NOTICE.md`.
