# Contributing

Bug reports and compatibility fixes are welcome.

When reporting a problem, include:

- WebUI type and version: AUTOMATIC1111, Forge, or reForge
- Browser and version
- Generation mode, such as txt2img or img2img
- Whether WebUI live previews are enabled
- Reproduction steps
- Relevant warnings beginning with `[SD-LPP]`

Do not attach private prompts, generated images, full image Data URLs, API keys, or unrelated browser logs.

Keep changes dependency-free and JavaScript-only. The extension must not add independent progress polling or modify WebUI core files.

Before submitting a change, run:

```text
node --check javascript/live-preview-popout.js
node tests/validate-popup-syntax.cjs
```
