-- [module billet] Migration « billet_fonctions_achat » : parcours d'achat de la page publique (lot 4).
-- Le prix est toujours recalculé ici (tarifs, options, code promo, don) : la page ne fait que proposer.
-- Une commande payante reste « en_attente » 30 minutes (places réservées) jusqu'au paiement (Stripe, lot 5) ;
-- une commande à 0 € est validée tout de suite.

-- État de la vente d'une billetterie (repris de billet_evenement)
create or replace function billet.etat_vente(b billet.billetteries)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when b.vente_debut is not null and now() < b.vente_debut then 'pas_ouverte'
    when (b.vente_fin is not null and now() > b.vente_fin) or (coalesce(b.fin, b.debut) is not null and now() > coalesce(b.fin, b.debut)) then 'terminee'
    when b.jauge is not null and billet.places_prises(b.id) >= b.jauge then 'complet'
    else 'ouverte' end;
$$;
revoke all on function billet.etat_vente(billet.billetteries) from public, anon, authenticated;

-- Options prises : comme billet.places_prises, pour une option
create or replace function billet.options_prises(p_option uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from billet.options_choisies oc join billet.participants p on p.id = oc.participant_id join billet.commandes c on c.id = p.commande_id
  where oc.option_id = p_option
    and (p.etat in ('valide', 'hors_ligne') or (p.etat = 'en_attente' and c.etat = 'en_attente' and c.expire_le > now()));
$$;
revoke all on function billet.options_prises(uuid) from public, anon, authenticated;

-- Code promo valable maintenant pour cette billetterie (null sinon)
create or replace function billet.code_valable(p_billetterie uuid, p_code text)
returns billet.codes_promo language sql stable security definer set search_path = '' as $$
  select k from billet.codes_promo k
  where k.billetterie_id = p_billetterie and k.code = upper(btrim(p_code))
    and (k.debut is null or now() >= k.debut) and (k.fin is null or now() <= k.fin)
    and (k.utilisations_max is null or k.utilisations_max > (
      select count(*) from billet.commandes c where c.code_promo_id = k.id
        and (c.etat = 'validee' or (c.etat = 'en_attente' and c.expire_le > now()))));
$$;
revoke all on function billet.code_valable(uuid, text) from public, anon, authenticated;

-- Billetterie ouverte au public (ou privée avec son jeton)
create or replace function billet.visible(p_slug text, p_jeton text)
returns billet.billetteries language sql stable security definer set search_path = '' as $$
  select b from billet.billetteries b
  where b.slug = lower(btrim(p_slug))
    and (b.etat = 'public' or (b.etat = 'prive' and p_jeton is not null and b.jeton_prive = p_jeton));
$$;
revoke all on function billet.visible(text, text) from public, anon, authenticated;

-- Page publique : ajoute au contenu de billet_fonctions_lecture les options, les questions et la présence de codes promo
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
    'tarifs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'nom', t.nom, 'description', t.description, 'type', t.type,
        'montant_centimes', t.montant_centimes, 'minimum_centimes', t.minimum_centimes,
        'max_par_commande', t.max_par_commande,
        'complet', t.quantite_max is not null and billet.places_prises(b.id, t.id) >= t.quantite_max,
        'restants', case when t.quantite_restante_affichee and t.quantite_max is not null then greatest(t.quantite_max - billet.places_prises(b.id, t.id), 0) end
      ) order by t.ordre, t.nom)
      from billet.tarifs t where t.billetterie_id = b.id and t.actif), '[]'::jsonb),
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

-- Vérifier un code promo avant de commander (la commande le vérifie de nouveau)
create or replace function public.billet_code_verifier(p_slug text, p_jeton text, p_code text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b billet.billetteries; k billet.codes_promo;
begin
  b := billet.visible(p_slug, p_jeton);
  if b.id is null then raise exception 'Événement introuvable.' using errcode = 'P0002'; end if;
  k := billet.code_valable(b.id, p_code);
  if k.id is null then raise exception 'Ce code n''est pas valable.' using errcode = 'P0001'; end if;
  return jsonb_build_object('code', k.code, 'reduction_type', k.reduction_type, 'valeur', k.valeur,
    'tarif_ids', (select coalesce(jsonb_agg(x.tarif_id), '[]'::jsonb) from billet.codes_tarifs x where x.code_id = k.id));
end $$;

-- Commander. p = { payeur: { prenom, nom, email }, participants: [{ tarif_id, prenom, nom, montant_centimes (prix libre),
-- options: [ids], reponses: { <question_id>: valeur } }], code, don_centimes }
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
  if n > 20 then raise exception 'Pas plus de 20 billets par commande.' using errcode = '22023'; end if;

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

    -- Réponses aux questions qui portent sur ce tarif ou sur une option choisie (fichiers : plus tard)
    for q in select * from billet.questions qq where qq.billetterie_id = b.id and qq.type <> 'fichier'
               and (exists (select 1 from billet.questions_tarifs x where x.question_id = qq.id and x.tarif_id = t.id)
                    or exists (select 1 from billet.questions_options x where x.question_id = qq.id and x.option_id = any(v_opts))) loop
      val := nullif(btrim(coalesce(part->'reponses'->>(q.id::text), '')), '');
      if val is null then
        if q.obligatoire then raise exception 'Réponse obligatoire : « % ».', q.intitule using errcode = '22023'; end if;
        continue;
      end if;
      if (q.type = 'liste' and not val = any(q.valeurs))
         or (q.type = 'oui_non' and val not in ('oui', 'non'))
         or (q.type = 'nombre' and val !~ '^-?[0-9]{1,9}([.,][0-9]{1,4})?$')
         or (q.type = 'date' and (val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(to_date(val, 'YYYY-MM-DD'), 'YYYY-MM-DD') <> val))
         or (q.type = 'code_postal' and val !~ '^[0-9A-Za-z -]{3,10}$')
         or (q.type = 'telephone' and val !~ '^[0-9 +().-]{6,20}$')
         or (q.type = 'texte_court' and length(val) > 250)
         or (q.type = 'texte_long' and length(val) > 2000) then
        raise exception 'Réponse non valable : « % ».', q.intitule using errcode = '22023';
      end if;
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

-- Commande vue par son acheteur, avec son lien secret (confirmation, et plus tard l'espace personnel)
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
        'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'montant_centimes', p.montant_centimes, 'etat', p.etat,
        'options', (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb) from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id)
      ) order by t.ordre, p.nom, p.prenom) from billet.participants p join billet.tarifs t on t.id = p.tarif_id where p.commande_id = c.id), '[]'::jsonb))
  from billet.commandes c join billet.billetteries b on b.id = c.billetterie_id
  where p_jeton is not null and length(p_jeton) >= 32 and c.jeton = p_jeton;
$$;

do $$
declare f text;
begin
  foreach f in array array['billet_code_verifier(text, text, text)', 'billet_commander(text, text, jsonb)', 'billet_commande(text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
