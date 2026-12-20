# LeadPilot MVP

A lightweight lead-recovery workspace for small real-estate agencies. The first product hypothesis: teams lose opportunities when enquiries are not revisited consistently.

## Run
Open `index.html` in a modern browser. No build tools, API keys, server, or paid services are required.

## Included
- Responsive overview, lead workspace, follow-up studio, and recovery insights.
- Create and edit leads; search and filter by priority and stage.
- CSV import/export.
- Transparent deterministic priority heuristic (not AI and not a conversion prediction).
- Human-reviewed WhatsApp/email draft templates. Nothing is sent automatically.
- Manual follow-up activity logging.
- Local browser storage.

## CSV
Required column: `name` (also accepts `full_name`). Optional: `company,email,phone,value,currency,stage,interest,last,next,notes`.

## Privacy and limitations
This is a local-only prototype using browser localStorage. It has no authentication, server sync, team access, encryption layer, backup, or production security review. Do not import real customer personal data. Use synthetic data only until a secure backend, access controls, retention/deletion workflows, and appropriate privacy terms are implemented.

The priority score is a transparent heuristic, not an AI prediction. Message templates are drafts only. No outreach is sent.

## Validate before scaling
Interview 10 owner-led agencies. Seek 3 pilot users and weekly repeat usage before building integrations. Ask for an actual paid commitment before treating pricing as validated.

## Free hosting
GitHub Pages can host this static app: enable Pages for the default branch and root folder. The app is public, but each visitor's browser data remains local to their own browser profile.