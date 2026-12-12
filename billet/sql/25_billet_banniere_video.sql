-- [module billet] Migration « billet_banniere_video » : bannière en vidéo, à la place de la photo.
--   billetteries.banniere_video_url : adresse publique de la vidéo ; si elle est remplie, la page d'achat montre la
--     vidéo (en boucle, sans le son, au format exact de la bannière) au lieu de la photo banniere_url ;
--   espace de stockage public « billet-videos » (MP4 ou WebM, 50 Mo au plus, plafond de l'offre gratuite de Supabase),
--     rangé comme « billet-images » (dossier de la billetterie, dépôt réservé à ceux qui la gèrent : billet_image_autorisee) ;
--   billet_admin_enregistrer et billet_evenement (reprises de la base, un seul ajout : banniere_video_url).
alter table billet.billetteries add column if not exists banniere_video_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('billet-videos', 'billet-videos', true, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "billet_videos_deposer" on storage.objects;
drop policy if exists "billet_videos_remplacer" on storage.objects;
drop policy if exists "billet_videos_supprimer" on storage.objects;
create policy "billet_videos_deposer" on storage.objects for insert to authenticated
  with check (bucket_id = 'billet-videos' and public.billet_image_autorisee(name));
create policy "billet_videos_remplacer" on storage.objects for update to authenticated
  using (bucket_id = 'billet-videos' and public.billet_image_autorisee(name))
  with check (bucket_id = 'billet-videos' and public.billet_image_autorisee(name));
create policy "billet_videos_supprimer" on storage.objects for delete to authenticated
  using (bucket_id = 'billet-videos' and public.billet_image_autorisee(name));

create or replace function public.billet_admin_enregistrer(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b billet.billetteries; moi text := lower(auth.jwt() ->> 'email');
begin
  if not billet.peut_gerer(p_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if p_id is null then
    insert into billet.billetteries (slug, nom, cree_par) values (p->>'slug', p->>'nom', moi) returning * into b;
  else
    select * into b from billet.billetteries where id = p_id for update;
    if not found then raise exception 'Billetterie introuvable.' using errcode = 'P0002'; end if;
  end if;
  update billet.billetteries set
    slug = case when p ? 'slug' then lower(btrim(p->>'slug')) else slug end,
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    type_campagne = case when p ? 'type_campagne' then nullif(btrim(p->>'type_campagne'), '') else type_campagne end,
    presentation = case when p ? 'presentation' then nullif(btrim(p->>'presentation'), '') else presentation end,
    sous_theme = case when p ? 'sous_theme' then nullif(btrim(p->>'sous_theme'), '') else sous_theme end,
    description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
    duree = case when p ? 'duree' then p->>'duree' else duree end,
    debut = case when p ? 'debut' then (p->>'debut')::timestamptz else debut end,
    fin = case when p ? 'fin' then (p->>'fin')::timestamptz else fin end,
    lieu_nom = case when p ? 'lieu_nom' then nullif(btrim(p->>'lieu_nom'), '') else lieu_nom end,
    lieu_adresse = case when p ? 'lieu_adresse' then nullif(btrim(p->>'lieu_adresse'), '') else lieu_adresse end,
    lieu_code_postal = case when p ? 'lieu_code_postal' then nullif(btrim(p->>'lieu_code_postal'), '') else lieu_code_postal end,
    lieu_ville = case when p ? 'lieu_ville' then nullif(btrim(p->>'lieu_ville'), '') else lieu_ville end,
    lieu_pays = case when p ? 'lieu_pays' then nullif(btrim(p->>'lieu_pays'), '') else lieu_pays end,
    jauge = case when p ? 'jauge' then (p->>'jauge')::integer else jauge end,
    places_restantes_affichees = case when p ? 'places_restantes_affichees' then (p->>'places_restantes_affichees')::boolean else places_restantes_affichees end,
    vente_debut = case when p ? 'vente_debut' then (p->>'vente_debut')::timestamptz else vente_debut end,
    vente_fin = case when p ? 'vente_fin' then (p->>'vente_fin')::timestamptz else vente_fin end,
    contact_email = case when p ? 'contact_email' then nullif(lower(btrim(p->>'contact_email')), '') else contact_email end,
    contact_telephone = case when p ? 'contact_telephone' then nullif(btrim(p->>'contact_telephone'), '') else contact_telephone end,
    couleur = case when p ? 'couleur' then nullif(lower(p->>'couleur'), '') else couleur end,
    vignette_url = case when p ? 'vignette_url' then nullif(btrim(p->>'vignette_url'), '') else vignette_url end,
    banniere_url = case when p ? 'banniere_url' then nullif(btrim(p->>'banniere_url'), '') else banniere_url end,
    banniere_video_url = case when p ? 'banniere_video_url' then nullif(btrim(p->>'banniere_video_url'), '') else banniere_video_url end,
    message_remerciement = case when p ? 'message_remerciement' then nullif(btrim(p->>'message_remerciement'), '') else message_remerciement end,
    infos_pratiques = case when p ? 'infos_pratiques' then nullif(btrim(p->>'infos_pratiques'), '') else infos_pratiques end,
    don_propose = case when p ? 'don_propose' then (p->>'don_propose')::boolean else don_propose end,
    don_suggere_centimes = case when p ? 'don_suggere_centimes' then (p->>'don_suggere_centimes')::integer else don_suggere_centimes end,
    etat = case when p ? 'etat' then p->>'etat' else etat end,
    modifie_le = now()
  where id = b.id returning * into b;
  return billet.fiche(b);
exception
  when unique_violation then raise exception 'Cette adresse est déjà prise par une autre billetterie.' using errcode = '23505';
end $$;

create or replace function public.billet_evenement(p_slug text, p_jeton text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', b.slug, 'nom', b.nom, 'type_campagne', b.type_campagne, 'presentation', b.presentation, 'sous_theme', b.sous_theme,
    'description', b.description, 'duree', b.duree, 'debut', b.debut, 'fin', b.fin,
    'lieu', case when b.lieu_nom is null and b.lieu_adresse is null and b.lieu_ville is null then null else jsonb_build_object(
      'nom', b.lieu_nom, 'adresse', b.lieu_adresse, 'code_postal', b.lieu_code_postal, 'ville', b.lieu_ville,
      'pays', b.lieu_pays, 'latitude', b.lieu_latitude, 'longitude', b.lieu_longitude) end,
    'contact_email', b.contact_email, 'contact_telephone', b.contact_telephone,
    'couleur', b.couleur, 'vignette_url', b.vignette_url, 'banniere_url', b.banniere_url, 'banniere_video_url', b.banniere_video_url,
    'don_propose', b.don_propose, 'don_suggere_centimes', b.don_suggere_centimes,
    'vente', billet.etat_vente(b),
    'vente_debut', b.vente_debut, 'vente_fin', b.vente_fin,
    'places_restantes', case when b.places_restantes_affichees and b.jauge is not null then greatest(b.jauge - billet.places_prises(b.id), 0) end,
    'formules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'nom', f.nom, 'description', f.description,
        'complet', coalesce(billet.formule_restants(f.id) = 0, false),
        'restants', case when b.places_restantes_affichees then billet.formule_restants(f.id) end,
        'dates', coalesce((select jsonb_agg(jsonb_build_object('nom', d.nom, 'debut', d.debut, 'fin', d.fin) order by d.debut)
                           from billet.dates d join billet.formules_dates fd on fd.date_id = d.id where fd.formule_id = f.id), '[]'::jsonb)
      ) order by f.ordre, f.nom)
      from billet.formules f where f.billetterie_id = b.id and f.actif
        and exists (select 1 from billet.tarifs t where t.formule_id = f.id and t.actif)), '[]'::jsonb),
    'tarifs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'nom', t.nom, 'description', t.description, 'type', t.type, 'formule_id', t.formule_id,
        'montant_centimes', t.montant_centimes, 'minimum_centimes', t.minimum_centimes,
        'max_par_commande', t.max_par_commande,
        'complet', t.quantite_max is not null and billet.places_prises(b.id, t.id) >= t.quantite_max,
        'restants', case when t.quantite_restante_affichee and t.quantite_max is not null then greatest(t.quantite_max - billet.places_prises(b.id, t.id), 0) end
      ) order by t.ordre, t.nom)
      from billet.tarifs t left join billet.formules f on f.id = t.formule_id
      where t.billetterie_id = b.id and t.actif and coalesce(f.actif, true)), '[]'::jsonb),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'nom', o.nom, 'description', o.description, 'type', o.type, 'prix_centimes', o.prix_centimes,
        'obligatoire', o.obligatoire, 'icone', o.icone,
        'complet', o.quantite_max is not null and billet.options_prises(o.id) >= o.quantite_max,
        'tarif_ids', (select coalesce(jsonb_agg(x.tarif_id), '[]'::jsonb) from billet.options_tarifs x where x.option_id = o.id)
      ) order by o.ordre, o.nom)
      from billet.options o where o.billetterie_id = b.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'intitule', q.intitule, 'type', q.type, 'valeurs', q.valeurs, 'obligatoire', q.obligatoire, 'cible', q.cible,
        'tarif_ids', (select coalesce(jsonb_agg(x.tarif_id), '[]'::jsonb) from billet.questions_tarifs x where x.question_id = q.id),
        'option_ids', (select coalesce(jsonb_agg(x.option_id), '[]'::jsonb) from billet.questions_options x where x.question_id = q.id)
      ) order by q.ordre, q.intitule)
      from billet.questions q where q.billetterie_id = b.id and q.type <> 'fichier'), '[]'::jsonb),
    'codes_promo', exists (select 1 from billet.codes_promo k where k.billetterie_id = b.id)
  )
  from billet.visible(p_slug, p_jeton) b
  where b.id is not null;
$$;
