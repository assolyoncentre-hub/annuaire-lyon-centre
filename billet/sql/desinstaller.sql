-- [module billet] Retrait complet de la billetterie de la paroisse de la base, à appliquer comme une migration
-- nommée « billet_desinstaller ». IRRÉVERSIBLE : toutes les billetteries, commandes et billets sont effacés.
-- L'annuaire (tables publiques, acces, entraide, billetteries HelloAsso) n'est pas touché.
-- Photos et vidéos (billet_images, billet_banniere_video) : règles d'accès retirées ici ; les espaces de stockage
-- « billet-images » et « billet-videos » se vident puis se suppriment dans Supabase (Storage), la base refusant
-- d'effacer les fichiers directement.
drop policy if exists "billet_images_deposer" on storage.objects;
drop policy if exists "billet_images_remplacer" on storage.objects;
drop policy if exists "billet_images_supprimer" on storage.objects;
drop policy if exists "billet_videos_deposer" on storage.objects;
drop policy if exists "billet_videos_remplacer" on storage.objects;
drop policy if exists "billet_videos_supprimer" on storage.objects;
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
