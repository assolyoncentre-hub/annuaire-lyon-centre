-- [module billet] Migration « billet_fonctions_lecture » : droit sur la billetterie et page publique d'un événement.

-- Places prises : billets valides ou saisis à la main, et billets en attente dont la réservation court encore.
-- p_tarif vide : toute la billetterie (jauge).
create or replace function billet.places_prises(p_billetterie uuid, p_tarif uuid default null)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from billet.participants p join billet.commandes c on c.id = p.commande_id
  where c.billetterie_id = p_billetterie
    and (p_tarif is null or p.tarif_id = p_tarif)
    and (p.etat in ('valide', 'hors_ligne') or (p.etat = 'en_attente' and c.etat = 'en_attente' and c.expire_le > now()));
$$;
revoke all on function billet.places_prises(uuid, uuid) from public, anon, authenticated;

-- Droit de la personne connectée : « admin » (administrateur de l'annuaire, toutes les billetteries),
-- « gestionnaire » (inscrit dans billet.gestionnaires, toutes ou certaines billetteries), sinon rien.
-- Compte désactivé : is_admin ne renvoie rien, et la ligne de gestionnaire est ignorée.
create or replace function public.billet_mon_droit()
returns text language sql stable security definer set search_path = '' as $$
  select case
    when public.is_admin() then 'admin'
    when exists (
      select 1 from billet.gestionnaires g
      where g.email = lower(auth.jwt() ->> 'email')
        and not exists (select 1 from public.comptes_desactives d where lower(d.email) = g.email)
    ) then 'gestionnaire'
  end;
$$;
revoke all on function public.billet_mon_droit() from public, anon;
grant execute on function public.billet_mon_droit() to authenticated;

-- Page publique d'un événement : billetterie publique, ou privée avec son jeton. Rien d'autre que ce que la page
-- affiche : pas de commandes, pas de participants, seulement des nombres de places.
create or replace function public.billet_evenement(p_slug text, p_jeton text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', b.slug, 'nom', b.nom, 'type_campagne', b.type_campagne, 'presentation', b.presentation,
    'description', b.description, 'duree', b.duree, 'debut', b.debut, 'fin', b.fin,
    'lieu', case when b.lieu_nom is null and b.lieu_adresse is null and b.lieu_ville is null then null else jsonb_build_object(
      'nom', b.lieu_nom, 'adresse', b.lieu_adresse, 'code_postal', b.lieu_code_postal, 'ville', b.lieu_ville,
      'pays', b.lieu_pays, 'latitude', b.lieu_latitude, 'longitude', b.lieu_longitude) end,
    'contact_email', b.contact_email, 'contact_telephone', b.contact_telephone,
    'couleur', b.couleur, 'vignette_url', b.vignette_url, 'banniere_url', b.banniere_url,
    'don_propose', b.don_propose, 'don_suggere_centimes', b.don_suggere_centimes,
    'vente', case
      when b.vente_debut is not null and now() < b.vente_debut then 'pas_ouverte'
      when (b.vente_fin is not null and now() > b.vente_fin) or (coalesce(b.fin, b.debut) is not null and now() > coalesce(b.fin, b.debut)) then 'terminee'
      when b.jauge is not null and billet.places_prises(b.id) >= b.jauge then 'complet'
      else 'ouverte' end,
    'vente_debut', b.vente_debut, 'vente_fin', b.vente_fin,
    'places_restantes', case when b.places_restantes_affichees and b.jauge is not null then greatest(b.jauge - billet.places_prises(b.id), 0) end,
    'tarifs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'nom', t.nom, 'description', t.description, 'type', t.type,
        'montant_centimes', t.montant_centimes, 'minimum_centimes', t.minimum_centimes,
        'max_par_commande', t.max_par_commande,
        'complet', t.quantite_max is not null and billet.places_prises(b.id, t.id) >= t.quantite_max,
        'restants', case when t.quantite_restante_affichee and t.quantite_max is not null then greatest(t.quantite_max - billet.places_prises(b.id, t.id), 0) end
      ) order by t.ordre, t.nom)
      from billet.tarifs t where t.billetterie_id = b.id and t.actif), '[]'::jsonb)
  )
  from billet.billetteries b
  where b.slug = lower(btrim(p_slug))
    and (b.etat = 'public' or (b.etat = 'prive' and p_jeton is not null and b.jeton_prive = p_jeton));
$$;
revoke all on function public.billet_evenement(text, text) from public;
grant execute on function public.billet_evenement(text, text) to anon, authenticated;
