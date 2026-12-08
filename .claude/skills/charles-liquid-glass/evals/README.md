# Evals

Run them from the repository root, in a terminal signed in to Claude Code:

```bash
node scripts/eval.mjs charles-liquid-glass --with-drops            # the trigger cases
node scripts/eval.mjs charles-liquid-glass outcomes --with-drops   # the sign-up card page, against a run without the skill
```

- `trigger-hero-lens`, `trigger-rainbow-edge`: people asking for glass on their landing page in their own words.
- `no-trigger-swiftui`: Liquid Glass on a native SwiftUI tab bar, which is Apple's own API, not a web page.
- `outcome-signup-card`: a swim school's hero with a live sign-up form, and a request for clear crystal behind the
  card. What a good answer does is in its `graders/`, never in the prompt or the skill's references. The page points
  at a `photo.jpg` that isn't there on purpose: the answer is a choice of look, not a render.

Not run yet: written on 2 Dec 2026 with the skill.
