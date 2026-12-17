# Cut library (seed data)

33 men's cuts. Source of truth: `packages/core/src/library/cuts.ts` (also emitted to `supabase/seed.sql`). Fit scores run −1 (avoid) … 1 (ideal); this table lists ≥0.7 as "best".

| Cut | Strategies | Best face shapes | Avoid | Hair textures | Head-shape effects | Sides | Top | Maint. | Weeks |
|---|---|---|---|---|---|---|---|---|---|
| **Textured Crop** | camouflage, sharpen, low_maintenance | oval, square, oblong | — | straight, wavy | masks hairline | skin fade (mid) skin (foil)→#0.5→#1→#2 | 1–2″ | 2/5 | 3–4 |
| **Classic French Crop** | camouflage, low_maintenance | oval, oblong, heart | — | straight, wavy | masks hairline | taper (low) #1→#2→#3 | 1–1.75″ | 2/5 | 4–5 |
| **Classic Quiff** | balance, sharpen | oval, round, square | oblong | straight, wavy | adds height (low crown) | taper (mid) #1→#2→#3 | 3–4″ | 3/5 | 3–5 |
| **Modern Pompadour** | balance, sharpen | round, oval, square | oblong | straight, wavy | adds height (low crown) | fade (mid) #0→#1→#2 | 3.5–5″ | 4/5 | 3–4 |
| **Classic Side Part** | sharpen, balance | oval, square, heart | — | straight, wavy | — | taper (low) #1→#2→#3 | 2–3″ | 3/5 | 4–5 |
| **Hard Part Comb Over** | sharpen, balance | oval, round | — | straight, wavy | — | fade (mid) #0→#1→#2 | 2.5–3.5″ | 4/5 | 2–3 |
| **Crew Cut** | low_maintenance, sharpen | oval, square | — | straight, wavy, curly | — | taper (mid) #1→#2→#3 | 0.75–1.5″ | 1/5 | 3–4 |
| **Ivy League** | sharpen, low_maintenance | oval, square | — | straight, wavy | — | taper (low) #2→#3 | 1.25–2″ | 2/5 | 4–5 |
| **Buzz Cut** | low_maintenance, camouflage, sharpen | oval, square | round | straight, wavy, curly, coily | — | taper (low) #1→#2 | 0.25–0.25″ | 1/5 | 2–3 |
| **High & Tight** | low_maintenance, sharpen | square, oval | round, oblong | straight, wavy, curly, coily | — | skin fade (high) skin (foil)→#0→#1 | 0.5–0.75″ | 2/5 | 2–3 |
| **Caesar Cut** | camouflage, low_maintenance | oval, square, oblong | — | wavy, coily, straight, curly | masks hairline | fade (low) #0.5→#1→#2 | 0.5–1″ | 2/5 | 3–4 |
| **Textured Fringe** | soften, camouflage, balance | oblong, oval, diamond | round | straight, wavy | masks hairline | taper (low) #2→#3→#4 | 3–4″ | 3/5 | 4–6 |
| **Textured Slick Back** | sharpen, balance | oval, square | oblong | straight, wavy | — | taper (low) #1→#2→#3 | 4–5″ | 3/5 | 4–6 |
| **Disconnected Undercut** | sharpen, balance | oval, square | oblong | straight, wavy | adds height (low crown) | even clipper #1 | 4–6″ | 3/5 | 3–4 |
| **Faux Hawk** | balance, sharpen | round, oval | oblong | straight, wavy | adds height (low crown) | fade (mid) #0.5→#1→#2 | 2–3″ | 3/5 | 3–4 |
| **Curly Top Taper** | soften, low_maintenance, balance | oval, square, diamond | — | curly, coily | weight at crown/back (flat occiput, low crown); adds height (low crown) | taper (low) #0.5→#1→#2 | 2–3.5″ | 2/5 | 4–6 |
| **Flat Top** | sharpen, balance | oval, round | oblong | coily, curly | weight at crown/back (flat occiput, low crown); adds height (low crown) | skin fade (high) skin (foil)→#0→#1 | 1.5–2.5″ | 4/5 | 2–3 |
| **Afro Taper** | soften, balance, low_maintenance | oval, square, diamond | — | coily, curly | weight at crown/back (flat occiput, low crown); adds height (low crown) | taper (low) #0→#1→#2 | 2–4″ | 2/5 | 3–5 |
| **360 Waves** | sharpen, low_maintenance | oval, square | — | coily, curly | — | taper (low) #0.5→#1 | 0.25–0.5″ | 3/5 | 2–3 |
| **Twists with Taper** | soften, low_maintenance | oval, square, diamond | — | coily | weight at crown/back (flat occiput, low crown); adds height (low crown) | taper (low) #0→#1→#2 | 1.5–3″ | 2/5 | 3–5 |
| **Medium Flow** | soften, balance, camouflage | diamond, oval, oblong | round | wavy, straight | covers ears; weight at crown/back (flat occiput, low crown) | scissor  | 5–7″ | 2/5 | 6–10 |
| **Modern Curtains** | soften, camouflage, balance | oval, diamond, heart | round | straight, wavy | covers ears; masks hairline | scissor  | 4–5″ | 2/5 | 5–7 |
| **Brush Up** | balance, sharpen | oval, round, square | oblong | straight, wavy | adds height (low crown) | taper (mid) #1→#2→#3 | 2–3″ | 3/5 | 3–4 |
| **Classic Scissor Cut** | camouflage, soften | oval, square, diamond | — | straight, wavy | covers ears; weight at crown/back (flat occiput, low crown) | scissor  | 2–3″ | 2/5 | 5–6 |
| **Short Back & Sides** | low_maintenance, sharpen | oval, square | — | straight, wavy | — | taper (mid) #2→#3 | 1.5–2.5″ | 2/5 | 4–5 |
| **Burst Fade Frohawk** | balance, sharpen | round, oval | oblong | curly, coily | adds height (low crown) | skin fade (burst) skin (foil)→#0.5→#1→#2 | 2–4″ | 3/5 | 2–4 |
| **Drop Fade Comb Over** | sharpen, balance | oval, square | — | straight, wavy | — | fade (drop) #0→#1→#2→#3 | 2.5–3.5″ | 3/5 | 3–4 |
| **Modern Mullet** | soften, balance | oval, square | — | wavy, curly, straight | weight at crown/back (flat occiput, low crown) | taper (low) #1→#2→#3 | 2–3″ | 3/5 | 4–6 |
| **Side-Swept Fringe** | camouflage, soften | oval, heart, oblong | — | straight, wavy | masks hairline | taper (low) #2→#3 | 3–4″ | 2/5 | 4–6 |
| **Tousled Medium Cut** | soften, low_maintenance | oval, square, diamond | — | wavy, straight, curly | covers ears; weight at crown/back (flat occiput, low crown) | scissor  | 3–4″ | 2/5 | 5–8 |
| **Clean Shaved Head** | camouflage, low_maintenance | oval, square | round | straight, wavy, curly, coily | — | even clipper skin (foil) | 0–0″ | 1/5 | 0–1 |
| **Short Textured Quiff** | balance, low_maintenance | oval, round, square | oblong | straight, wavy | — | taper (mid) #1→#2→#3 | 2–2.5″ | 2/5 | 3–5 |
| **Wavy Taper** | soften, low_maintenance, balance | oval, square, diamond | — | wavy, curly | weight at crown/back (flat occiput, low crown) | taper (low) #1→#2→#3 | 3–4″ | 2/5 | 4–6 |
