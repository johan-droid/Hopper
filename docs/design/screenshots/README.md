# Design screenshots

## Provenance

Both sets were captured from a local production build of this repository, with
the real Next.js bundle and the real routes — not mockups.

`before/` is the interface **before** the layered-UI transformation: 42 captures
of the routes that existed at that point. It is the pre-change baseline that was
previously missing (it is the capture set that earlier described the shipped UI).

`after/` is the interface **after** the transformation, produced with
`frontend/scripts/capture-design.mjs`:

```bash
cd frontend
npm run build
NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=<placeholder> \
  npx next start --hostname 127.0.0.1 --port 4173

node scripts/capture-design.mjs      # writes after/ and fails on overflow/errors
```

The capture script seeds a fake session in `localStorage` and stubs `**/api/**`
with Playwright fixtures (workspaces, profile, repositories, per-repository
failures, diagnosis history, signature, workspace members, health, onboarding).
**The data in these images is fixture data, not production data.** They verify
layout, hierarchy, density, layering and overflow — not backend behaviour or
real customer state.

The marketing page arms IntersectionObserver reveals on hydration, so the script
scrolls every still-hidden section into view (the same sequence
`e2e/visual.spec.ts` uses) and waits for the demo to reach
`data-demo-state="complete"` before a full-page capture.

## Coverage

| Route | File prefix | Viewports |
| --- | --- | --- |
| `/` | `landing-` | 1440×900, 390×844 |
| `/login` | `login-` | 1440×900, 390×844 |
| `/missing-route` | `not-found-` | 1440×900, 390×844 |
| `/app/overview` | `overview-` | 1920×1080, 1440×900, 1280×800, 1024×768, 768×1024, 390×844 |
| `/app/repositories` | `repositories-` | same six |
| `/app/repositories/repo-1` | `repository-detail-` | 1440, 1024, 390 |
| `/app/activity` | `activity-` | 1440, 1024, 390 |
| `/app/investigations` | `investigations-` | 1440, 1024, 390 |
| `/app/investigations/<signature>` | `signature-` | 1440, 390 |
| `/app/diagnoses` | `diagnoses-` | 1440, 1024, 390 |
| `/app/trends` | `trends-` | 1440, 1024, 390 |
| `/app/integrations` | `integrations-` | 1440, 1024, 390 |
| `/app/settings/general` | `settings-general-` | 1440, 1024, 390 |
| `/app/settings/members` | `settings-members-` | 1440, 1024, 390 |
| `/app/settings/security` | `settings-security-` | 1440, 1024, 390 |
| `/app/settings/billing` | `settings-billing-` | 1440, 1024, 390 |
| command palette / account menu / mobile drawer | `interaction-*` | 1440, 390 |

Each capture ran with `colorScheme: dark`, `timezoneId: UTC`, and asserted
`document.scrollWidth <= window.innerWidth` plus zero console/page errors.

## Results

- 53 captures, **0 horizontal-overflow failures**.
- The only console errors reported were the 404 document request made by the
  not-found page itself, which is the page under test.
- Behaviour (navigation, menus, dialogs, keyboard and reduced motion, filters,
  toasts) is covered separately by `frontend/e2e/*.spec.ts`: 105 passed, 1 skipped.
