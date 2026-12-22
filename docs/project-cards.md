# Project cards

In the project menu (Open, Temporary, Recent, Shared, not on this computer) each project card shows its [glow](window.md) colors in the background only: a faint gradient of all the project's tones across the whole card, drifting slowly.

- Badge: the same `ProjectBadge` as in the title bar (`app/client/ProjectBadge.tsx`), one character on a gradient of all the project's tones.
- Cards have a small gap between them. Font, size and weight are the menu's own.
- Shared projects get the cloud icon ([sync](sync/projects.md)); the name keeps its normal color. Every card reserves the icon's width, so names start at the same x position.
- A project with [its own colors](project-colors.md) shows those.
- Follows the Glow settings: tones, hue spread, motion off, glow disabled. Pure CSS; still for reduced motion.
