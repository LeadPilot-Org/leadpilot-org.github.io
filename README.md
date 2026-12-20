# LeadPilot

A multi-tenant lead-management workspace for businesses that need to track opportunities, follow-ups, and customer activity.

## Live application
- Dashboard: https://mohamedadham99.github.io/LeadPilot/
- Authentication: https://mohamedadham99.github.io/LeadPilot/auth.html
- Backend: Supabase (Postgres, Auth, and Row Level Security).

## Current functionality
- Google OAuth and email/password authentication.
- Persistent Supabase sessions and sign-out.
- First-time workspace onboarding.
- Workspace-scoped lead create, read, update, and delete.
- Lead search and filters by priority and stage.
- CSV import/export for leads.
- Workspace-scoped activity logging and recent activity display.
- Follow-up task creation, completion, and owner/admin deletion.
- Workspace selector for users belonging to multiple organizations.
- Transparent rule-based priority score (not an AI prediction).
- Human-reviewed WhatsApp/email draft templates. The app does not send messages.

## Data and security model
Supabase tables: `profiles`, `organizations`, `memberships`, `pipelines`, `leads`, `activities`, and `tasks`.

All public application tables have Row Level Security enabled. Browser requests use the Supabase publishable key and the signed-in user's session. The UI scopes queries to the selected workspace; Postgres RLS is the actual authorization boundary. Never put a service-role or secret key in browser code.

New Auth users receive a profile row automatically. Mutable tables maintain `updated_at` automatically. Organization creation is exposed through an invoker RPC that calls a restricted function in the non-exposed `private` schema.

## Local development
The static site uses browser-native ES modules and Supabase JS v2 from a pinned ESM CDN URL. Serve the repository root over HTTP (for example, VS Code Live Server) and open `index.html`. GitHub Pages hosts the same static files.

## CSV format
Required column: `name` (also accepts `full_name`). Optional: `company,email,phone,value,currency,stage,interest,last,next,notes`.

## Limitations / production checklist
- Email delivery/confirmation depends on Supabase Auth SMTP configuration.
- Verify Google OAuth, email confirmation, password recovery, and logout in a clean browser profile.
- Automated browser-level CRUD and cross-tenant RLS tests are still required; a successful UI load is not a complete security test.
- Team invitations, membership administration, granular manager/member permissions, and billing are not yet implemented.
- Follow-up tasks support create, list, complete, and owner/admin delete; assignment and reminder delivery are not yet implemented.
- Configure backups, monitoring, CAPTCHA/rate limits, retention/deletion procedures, privacy terms, and a production security review before onboarding real customers.
- Do not store highly sensitive personal data in the MVP.

## Product validation
Validate with businesses across sectors. Interview 10 businesses, recruit 3 pilot users, and look for repeat weekly use before investing in integrations or pricing assumptions.
