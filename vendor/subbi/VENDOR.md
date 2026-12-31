Copied unchanged from https://github.com/asonichero/subbi at 9e6cba8: js/{rng,pain,sub,correction}.js,
js/ui/{pix,avatar,figure,scene,icons,dialogue,sound,spank}.js, css/app.css and fonts/subbi-pixel.otf.
A stand-in for the debug view (sprites, the correction scene) and the correction engine until Linden Hold has its own.
Linden Hold's settings for it (Birchwood's bar) are made in js/engine.js, not here.

Changed here (Linden Hold): `ui/spank.js` takes `aim: { lo, hi, label }` and shades that span of peak distress on the
distress bar, naming it under the bar ("Fair: Firm"); `css/app.css` styles it (`.bar u.aim`, `.aimlab`).

- `ui/spank.js`: `overLabel` (the position button names what's in the room to bend them over) and `otkOnly` (no bent-over position: the garden's and orchard's benches, and the like).

- `ui/scene.js`, `ui/spank.js`: `setting: { floor: 'boards' | 'flags' | 'grass' | 'earth', seat: 'chair' | 'bench' | 'bed', over: 'table' | 'desk' }`, the room it happens in: the floor, what you sit on, and the table or desk in the sofa's place. Unset: Subbi's own sofa on boards.

- `ui/avatar.js`: `arms: 'scrub' | 'reach' | 'fold'` (at work at a counter or on the floor, reaching up to a shelf or a line, and arms folded, idling), from behind or facing you, two frames each.
