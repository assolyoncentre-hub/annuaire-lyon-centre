-- [module billet] Migration « billet_tarif_sans_nom » : case « Ne pas demander nom et prénom » d'un tarif (places
-- suspendues : on ne sait pas qui aura la place).
--   tarifs.sans_nom : à l'achat, ni prénom, ni nom, ni question complémentaire pour les billets de ce tarif (les options
--     restent) ; le participant est enregistré avec le nom du tarif (prénom vide), pour rester lisible partout
--     (Participants, billet PDF, application Entrées) ; la place compte dans la jauge et les quotas comme les autres ;
--   l'acheteur ne reçoit pas de QR code pour ces billets (billet_commande) : ils ne sont pas pour lui ;
--   billet_admin_tarif_enregistrer, billet_evenement, billet_commander et billet_commande reprises de la base avec ces
--   seuls ajouts (billet.catalogue renvoie déjà toutes les colonnes du tarif).
alter table billet.tarifs add column if not exists sans_nom boolean not null default false;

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
        'max_par_commande', t.max_par_commande, 'sans_nom', t.sans_nom,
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
    -- « Ne pas demander nom et prénom » : ni nom ni réponses ; le participant porte le nom du tarif
    if not t.sans_nom and (btrim(coalesce(part->>'prenom', '')) = '' or btrim(coalesce(part->>'nom', '')) = ''
       or length(part->>'prenom') > 80 or length(part->>'nom') > 80) then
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
    values (c.id, t.id, case when t.sans_nom then '' else btrim(part->>'prenom') end, case when t.sans_nom then t.nom else btrim(part->>'nom') end,
            v_initial, v_initial - v_reduc) returning id into v_part;
    total := total + v_initial - v_reduc; reduc := reduc + v_reduc;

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

    continue when t.sans_nom;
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
        'sans_nom', t.sans_nom,
        'options', (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb) from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id),
        'options_centimes', (select coalesce(sum(oc.montant_centimes), 0) from billet.options_choisies oc where oc.participant_id = p.id),
        'dates', (select coalesce(jsonb_agg(jsonb_build_object('debut', d.debut, 'fin', d.fin) order by d.debut), '[]'::jsonb)
          from billet.formules_dates fd join billet.dates d on d.id = fd.date_id where fd.formule_id = t.formule_id),
        -- No QR code for the buyer on a ticket without a name: it is not meant for the buyer
        'code_qr', case when p.etat in ('valide', 'hors_ligne') and not t.sans_nom then p.code_qr end,
        'code_court', case when p.etat in ('valide', 'hors_ligne') and not t.sans_nom then p.code_court end
      ) order by f.ordre nulls first, t.ordre, p.nom, p.prenom)
      from billet.participants p join billet.tarifs t on t.id = p.tarif_id left join billet.formules f on f.id = t.formule_id
      where p.commande_id = c.id), '[]'::jsonb))
  from billet.commandes c join billet.billetteries b on b.id = c.billetterie_id
  where p_jeton is not null and length(p_jeton) >= 32 and c.jeton = p_jeton;
$$;
