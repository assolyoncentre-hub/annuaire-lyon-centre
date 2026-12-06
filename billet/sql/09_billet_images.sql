-- [module billet] Migration « billet_images » : photos de bannière et de vignette déposées depuis le back-office.
-- Espace de stockage public « billet-images » (lecture par tous, comme une adresse d'image) ; chaque fichier est rangé
-- dans le dossier de sa billetterie (« <id de la billetterie>/banniere-….jpg ») et seuls ceux qui gèrent cette
-- billetterie (billet.peut_gerer) peuvent y déposer, remplacer ou supprimer un fichier. L'adresse publique du fichier
-- est ensuite enregistrée dans billetteries.banniere_url / vignette_url, comme une adresse saisie à la main.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('billet-images', 'billet-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Le fichier p_nom (« <id>/… ») est-il dans le dossier d'une billetterie que je gère ?
create or replace function public.billet_image_autorisee(p_nom text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_dossier text := split_part(coalesce(p_nom, ''), '/', 1);
begin
  if v_dossier !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return exists (select 1 from billet.billetteries b where b.id = v_dossier::uuid) and billet.peut_gerer(v_dossier::uuid);
end $$;
revoke all on function public.billet_image_autorisee(text) from public, anon;
grant execute on function public.billet_image_autorisee(text) to authenticated;

create policy "billet_images_deposer" on storage.objects for insert to authenticated
  with check (bucket_id = 'billet-images' and public.billet_image_autorisee(name));
create policy "billet_images_remplacer" on storage.objects for update to authenticated
  using (bucket_id = 'billet-images' and public.billet_image_autorisee(name))
  with check (bucket_id = 'billet-images' and public.billet_image_autorisee(name));
create policy "billet_images_supprimer" on storage.objects for delete to authenticated
  using (bucket_id = 'billet-images' and public.billet_image_autorisee(name));
