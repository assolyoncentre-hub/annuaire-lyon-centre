-- [module billet] Migration « billet_fonctions_admin » : back-office, étape 1 (la billetterie elle-même).
-- Réservé aux administrateurs de l'annuaire et aux gestionnaires (billet.gestionnaires) ; un gestionnaire limité à
-- certaines billetteries ne voit et ne modifie qu'elles, et ne peut pas en créer.

-- Peut gérer cette billetterie (p_billetterie vide : toutes, c'est-à-dire créer) ?
create or replace function billet.peut_gerer(p_billetterie uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (
    select 1 from billet.gestionnaires g
    where g.email = lower(auth.jwt() ->> 'email')
      and (g.billetterie_id is null or g.billetterie_id = p_billetterie)
      and not exists (select 1 from public.comptes_desactives d where lower(d.email) = g.email)
  );
$$;
revoke all on function billet.peut_gerer(uuid) from public, anon, authenticated;

-- Fiche complète d'une billetterie pour le back-office
create or replace function billet.fiche(b billet.billetteries)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(b) || jsonb_build_object(
    'billets', (select count(*) from billet.participants p join billet.commandes c on c.id = p.commande_id
                where c.billetterie_id = b.id and p.etat in ('valide', 'hors_ligne')),
    'commandes', (select count(*) from billet.commandes c where c.billetterie_id = b.id));
$$;
revoke all on function billet.fiche(billet.billetteries) from public, anon, authenticated;

-- Liste des billetteries que je gère, les plus récentes d'abord
create or replace function public.billet_admin_liste()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.billet_mon_droit() is null then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(billet.fiche(b) order by b.debut desc nulls first, b.cree_le desc)
                   from billet.billetteries b where billet.peut_gerer(b.id)), '[]'::jsonb);
end $$;

create or replace function public.billet_admin_lire(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b billet.billetteries;
begin
  if not billet.peut_gerer(p_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select * into b from billet.billetteries where id = p_id;
  if not found then raise exception 'Billetterie introuvable.' using errcode = 'P0002'; end if;
  return billet.fiche(b);
end $$;

-- Création (p_id vide) ou modification. p : champs à enregistrer ; une clé absente garde la valeur actuelle.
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
    message_remerciement = case when p ? 'message_remerciement' then nullif(btrim(p->>'message_remerciement'), '') else message_remerciement end,
    don_propose = case when p ? 'don_propose' then (p->>'don_propose')::boolean else don_propose end,
    don_suggere_centimes = case when p ? 'don_suggere_centimes' then (p->>'don_suggere_centimes')::integer else don_suggere_centimes end,
    etat = case when p ? 'etat' then p->>'etat' else etat end,
    modifie_le = now()
  where id = b.id returning * into b;
  return billet.fiche(b);
exception
  when unique_violation then raise exception 'Cette adresse est déjà prise par une autre billetterie.' using errcode = '23505';
end $$;

-- Suppression : seulement une billetterie sans aucune commande (sinon, l'archiver)
create or replace function public.billet_admin_supprimer(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not billet.peut_gerer(p_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if exists (select 1 from billet.commandes where billetterie_id = p_id) then
    raise exception 'Cette billetterie a des commandes : archivez-la plutôt.' using errcode = '23503';
  end if;
  delete from billet.billetteries where id = p_id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['billet_admin_liste()', 'billet_admin_lire(uuid)', 'billet_admin_enregistrer(uuid, jsonb)', 'billet_admin_supprimer(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
