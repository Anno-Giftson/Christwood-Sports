-- Student profiles are created and updated only by ADs (admin-provision-account and
-- AD profile management). Self-service policies let any signed-in account insert a
-- STUDENT profile for itself or change its own grade, including un-archiving itself.
DROP POLICY IF EXISTS "Students create own profile" ON public.csw_profiles;
DROP POLICY IF EXISTS "Students update own profile" ON public.csw_profiles;
