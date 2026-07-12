# v0.1.2 — Initial public release

Stable Diffusion WebUI Live Preview Popout displays the current generation's live preview in a dedicated browser window.

## Highlights

- Live-preview image, progress, ETA, generation status, and connection status
- AUTOMATIC1111, Forge, and reForge compatibility paths
- Chrome, Edge, and Firefox support
- JavaScript-only implementation with no external dependencies
- Passive observation of existing progress requests; no independent polling
- Per-tab isolation using `BroadcastChannel`
- Last preview retained after generation completes
- Popup reuse and recovery after WebUI reloads
- Automatic full-state resynchronization when a hidden or minimized popout is restored
- Last valid ETA and progress retained across incomplete resynchronization responses

## Installation

Use **Extensions → Install from URL** and enter:

```text
https://github.com/watayuki288/sd-webui-live-preview-popout.git
```

Then restart or reload the WebUI and click **Live Preview ↗**.

## Known limitation

The extension can display only progress observed by the parent WebUI tab. Generations started from another browser, device, or inactive WebUI tab may not be visible.
