-- [module billet] Migration « billet_formules_jauges » : formules (groupes de tarifs présentés en première étape de
-- l'achat, avec un texte explicatif) et jauges nommées (nombre de places partagé par une ou plusieurs formules).
-- Exemple : jauges « Vendredi » et « Samedi-Dimanche » ; la formule « Vendredi + Samedi + Dimanche » compte dans les deux.
-- La jauge de la billetterie (billetteries.jauge) reste la limite d'ensemble.

create table billet.formules (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  nom text not null check (length(nom) between 1 and 80),
  description text check (length(description) <= 1000),
  ordre integer not null default 0,
  actif boolean not null default true
);
create index on billet.formules (billetterie_id);

create table billet.jauges (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  nom text not null check (length(nom) between 1 and 80),
  places integer not null check (places > 0),
  ordre integer not null default 0
);
create index on billet.jauges (billetterie_id);

-- Formules qui comptent dans une jauge
create table billet.jauges_formules (
  jauge_id uuid not null references billet.jauges on delete cascade,
  formule_id uuid not null references billet.formules on delete cascade,
  primary key (jauge_id, formule_id)
);

alter table billet.tarifs add column formule_id uuid references billet.formules;
create index on billet.tarifs (formule_id);

alter table billet.formules enable row level security;
alter table billet.jauges enable row level security;
alter table billet.jauges_formules enable row level security;
revoke all on billet.formules, billet.jauges, billet.jauges_formules from public, anon, authenticated;

-- Places prises dans une jauge : comme billet.places_prises, pour les tarifs des formules de la jauge
create or replace function billet.jauge_prise(p_jauge uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from billet.participants p join billet.commandes c on c.id = p.commande_id join billet.tarifs t on t.id = p.tarif_id
  join billet.jauges_formules jf on jf.formule_id = t.formule_id and jf.jauge_id = p_jauge
  where p.etat in ('valide', 'hors_ligne') or (p.etat = 'en_attente' and c.etat = 'en_attente' and c.expire_le > now());
$$;
revoke all on function billet.jauge_prise(uuid) from public, anon, authenticated;

-- Places restantes d'une formule : la plus petite des jauges où elle compte (null : aucune jauge)
create or replace function billet.formule_restants(p_formule uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select min(greatest(j.places - billet.jauge_prise(j.id), 0))::integer
  from billet.jauges j join billet.jauges_formules jf on jf.jauge_id = j.id where jf.formule_id = p_formule;
$$;
revoke all on function billet.formule_restants(uuid) from public, anon, authenticated;

-- Chaque nouveau billet est vérifié ici, quel que soit le chemin (achat en ligne, plus tard ajout à la main) :
-- formule toujours proposée, et place libre dans chacune de ses jauges. L'achat verrouille la billetterie
-- (billet_commander), donc deux commandes ne se disputent pas les dernières places.
create or replace function billet.controler_jauges()
returns trigger language plpgsql security definer set search_path = '' as $$
declare f billet.formules; j billet.jauges;
begin
  select fo.* into f from billet.formules fo join billet.tarifs t on t.formule_id = fo.id where t.id = new.tarif_id;
  if f.id is null then return new; end if;
  if not f.actif then raise exception 'La formule « % » n''est plus proposée.', f.nom using errcode = 'P0001'; end if;
  for j in select jj.* from billet.jauges jj join billet.jauges_formules jf on jf.jauge_id = jj.id where jf.formule_id = f.id loop
    if billet.jauge_prise(j.id) + 1 > j.places then
      raise exception 'Il ne reste plus assez de places « % ».', j.nom using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function billet.controler_jauges() from public, anon, authenticated;
create trigger controler_jauges before insert on billet.participants for each row execute function billet.controler_jauges();

-- Catalogue : ajoute les formules (avec leurs jauges) et les jauges (avec leurs formules et les places prises)
create or replace function billet.catalogue(p_billetterie uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'formules', coalesce((select jsonb_agg(to_jsonb(f) || jsonb_build_object(
        'jauge_ids', coalesce((select jsonb_agg(x.jauge_id) from billet.jauges_formules x where x.formule_id = f.id), '[]'::jsonb),
        'tarifs', (select count(*) from billet.tarifs t where t.formule_id = f.id))
      order by f.ordre, f.nom) from billet.formules f where f.billetterie_id = p_billetterie), '[]'::jsonb),
    'jauges', coalesce((select jsonb_agg(to_jsonb(j) || jsonb_build_object(
        'formule_ids', coalesce((select jsonb_agg(x.formule_id) from billet.jauges_formules x where x.jauge_id = j.id), '[]'::jsonb),
        'prises', billet.jauge_prise(j.id))
      order by j.ordre, j.nom) from billet.jauges j where j.billetterie_id = p_billetterie), '[]'::jsonb),
    'tarifs', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object(
        'vendus', (select count(*) from billet.participants p where p.tarif_id = t.id and p.etat in ('valide', 'hors_ligne')))
      order by (select f.ordre from billet.formules f where f.id = t.formule_id) nulls first, t.ordre, t.nom)
      from billet.tarifs t where t.billetterie_id = p_billetterie), '[]'::jsonb),
    'options', coalesce((select jsonb_agg(to_jsonb(o) || jsonb_build_object(
        'tarif_ids', coalesce((select jsonb_agg(x.tarif_id) from billet.options_tarifs x where x.option_id = o.id), '[]'::jsonb),
        'choisies', (select count(*) from billet.options_choisies c join billet.participants p on p.id = c.participant_id
                     where c.option_id = o.id and p.etat in ('valide', 'hors_ligne')))
      order by o.ordre, o.nom) from billet.options o where o.billetterie_id = p_billetterie), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(to_jsonb(q) || jsonb_build_object(
        'tarif_ids', coalesce((select jsonb_agg(x.tarif_id) from billet.questions_tarifs x where x.question_id = q.id), '[]'::jsonb),
        'option_ids', coalesce((select jsonb_agg(x.option_id) from billet.questions_options x where x.question_id = q.id), '[]'::jsonb))
      order by q.ordre, q.intitule) from billet.questions q where q.billetterie_id = p_billetterie), '[]'::jsonb),
    'codes', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'tarif_ids', coalesce((select jsonb_agg(x.tarif_id) from billet.codes_tarifs x where x.code_id = c.id), '[]'::jsonb),
        'utilisations', (select count(*) from billet.commandes m where m.code_promo_id = c.id and m.etat in ('en_attente', 'validee')))
      order by c.code) from billet.codes_promo c where c.billetterie_id = p_billetterie), '[]'::jsonb));
$$;
revoke all on function billet.catalogue(uuid) from public, anon, authenticated;

-- Formule : création (p_id vide) ou modification ; une clé absente garde la valeur actuelle
create or replace function public.billet_admin_formule_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  perform billet.controler(p_billetterie, 'formules', p_id);
  if v_id is null then
    insert into billet.formules (billetterie_id, nom, ordre)
    values (p_billetterie, btrim(p->>'nom'), (select coalesce(max(ordre), 0) + 1 from billet.formules where billetterie_id = p_billetterie))
    returning id into v_id;
  end if;
  update billet.formules set
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
    actif = case when p ? 'actif' then (p->>'actif')::boolean else actif end
  where id = v_id;
  return billet.catalogue(p_billetterie);
end $$;

-- Jauge : p.formule_ids remplace la liste des formules qui y comptent
create or replace function public.billet_admin_jauge_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_formules uuid[];
begin
  perform billet.controler(p_billetterie, 'jauges', p_id);
  if p ? 'formule_ids' then v_formules := billet.ids(p_billetterie, 'formules', p->'formule_ids'); end if;
  if v_id is null then
    insert into billet.jauges (billetterie_id, nom, places, ordre)
    values (p_billetterie, btrim(p->>'nom'), (p->>'places')::integer,
            (select coalesce(max(ordre), 0) + 1 from billet.jauges where billetterie_id = p_billetterie))
    returning id into v_id;
  end if;
  update billet.jauges set
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    places = case when p ? 'places' then (p->>'places')::integer else places end
  where id = v_id;
  if v_formules is not null then
    delete from billet.jauges_formules where jauge_id = v_id;
    insert into billet.jauges_formules (jauge_id, formule_id) select v_id, unnest(v_formules);
  end if;
  return billet.catalogue(p_billetterie);
end $$;

-- Tarif : comme billet_fonctions_catalogue, plus sa formule (p.formule_id, vide : aucune)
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
    formule_id = case when p ? 'formule_id' then v_formule else formule_id end
  where id = v_id;
  return billet.catalogue(p_billetterie);
end $$;

-- Suppression : ajoute les formules (seulement sans tarif) et les jauges (toujours possible)
create or replace function public.billet_admin_element_supprimer(p_billetterie uuid, p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := case p_type when 'tarif' then 'tarifs' when 'option' then 'options' when 'question' then 'questions'
  when 'code' then 'codes_promo' when 'formule' then 'formules' when 'jauge' then 'jauges' end;
begin
  if t is null then raise exception 'Type inconnu.' using errcode = '22023'; end if;
  perform billet.controler(p_billetterie, t, coalesce(p_id, '00000000-0000-0000-0000-000000000000'));
  if p_type = 'tarif' and exists (select 1 from billet.participants where tarif_id = p_id) then
    raise exception 'Ce tarif a déjà des billets : désactivez-le plutôt.' using errcode = '23503';
  elsif p_type = 'option' and exists (select 1 from billet.options_choisies where option_id = p_id) then
    raise exception 'Cette option a déjà été choisie : retirez-la plutôt de tous les tarifs.' using errcode = '23503';
  elsif p_type = 'question' and exists (select 1 from billet.reponses where question_id = p_id) then
    raise exception 'Cette question a déjà des réponses : retirez-la plutôt de tous les tarifs et options.' using errcode = '23503';
  elsif p_type = 'code' and exists (select 1 from billet.commandes where code_promo_id = p_id) then
    raise exception 'Ce code a déjà servi : fixez plutôt sa date de fin.' using errcode = '23503';
  elsif p_type = 'formule' and exists (select 1 from billet.tarifs where formule_id = p_id) then
    raise exception 'Cette formule a encore des tarifs : rattachez-les à une autre formule, ou désactivez-la plutôt.' using errcode = '23503';
  end if;
  execute format('delete from billet.%I where id = $1', t) using p_id;
  return billet.catalogue(p_billetterie);
end $$;

-- Ordre d'affichage : ajoute les formules et les jauges
create or replace function public.billet_admin_ordonner(p_billetterie uuid, p_type text, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := case p_type when 'tarif' then 'tarifs' when 'option' then 'options' when 'question' then 'questions'
  when 'formule' then 'formules' when 'jauge' then 'jauges' end;
begin
  if t is null then raise exception 'Type inconnu.' using errcode = '22023'; end if;
  perform billet.controler(p_billetterie, t, null);
  execute format('update billet.%I x set ordre = o.n from unnest($1) with ordinality as o(id, n) where x.id = o.id and x.billetterie_id = $2', t)
    using p_ids, p_billetterie;
  return billet.catalogue(p_billetterie);
end $$;

-- Page publique : ajoute les formules proposées (complet, places restantes) et la formule de chaque tarif ;
-- un tarif d'une formule désactivée n'est plus proposé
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
    'vente', billet.etat_vente(b),
    'vente_debut', b.vente_debut, 'vente_fin', b.vente_fin,
    'places_restantes', case when b.places_restantes_affichees and b.jauge is not null then greatest(b.jauge - billet.places_prises(b.id), 0) end,
    'formules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'nom', f.nom, 'description', f.description,
        'complet', coalesce(billet.formule_restants(f.id) = 0, false),
        'restants', case when b.places_restantes_affichees then billet.formule_restants(f.id) end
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
        'obligatoire', o.obligatoire,
        'complet', o.quantite_max is not null and billet.options_prises(o.id) >= o.quantite_max,
        'tarif_ids', (select coalesce(jsonb_agg(x.tarif_id), '[]'::jsonb) from billet.options_tarifs x where x.option_id = o.id)
      ) order by o.ordre, o.nom)
      from billet.options o where o.billetterie_id = b.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'intitule', q.intitule, 'type', q.type, 'valeurs', q.valeurs, 'obligatoire', q.obligatoire,
        'tarif_ids', (select coalesce(jsonb_agg(x.tarif_id), '[]'::jsonb) from billet.questions_tarifs x where x.question_id = q.id),
        'option_ids', (select coalesce(jsonb_agg(x.option_id), '[]'::jsonb) from billet.questions_options x where x.question_id = q.id)
      ) order by q.ordre, q.intitule)
      from billet.questions q where q.billetterie_id = b.id and q.type <> 'fichier'), '[]'::jsonb),
    'codes_promo', exists (select 1 from billet.codes_promo k where k.billetterie_id = b.id)
  )
  from billet.visible(p_slug, p_jeton) b
  where b.id is not null;
$$;
revoke all on function public.billet_evenement(text, text) from public;
grant execute on function public.billet_evenement(text, text) to anon, authenticated;

-- Commande vue par son acheteur : ajoute la formule de chaque billet
create or replace function public.billet_commande(p_jeton text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', c.numero,
    'etat', case when c.etat = 'en_attente' and c.expire_le <= now() then 'expiree' else c.etat end,
    'total_centimes', c.total_centimes, 'reduction_centimes', c.reduction_centimes, 'don_centimes', c.don_centimes,
    'expire_le', c.expire_le, 'cree_le', c.cree_le,
    'payeur', jsonb_build_object('prenom', c.payeur_prenom, 'nom', c.payeur_nom, 'email', c.payeur_email),
    'billetterie', jsonb_build_object('nom', b.nom, 'slug', b.slug, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree,
      'lieu_nom', b.lieu_nom, 'lieu_ville', b.lieu_ville, 'couleur', b.couleur, 'message_remerciement', b.message_remerciement),
    'participants', coalesce((select jsonb_agg(jsonb_build_object(
        'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom, 'montant_centimes', p.montant_centimes, 'etat', p.etat,
        'options', (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb) from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id)
      ) order by f.ordre nulls first, t.ordre, p.nom, p.prenom)
      from billet.participants p join billet.tarifs t on t.id = p.tarif_id left join billet.formules f on f.id = t.formule_id
      where p.commande_id = c.id), '[]'::jsonb))
  from billet.commandes c join billet.billetteries b on b.id = c.billetterie_id
  where p_jeton is not null and length(p_jeton) >= 32 and c.jeton = p_jeton;
$$;
revoke all on function public.billet_commande(text) from public;
grant execute on function public.billet_commande(text) to anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['billet_admin_formule_enregistrer(uuid, uuid, jsonb)', 'billet_admin_jauge_enregistrer(uuid, uuid, jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
