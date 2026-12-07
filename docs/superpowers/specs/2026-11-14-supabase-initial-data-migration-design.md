# Supabase initial data migration

## Intent

Bootstrap the Supabase schema and preserve episode progress already stored in
the current browser when this installation is first used. The application has
no authentication; profiles and progress are shared through the configured
Supabase project.

## Goals

- Track the existing database schema as a repeatable, versioned Supabase
  migration.
- When there are no profiles, create a default profile and associate the
  browser's legacy `nebula-episode-progress` records with it.
- Keep migration/import safe to retry and avoid duplicating progress rows.
- Add unit tests for bootstrap, localStorage import, and Supabase connection
  handling, then verify the configured project with a real read-only request.

## Non-goals and constraints

- Do not add authentication or change the current shared-access policies.
- Do not move browser-only localStorage data into a server-side seed; the
  browser must perform the import because only it can read that data.
- Do not print or commit environment values. Applying database DDL requires
  authorized Supabase CLI or database access; the publishable key alone is
  only for client requests.
- If profiles already exist, preserve the current profile-selection flow and
  import legacy progress only after a profile is selected.

## Approaches

1. **Versioned SQL migration plus client-side import (recommended):** keep the
   schema in Supabase migration history and create/import the initial profile
   in the app. This is repeatable and can migrate browser-local data.
2. **Manual SQL execution in the Supabase dashboard:** simpler once, but it
   does not provide a repeatable migration history; browser import is still
   required.

The selected approach is the versioned migration with client-side import.

## Implementation outline

- Add an initial migration based on the existing `supabase/schema.sql` and
  document how to apply the migration.
- Update profile bootstrap so an empty profiles table creates one default
  profile, while concurrent/retried initialization recovers by loading the
  profile that was created first.
- Keep merging local and remote episode progress by its existing
  `profile_id,anime_id,episode` key; only consider the legacy import complete
  after the remote operation succeeds.
- Persist subsequent progress changes in the active profile's browser cache so
  failed/offline remote writes remain recoverable after a reload.
- Extract the bootstrap/import behavior into testable utilities and add
  focused unit tests with mocked Supabase responses and browser storage.
- Apply the migration if Supabase CLI/database authorization is available,
  test a real read-only request, and run the focused tests and production
  build. Report clearly if authorization prevents applying the migration.

## Acceptance criteria

- Applying the versioned migration creates the schema/policies currently
  defined by `supabase/schema.sql`.
- An empty database produces one default profile and imports valid legacy
  progress exactly once; malformed local data is ignored using existing
  validation rules.
- Existing profiles do not trigger creation of another default profile.
- Failed remote reads/writes do not mark legacy import complete.
- Unit tests cover success, retries, and Supabase errors; a real connection
  check succeeds against the configured project after the schema is applied.
