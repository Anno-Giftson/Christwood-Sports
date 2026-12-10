-- Adds the read-only school nurse role to staff profiles.

ALTER TABLE public.csw_profiles DROP CONSTRAINT IF EXISTS csw_profiles_role_check;
ALTER TABLE public.csw_profiles
  ADD CONSTRAINT csw_profiles_role_check
  CHECK (role IN ('AD', 'COACH', 'NURSE', 'STUDENT'));
