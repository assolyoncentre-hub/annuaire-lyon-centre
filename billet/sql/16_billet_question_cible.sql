-- [module billet] Migration « billet_question_cible » : à qui une question complémentaire est posée.
-- Colonne questions.cible : 'payeur' (une fois par commande, dans les coordonnées du payeur), 'participants' (chaque
-- billet, selon ses tarifs et options, comme jusqu'ici : valeur par défaut) ou 'tous' (les deux).
-- Réponses du payeur : table reponses_payeur, au niveau de la commande.
-- Fonctions reprises des versions en place en base, avec seulement ces ajouts.

-- 1. Colonne et table
alter table billet.questions add column if not exists cible text not null default 'participants'
  check (cible in ('payeur', 'participants', 'tous'));

create table if not exists billet.reponses_payeur (
  commande_id uuid not null references billet.commandes (id) on delete cascade,
  question_id uuid not null references billet.questions (id) on delete restrict,
  valeur text,
  primary key (commande_id, question_id)
);
alter table billet.reponses_payeur enable row level security;
revoke all on billet.reponses_payeur from public, anon, authenticated;

-- 2. Contrôle d'une réponse (le même pour le payeur et les participants)
create or replace function billet.reponse_valable(q billet.questions, val text)
returns boolean language sql immutable set search_path = '' as $$
  select not ((q.type = 'liste' and not val = any(q.valeurs))
    or (q.type = 'oui_non' and val not in ('oui', 'non'))
    or (q.type = 'nombre' and val !~ '^-?[0-9]{1,9}([.,][0-9]{1,4})?$')
    or (q.type = 'date' and (val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(to_date(val, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> val))
    or (q.type = 'code_postal' and val !~ '^[0-9A-Za-z -]{3,10}$')
    or (q.type = 'telephone' and val !~ '^[0-9 +().-]{6,20}$')
    or (q.type = 'texte_court' and length(val) > 250)
    or (q.type = 'texte_long' and length(val) > 2000));
$$;

-- 3. Enregistrement d'une question : plus cible (au payeur seul : ni tarifs ni options)
create or replace function public.billet_admin_question_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_tarifs uuid[]; v_options uuid[]; q billet.questions;
begin
  perform billet.controler(p_billetterie, 'questions', p_id);
  if p ? 'tarif_ids' then v_tarifs := billet.ids(p_billetterie, 'tarifs', p->'tarif_ids'); end if;
  if p ? 'option_ids' then v_options := billet.ids(p_billetterie, 'options', p->'option_ids'); end if;
  if v_id is null then
    insert into billet.questions (billetterie_id, intitule, type, ordre)
    values (p_billetterie, btrim(p->>'intitule'), coalesce(p->>'type', 'texte_court'),
            (select coalesce(max(ordre), 0) + 1 from billet.questions where billetterie_id = p_billetterie))
    returning id into v_id;
  end if;
  update billet.questions set
    intitule = case when p ? 'intitule' then btrim(p->>'intitule') else intitule end,
    type = case when p ? 'type' then p->>'type' else type end,
    valeurs = case when p ? 'valeurs' then (select nullif(array_agg(btrim(v) order by n), '{}') from jsonb_array_elements_text(
                     case when jsonb_typeof(p->'valeurs') = 'array' then p->'valeurs' else '[]' end) with ordinality as a(v, n) where btrim(v) <> '')
                   else valeurs end,
    obligatoire = case when p ? 'obligatoire' then (p->>'obligatoire')::boolean else obligatoire end,
    cible = case when p ? 'cible' then p->>'cible' else cible end
  where id = v_id returning * into q;
  if q.type = 'liste' and coalesce(cardinality(q.valeurs), 0) = 0 then
    raise exception 'Une liste de choix a besoin d''au moins un choix.' using errcode = '23514';
  end if;
  if q.type <> 'liste' and q.valeurs is not null then update billet.questions set valeurs = null where id = v_id; end if;
  if q.cible = 'payeur' then v_tarifs := '{}'; v_options := '{}'; end if;
  if v_tarifs is not null then
    delete from billet.questions_tarifs where question_id = v_id;
    insert into billet.questions_tarifs (question_id, tarif_id) select v_id, unnest(v_tarifs);
  end if;
  if v_options is not null then
    delete from billet.questions_options where question_id = v_id;
    insert into billet.questions_options (question_id, option_id) select v_id, unnest(v_options);
  end if;
  return billet.catalogue(p_billetterie);
end $$;

-- 4. Suppression d'une question : refusée aussi si le payeur y a répondu
create or replace function public.billet_admin_element_supprimer(p_billetterie uuid, p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := case p_type when 'tarif' then 'tarifs' when 'option' then 'options' when 'question' then 'questions'
  when 'code' then 'codes_promo' when 'formule' then 'formules' when 'date' then 'dates' end;
begin
  if t is null then raise exception 'Type inconnu.' using errcode = '22023'; end if;
  perform billet.controler(p_billetterie, t, coalesce(p_id, '00000000-0000-0000-0000-000000000000'));
  if p_type = 'tarif' and exists (select 1 from billet.participants where tarif_id = p_id) then
    raise exception 'Ce tarif a déjà des billets : désactivez-le plutôt.' using errcode = '23503';
  elsif p_type = 'option' and exists (select 1 from billet.options_choisies where option_id = p_id) then
    raise exception 'Cette option a déjà été choisie : retirez-la plutôt de tous les tarifs.' using errcode = '23503';
  elsif p_type = 'question' and (exists (select 1 from billet.reponses where question_id = p_id)
                                 or exists (select 1 from billet.reponses_payeur where question_id = p_id)) then
    raise exception 'Cette question a déjà des réponses : retirez-la plutôt de tous les tarifs et options.' using errcode = '23503';
  elsif p_type = 'code' and exists (select 1 from billet.commandes where code_promo_id = p_id) then
    raise exception 'Ce code a déjà servi : fixez plutôt sa date de fin.' using errcode = '23503';
  elsif p_type = 'formule' and exists (select 1 from billet.tarifs where formule_id = p_id) then
    raise exception 'Cette formule a encore des tarifs : rattachez-les à une autre formule, ou désactivez-la plutôt.' using errcode = '23503';
  end if;
  execute format('delete from billet.%I where id = $1', t) using p_id;
  return billet.catalogue(p_billetterie);
end $$;

-- 5. Page publique : chaque question avec sa cible
create or replace function public.billet_evenement(p_slug text, p_jeton text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', b.slug, 'nom', b.nom, 'type_campagne', b.type_campagne, 'presentation', b.presentation, 'sous_theme', b.sous_theme,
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

-- 6. Commande : réponses du payeur (p->'payeur'->'reponses'), questions des participants sans celles du payeur seul
create or replace function public.billet_commander(p_slug text, p_jeton text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b billet.billetteries; t billet.tarifs; o billet.options; q billet.questions; k billet.codes_promo;
  c billet.commandes; part jsonb; r record;
  v_part uuid; v_opts uuid[]; v_initial integer; v_reduc integer; val text;
  n integer; total integer := 0; reduc integer := 0; don integer := 0;
  v_prenom text := btrim(coalesce(p->'payeur'->>'prenom', ''));
  v_nom text := btrim(coalesce(p->'payeur'->>'nom', ''));
  v_email text := lower(btrim(coalesce(p->'payeur'->>'email', '')));
begin
  -- Verrou sur la billetterie : deux commandes simultanées ne se disputent pas les dernières places
  select * into b from billet.billetteries where id = (billet.visible(p_slug, p_jeton)).id for update;
  if not found then raise exception 'Événement introuvable.' using errcode = 'P0002'; end if;
  if billet.etat_vente(b) <> 'ouverte' then raise exception 'La vente n''est pas ouverte.' using errcode = 'P0001'; end if;
  if v_prenom = '' or v_nom = '' or length(v_prenom) > 80 or length(v_nom) > 80 then
    raise exception 'Indiquez le prénom et le nom du payeur.' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'L''adresse e-mail du payeur n''est pas valide.' using errcode = '22023'; end if;
  n := coalesce(jsonb_array_length(case when jsonb_typeof(p->'participants') = 'array' then p->'participants' end), 0);
  if n < 1 then raise exception 'Choisissez au moins un billet.' using errcode = '22023'; end if;
  if n > 50 then raise exception 'Pas plus de 50 billets par commande.' using errcode = '22023'; end if;

  -- Places : par tarif, puis jauge de l'événement
  for r in select x->>'tarif_id' as tarif, count(*)::integer as nb from jsonb_array_elements(p->'participants') x group by 1 loop
    select * into t from billet.tarifs where id = r.tarif::uuid and billetterie_id = b.id and actif;
    if not found then raise exception 'Ce tarif n''est plus proposé.' using errcode = 'P0002'; end if;
    if t.max_par_commande is not null and r.nb > t.max_par_commande then
      raise exception 'Pas plus de % billet(s) « % » par commande.', t.max_par_commande, t.nom using errcode = 'P0001'; end if;
    if t.quantite_max is not null and billet.places_prises(b.id, t.id) + r.nb > t.quantite_max then
      raise exception 'Il ne reste plus assez de billets « % ».', t.nom using errcode = 'P0001'; end if;
  end loop;
  if b.jauge is not null and billet.places_prises(b.id) + n > b.jauge then
    raise exception 'Il ne reste plus assez de places.' using errcode = 'P0001'; end if;

  if nullif(btrim(coalesce(p->>'code', '')), '') is not null then
    k := billet.code_valable(b.id, p->>'code');
    if k.id is null then raise exception 'Ce code n''est pas valable.' using errcode = 'P0001'; end if;
  end if;
  if b.don_propose and nullif(p->>'don_centimes', '') is not null then
    don := (p->>'don_centimes')::integer;
    if don < 0 or don > 1000000 then raise exception 'Le montant du don n''est pas valide.' using errcode = '22023'; end if;
  end if;

  insert into billet.commandes (billetterie_id, payeur_prenom, payeur_nom, payeur_email, code_promo_id, expire_le)
  values (b.id, v_prenom, v_nom, v_email, k.id, now() + interval '30 minutes') returning * into c;

  -- Réponses du payeur : questions posées au payeur (seul ou avec les participants), une fois par commande
  for q in select * from billet.questions qq where qq.billetterie_id = b.id and qq.type <> 'fichier' and qq.cible <> 'participants'
           order by qq.ordre, qq.intitule loop
    val := nullif(btrim(coalesce(p->'payeur'->'reponses'->>(q.id::text), '')), '');
    if val is null then
      if q.obligatoire then raise exception 'Réponse obligatoire : « % ».', q.intitule using errcode = '22023'; end if;
      continue;
    end if;
    if not billet.reponse_valable(q, val) then raise exception 'Réponse non valable : « % ».', q.intitule using errcode = '22023'; end if;
    insert into billet.reponses_payeur (commande_id, question_id, valeur) values (c.id, q.id, val);
  end loop;

  for part in select x from jsonb_array_elements(p->'participants') x loop
    select * into t from billet.tarifs where id = (part->>'tarif_id')::uuid;
    if btrim(coalesce(part->>'prenom', '')) = '' or btrim(coalesce(part->>'nom', '')) = ''
       or length(part->>'prenom') > 80 or length(part->>'nom') > 80 then
      raise exception 'Indiquez le prénom et le nom de chaque participant.' using errcode = '22023'; end if;
    v_initial := case t.type when 'fixe' then t.montant_centimes when 'gratuit' then 0
                 else coalesce(nullif(part->>'montant_centimes', '')::integer, -1) end;
    if t.type = 'libre' and (v_initial < coalesce(t.minimum_centimes, 0) or v_initial > 1000000) then
      raise exception 'Le prix libre de « % » doit être d''au moins %.', t.nom,
        replace(to_char(coalesce(t.minimum_centimes, 0) / 100.0, 'FM999990.00'), '.', ',') || ' €' using errcode = '22023'; end if;
    v_reduc := 0;
    if k.id is not null and (not exists (select 1 from billet.codes_tarifs x where x.code_id = k.id)
                             or exists (select 1 from billet.codes_tarifs x where x.code_id = k.id and x.tarif_id = t.id)) then
      v_reduc := least(v_initial, case k.reduction_type when 'pourcent' then round(v_initial * k.valeur / 100.0)::integer else k.valeur end);
    end if;
    insert into billet.participants (commande_id, tarif_id, prenom, nom, montant_initial_centimes, montant_centimes)
    values (c.id, t.id, btrim(part->>'prenom'), btrim(part->>'nom'), v_initial, v_initial - v_reduc) returning id into v_part;
    total := total + v_initial - v_reduc; reduc := reduc + v_reduc;

    -- Options choisies, plus les options obligatoires de ce tarif ; chacune doit être proposée avec ce tarif
    select coalesce(array_agg(distinct v::uuid), '{}') into v_opts
    from (select jsonb_array_elements_text(case when jsonb_typeof(part->'options') = 'array' then part->'options' else '[]' end) v
          union select o2.id::text from billet.options o2 join billet.options_tarifs x on x.option_id = o2.id
                where o2.obligatoire and x.tarif_id = t.id) s;
    for o in select * from billet.options where id = any(v_opts) loop
      if o.billetterie_id <> b.id or not exists (select 1 from billet.options_tarifs x where x.option_id = o.id and x.tarif_id = t.id) then
        raise exception 'L''option « % » n''est pas proposée avec ce tarif.', o.nom using errcode = '22023'; end if;
      if o.quantite_max is not null and billet.options_prises(o.id) >= o.quantite_max then
        raise exception 'Il ne reste plus d''option « % ».', o.nom using errcode = 'P0001'; end if;
      insert into billet.options_choisies (participant_id, option_id, montant_centimes) values (v_part, o.id, o.prix_centimes);
      total := total + o.prix_centimes;
    end loop;
    if cardinality(v_opts) <> (select count(*) from billet.options where id = any(v_opts)) then
      raise exception 'Option inconnue.' using errcode = '22023'; end if;

    -- Réponses aux questions posées aux participants qui portent sur ce tarif ou sur une option choisie (fichiers : plus tard)
    for q in select * from billet.questions qq where qq.billetterie_id = b.id and qq.type <> 'fichier' and qq.cible <> 'payeur'
               and (exists (select 1 from billet.questions_tarifs x where x.question_id = qq.id and x.tarif_id = t.id)
                    or exists (select 1 from billet.questions_options x where x.question_id = qq.id and x.option_id = any(v_opts))) loop
      val := nullif(btrim(coalesce(part->'reponses'->>(q.id::text), '')), '');
      if val is null then
        if q.obligatoire then raise exception 'Réponse obligatoire : « % ».', q.intitule using errcode = '22023'; end if;
        continue;
      end if;
      if not billet.reponse_valable(q, val) then raise exception 'Réponse non valable : « % ».', q.intitule using errcode = '22023'; end if;
      insert into billet.reponses (participant_id, question_id, valeur) values (v_part, q.id, val);
    end loop;
  end loop;

  total := total + don;
  if total = 0 then
    update billet.participants set etat = 'valide' where commande_id = c.id;
    update billet.commandes set etat = 'validee', expire_le = null, total_centimes = 0, reduction_centimes = reduc where id = c.id returning * into c;
  else
    update billet.commandes set total_centimes = total, reduction_centimes = reduc, don_centimes = don where id = c.id returning * into c;
  end if;
  return jsonb_build_object('numero', c.numero, 'jeton', c.jeton, 'etat', c.etat, 'total_centimes', c.total_centimes,
    'reduction_centimes', c.reduction_centimes, 'don_centimes', c.don_centimes, 'expire_le', c.expire_le);
end $$;
