-- [module billet] Migration « billet_fonctions_catalogue » : back-office, étape 2 (tarifs, options, questions, codes promo).
-- Mêmes droits que l'étape 1 (billet.peut_gerer). Chaque écriture renvoie le catalogue complet de la billetterie.
-- Un élément déjà utilisé (billets vendus, option choisie, réponse donnée, code employé) ne se supprime pas :
-- on désactive le tarif, on retire l'option ou la question des tarifs, on fixe la date de fin du code.

-- Catalogue d'une billetterie (sans contrôle de droit : appelée par les fonctions publiques ci-dessous)
create or replace function billet.catalogue(p_billetterie uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tarifs', coalesce((select jsonb_agg(to_jsonb(t) || jsonb_build_object(
        'vendus', (select count(*) from billet.participants p where p.tarif_id = t.id and p.etat in ('valide', 'hors_ligne')))
      order by t.ordre, t.nom) from billet.tarifs t where t.billetterie_id = p_billetterie), '[]'::jsonb),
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

-- Identifiants (tableau JSON) d'éléments de la billetterie : refuse ceux d'une autre billetterie
create or replace function billet.ids(p_billetterie uuid, p_table text, p jsonb)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare r uuid[]; n integer;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return '{}'; end if;
  select coalesce(array_agg(distinct v::uuid), '{}') into r from jsonb_array_elements_text(p) v;
  execute format('select count(*) from billet.%I where billetterie_id = $1 and id = any($2)', p_table) into n using p_billetterie, r;
  if n <> cardinality(r) then raise exception 'Élément inconnu pour cette billetterie.' using errcode = '22023'; end if;
  return r;
end $$;
revoke all on function billet.ids(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.billet_admin_catalogue(p_billetterie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_billetterie is null or not billet.peut_gerer(p_billetterie) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if not exists (select 1 from billet.billetteries where id = p_billetterie) then raise exception 'Billetterie introuvable.' using errcode = 'P0002'; end if;
  return billet.catalogue(p_billetterie);
end $$;

-- Contrôle commun aux écritures : droit sur la billetterie, et élément (p_id) qui lui appartient
create or replace function billet.controler(p_billetterie uuid, p_table text, p_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare ok boolean;
begin
  if p_billetterie is null or not billet.peut_gerer(p_billetterie) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if not exists (select 1 from billet.billetteries where id = p_billetterie) then raise exception 'Billetterie introuvable.' using errcode = 'P0002'; end if;
  if p_id is not null then
    execute format('select exists (select 1 from billet.%I where id = $1 and billetterie_id = $2)', p_table) into ok using p_id, p_billetterie;
    if not ok then raise exception 'Élément introuvable.' using errcode = 'P0002'; end if;
  end if;
end $$;
revoke all on function billet.controler(uuid, text, uuid) from public, anon, authenticated;

-- Tarif : création (p_id vide) ou modification ; une clé absente garde la valeur actuelle
create or replace function public.billet_admin_tarif_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  perform billet.controler(p_billetterie, 'tarifs', p_id);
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
    actif = case when p ? 'actif' then (p->>'actif')::boolean else actif end
  where id = v_id;
  return billet.catalogue(p_billetterie);
end $$;

-- Option : p.tarif_ids remplace la liste des tarifs auxquels elle est proposée
create or replace function public.billet_admin_option_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_tarifs uuid[];
begin
  perform billet.controler(p_billetterie, 'options', p_id);
  if p ? 'tarif_ids' then v_tarifs := billet.ids(p_billetterie, 'tarifs', p->'tarif_ids'); end if;
  if v_id is null then
    insert into billet.options (billetterie_id, nom, type, ordre)
    values (p_billetterie, btrim(p->>'nom'), coalesce(p->>'type', 'fixe'),
            (select coalesce(max(ordre), 0) + 1 from billet.options where billetterie_id = p_billetterie))
    returning id into v_id;
  end if;
  update billet.options set
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
    type = case when p ? 'type' then p->>'type' else type end,
    prix_centimes = case when coalesce(p->>'type', type) = 'gratuit' then 0
                         when p ? 'prix_centimes' then coalesce((p->>'prix_centimes')::integer, 0) else prix_centimes end,
    quantite_max = case when p ? 'quantite_max' then (p->>'quantite_max')::integer else quantite_max end,
    obligatoire = case when p ? 'obligatoire' then (p->>'obligatoire')::boolean else obligatoire end
  where id = v_id;
  if v_tarifs is not null then
    delete from billet.options_tarifs where option_id = v_id;
    insert into billet.options_tarifs (option_id, tarif_id) select v_id, unnest(v_tarifs);
  end if;
  return billet.catalogue(p_billetterie);
end $$;

-- Question : p.tarif_ids et p.option_ids remplacent ce sur quoi elle porte ; p.valeurs pour une liste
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
    obligatoire = case when p ? 'obligatoire' then (p->>'obligatoire')::boolean else obligatoire end
  where id = v_id returning * into q;
  if q.type = 'liste' and coalesce(cardinality(q.valeurs), 0) = 0 then
    raise exception 'Une liste de choix a besoin d''au moins un choix.' using errcode = '23514';
  end if;
  if q.type <> 'liste' and q.valeurs is not null then update billet.questions set valeurs = null where id = v_id; end if;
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

-- Code promo : code en majuscules ; valeur en centimes (euros) ou en pour cent ; p.tarif_ids vide = tous les tarifs
create or replace function public.billet_admin_code_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_tarifs uuid[];
begin
  perform billet.controler(p_billetterie, 'codes_promo', p_id);
  if p ? 'tarif_ids' then v_tarifs := billet.ids(p_billetterie, 'tarifs', p->'tarif_ids'); end if;
  if v_id is null then
    insert into billet.codes_promo (billetterie_id, code, reduction_type, valeur)
    values (p_billetterie, upper(btrim(p->>'code')), p->>'reduction_type', (p->>'valeur')::integer)
    returning id into v_id;
  end if;
  update billet.codes_promo set
    code = case when p ? 'code' then upper(btrim(p->>'code')) else code end,
    reduction_type = case when p ? 'reduction_type' then p->>'reduction_type' else reduction_type end,
    valeur = case when p ? 'valeur' then (p->>'valeur')::integer else valeur end,
    debut = case when p ? 'debut' then (p->>'debut')::timestamptz else debut end,
    fin = case when p ? 'fin' then (p->>'fin')::timestamptz else fin end,
    utilisations_max = case when p ? 'utilisations_max' then (p->>'utilisations_max')::integer else utilisations_max end
  where id = v_id;
  if v_tarifs is not null then
    delete from billet.codes_tarifs where code_id = v_id;
    insert into billet.codes_tarifs (code_id, tarif_id) select v_id, unnest(v_tarifs);
  end if;
  return billet.catalogue(p_billetterie);
exception
  when unique_violation then raise exception 'Ce code existe déjà pour cette billetterie.' using errcode = '23505';
end $$;

-- Suppression d'un élément (p_type : tarif, option, question, code), seulement s'il n'a jamais servi
create or replace function public.billet_admin_element_supprimer(p_billetterie uuid, p_type text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := case p_type when 'tarif' then 'tarifs' when 'option' then 'options' when 'question' then 'questions' when 'code' then 'codes_promo' end;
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
  end if;
  execute format('delete from billet.%I where id = $1', t) using p_id;
  return billet.catalogue(p_billetterie);
end $$;

-- Ordre d'affichage des tarifs, options ou questions : p_ids dans l'ordre voulu
create or replace function public.billet_admin_ordonner(p_billetterie uuid, p_type text, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := case p_type when 'tarif' then 'tarifs' when 'option' then 'options' when 'question' then 'questions' end;
begin
  if t is null then raise exception 'Type inconnu.' using errcode = '22023'; end if;
  perform billet.controler(p_billetterie, t, null);
  execute format('update billet.%I x set ordre = o.n from unnest($1) with ordinality as o(id, n) where x.id = o.id and x.billetterie_id = $2', t)
    using p_ids, p_billetterie;
  return billet.catalogue(p_billetterie);
end $$;

do $$
declare f text;
begin
  foreach f in array array['billet_admin_catalogue(uuid)', 'billet_admin_tarif_enregistrer(uuid, uuid, jsonb)',
    'billet_admin_option_enregistrer(uuid, uuid, jsonb)', 'billet_admin_question_enregistrer(uuid, uuid, jsonb)',
    'billet_admin_code_enregistrer(uuid, uuid, jsonb)', 'billet_admin_element_supprimer(uuid, text, uuid)',
    'billet_admin_ordonner(uuid, text, uuid[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
