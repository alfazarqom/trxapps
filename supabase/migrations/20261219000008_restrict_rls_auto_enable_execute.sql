-- ============================================================================
-- Migration: 20261219000008_restrict_rls_auto_enable_execute.sql
-- Purpose  : Keep the automatic RLS event trigger while removing unnecessary
--            direct RPC execution from API-facing roles.
-- ============================================================================

do $migration$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role';
  end if;
end
$migration$;
