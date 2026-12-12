-- [module billet] Migration « billet_tarif_sans_nom_texte » : texte affiché à la place des noms pour un tarif « Ne pas
-- demander nom et prénom » (vide : « Nous nous chargeons d'offrir cette place. Merci ! », écrit par la page d'achat).
--   tarifs.sans_nom_texte (300 caractères au plus) ; billet_admin_tarif_enregistrer et billet_evenement reprises de la
--   migration 27 avec ce seul ajout (billet.catalogue renvoie déjà toutes les colonnes du tarif).
alter table billet.tarifs add column if not exists sans_nom_texte text check (char_length(sans_nom_texte) <= 300);

create or replace function public.billet_admin_tarif_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_formule uuid;
begin
  perform billet.controler(p_billetterie, 'tarifs', p_id);
  if nullif(p->>'formule_id', '') is not null then
    v_formule := (billet.ids(p_billetterie, 'formules', jsonb_build_array(p->>'formule_id')))[1];
  end if;
  if v_id is null then
    insert into billet.tarifs (billetterie_id, nom, type, ordre)
    values (p_billetterie, btrim(p->>'nom'), coalesce(p->>'type', 'fixe'),
            (select coalesce(max(ordre), 0) + 1 from billet.tarifs where billetterie_id = p_billetterie))
    returning id into v_id;
  end if;
  update billet.tarifs set
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
    type = case when p ? 'type' then p->>'type' else type end,
    montant_centimes = case when coalesce(p->>'type', type) = 'gratuit' then 0
                            when p ? 'montant_centimes' then coalesce((p->>'montant_centimes')::integer, 0) else montant_centimes end,
    minimum_centimes = case when coalesce(p->>'type', type) <> 'libre' then null
                            when p ? 'minimum_centimes' then (p->>'minimum_centimes')::integer else minimum_centimes end,
    quantite_max = case when p ? 'quantite_max' then (p->>'quantite_max')::integer else quantite_max end,
    quantite_restante_affichee = case when p ? 'quantite_restante_affichee' then (p->>'quantite_restante_affichee')::boolean else quantite_restante_affichee end,
    max_par_commande = case when p ? 'max_par_commande' then (p->>'max_par_commande')::integer else max_par_commande end,
    actif = case when p ? 'actif' then (p->>'actif')::boolean else actif end,
    sans_nom = case when p ? 'sans_nom' then coalesce((p->>'sans_nom')::boolean, false) else sans_nom end,
    sans_nom_texte = case when p ? 'sans_nom_texte' then nullif(btrim(p->>'sans_nom_texte'), '') else sans_nom_texte end,
    formule_id = case when p ? 'formule_id' then v_formule else formule_id end
  where id = v_id;
  return billet.catalogue(p_billetterie);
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
        'max_par_commande', t.max_par_commande, 'sans_nom', t.sans_nom, 'sans_nom_texte', t.sans_nom_texte,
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
