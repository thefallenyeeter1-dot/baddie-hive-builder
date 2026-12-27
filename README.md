# Deepsea Hive Builder with combos

A Bee Swarm Simulator hive builder with all 204 hive combos. Static site: open `index.html` through any web server, or deploy the folder as is (on Vercel, choose the "Other" framework preset with no build command).

## Files

- `combosData.js`: every combo's shape, bees, mutation, bonus and reward. A cell is `[column, row, bee code]`; a lowercase code means the bee must be gifted.
- `combos.js`: finds, draws and places combos, and runs the combos panel.
- `backgrounds.js`: picks the background photo from `assets/backgrounds` for the page and the exported image.
- `main.js`, `drawHive.js`, `particles.js`, `style.css`: the original builder, with small changes.

## Credits

- Original site: [Deepsea Hive Builder](https://github.com/pawselfie/deepsea-hive-builder) by riot, a fork of Dully's fork of Hivemind by t4styl. That repository has no licence file, so ask its author before publishing a public copy.
- Combo list and rewards: [mixante's Hive Combos](https://hive-combos.mixante.workers.dev/).
- Combo shapes: [PcoiDev/hive-builder](https://github.com/PcoiDev/hive-builder) (AGPL-3.0).
