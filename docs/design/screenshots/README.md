# Design screenshots

## Provenance

`after/` was captured from a local production build of this branch:

```bash
cd frontend
npm run build
NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=<placeholder> \
  npx next start --hostname 127.0.0.1 --port 4173
```

The capture script seeds a fake Supabase session in `localStorage` and stubs
`/api/**` with Playwright fixtures (repositories, per-repository failures,
diagnosis history, workspace members, health, onboarding). **The data in these
images is fixture data, not production data.** They verify layout, hierarchy,
density and overflow — not backend behaviour or real customer state.

`before/` is intentionally empty: the "before" screenshots referenced in the
brief were of the deployed product and were not stored in this repository. The
pre-change UI is described in `../EXISTING_UI_AUDIT.md` §4 and can be
reconstructed from `main` @ `23148d3`.

## Coverage

| Route | File prefix | Viewports |
| --- | --- | --- |
| `/app/overview` | `overview-` | 1920×1080, 1440×900, 1280×800, 1024×768, 768×1024, 390×844 |
| `/app/repositories` | `repositories-` | same six |
| `/app/repositories/repo-1` | `repository-detail-` | 1440, 1024, 390 |
| `/app/activity` | `activity-` | 1440, 1024, 390 |
| `/app/investigations` | `investigations-` | 1440, 1024, 390 |
| `/app/diagnoses` | `diagnoses-` | 1440, 1024, 390 |
| `/app/trends` | `trends-` | 1440, 1024, 390 |
| `/app/integrations` | `integrations-` | 1440, 1024, 390 |
| `/app/settings/general` | `settings-general-` | 1440, 1024, 390 |
| `/app/settings/members` | `settings-members-` | 1440, 1024, 390 |
| `/app/settings/security` | `settings-security-` | 1440, 1024, 390 |
| `/app/settings/billing` | `settings-billing-` | 1440, 1024, 390 |

Each capture ran with `colorScheme: dark`, `timezoneId: UTC`, and asserted
`document.scrollWidth <= window.innerWidth` plus zero console/page errors.
