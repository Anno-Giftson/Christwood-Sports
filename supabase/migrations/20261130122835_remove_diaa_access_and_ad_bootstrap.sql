-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

drop policy if exists "ADs can view all physicals" on storage.objects;
drop policy if exists "Authenticated users can upload physicals" on storage.objects;
drop policy if exists "Authenticated users can view physicals" on storage.objects;
drop policy if exists "Students can upload own physicals" on storage.objects;
drop policy if exists "Students can view own physicals" on storage.objects;
drop function if exists public.claim_ad_role(text, text);
