# LeadPilot backend foundation

## Supabase project
- Project: LeadPilot
- Region: eu-central-1 (Frankfurt)
- Project ref: krtdhchiiqfbgewruksm
- API URL: https://krtdhchiiqfbgewruksm.supabase.co

## Applied database migration
Migration: `20261220094750_leadpilot_saas_foundation`

Tables:
- `profiles`: user profile data
- `organizations`: business workspaces
- `memberships`: owner/admin/manager/member membership
- `pipelines`: per-organization pipelines
- `leads`: shared lead records
- `activities`: lead activity history
- `tasks`: follow-up tasks

All seven public tables have Row Level Security enabled. Client grants are revoked from `anon`; authenticated access is restricted by policies that check organization membership. Organization creation is provided by an authenticated RPC that creates the organization, owner membership, and default pipeline in one transaction.

## Frontend configuration
Copy `.env.example` to `.env.local` after the frontend is migrated to Vite. Obtain the publishable key from Supabase Project Settings → API Keys. Only the publishable key belongs in browser code. Never expose a secret/service-role key.

## Current status and known gaps
- Supabase project is active and healthy.
- Database migration applied and schema introspected successfully.
- TypeScript database types generated from the live schema.
- Security advisor reports one warning: the organization-creation RPC is an intentionally callable SECURITY DEFINER function in the public schema. It pins an empty search_path, requires auth.uid(), validates inputs, and grants execute only to authenticated. Review this before production; preferred hardening is moving privileged creation behind a narrowly authenticated Edge Function or otherwise keeping privileged functions outside exposed schemas.
- No user accounts or organizations have been seeded.
- The existing GitHub Pages frontend still uses browser localStorage and is not yet connected to this backend.
- Membership invitation/management endpoints, email confirmation configuration, automated RLS tests, rate limits, audit/retention controls, and production security review remain outstanding.

Do not store real customer data until those remaining controls are implemented and tested.

## Suggested next milestone
Migrate the static UI to Vite + TypeScript, add pinned `@supabase/supabase-js`, implement sign-up/sign-in/sign-out and workspace onboarding, then replace localStorage lead CRUD with typed Supabase queries. Preserve the existing product flow while adding organization context to every query.
