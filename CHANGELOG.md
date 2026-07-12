# Changelog

All notable changes to this project are documented here.

## [0.1.2] - 2026-07-13

### Fixed

- Preserve the last valid progress and ETA values when a resynchronization response temporarily contains `null`.
- Prevent `eta: null` from being normalized to zero during active generation.

### Changed

- Reformatted the injected popout script for maintainability.

## [0.1.1] - 2026-07-12

### Added

- Request a complete state resynchronization when the popout becomes visible, receives focus, or is restored from page cache.
- Debounce repeated recovery events to avoid redundant image Data URL transfers.

## [0.1.0] - 2026-07-12

### Added

- Initial MVP release.
- Separate live-preview window with image, progress, ETA, generation status, and connection status.
- Passive `fetch` and `XMLHttpRequest` progress interception.
- DOM fallback for compatible A1111, Forge, and reForge interfaces.
- Per-tab `BroadcastChannel` communication and heartbeat monitoring.
- Final preview retention, popup reuse, reload recovery, and interrupt/skip tracking.
