-- [module billet] Retrait complet de la billetterie de la paroisse de la base, à appliquer comme une migration
-- nommée « billet_desinstaller ». IRRÉVERSIBLE : toutes les billetteries, commandes et billets sont effacés.
-- L'annuaire (tables publiques, acces, entraide, billetteries HelloAsso) n'est pas touché.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'billet\_%'
  loop
    execute 'drop function ' || f.sig;
  end loop;
end $$;
drop schema if exists billet cascade;
