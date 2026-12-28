# Changelog

## 1.1.3

Fixes the map not resizing after the card is removed and re-added to a dashboard.

### Fixed
- **Map ignoring size changes after re-attach.** When Home Assistant removed the card from the page and put it back, the map stopped following changes to its container size. The map now starts watching its size again when the card is reconnected.

## 1.1.2

Layout and touch fixes for the map controls and the details panel.

### Fixed
- **Double tooltips on touch screens.** The hover tooltip is no longer shown on devices without a mouse, so a tap shows only the details panel. Tapping a fire also clears any tooltip still on the map.
- **Top-right controls overlapping.** The basemap dropdown and the "Panel on map" toggle are now stacked in one column, so they no longer collide with each other or with the zoom buttons.
- **Zoom buttons over the dropdown.** The zoom control moved from the top right to the bottom left.
- **Details panel covering the phone screen.** With "Panel on map" on, a narrow screen (under 600 px wide) now shows the panel as a full-width sheet along the bottom, capped at 35% of the map height.

### Changed
- The card's internal version is now a release number (1.1.2) instead of `v42`.
- Documentation updated for the new hover, control and narrow-screen behaviour.
