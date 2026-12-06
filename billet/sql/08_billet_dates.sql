-- [module billet] Migration « billet_dates » : les jauges de billet_formules_jauges deviennent les dates de l'événement.
-- Une date (« Vendredi », « Samedi + Dimanche ») a un nom, un début, une fin et un quota de places facultatif ;
-- chaque formule coche la ou les dates qu'elle couvre, et un billet compte dans le quota de chacune.
-- Le quota d'un tarif (tarifs.quantite_max) et la jauge de la billetterie restent des limites en plus.
-- Les tables des jauges étaient vides : elles sont renommées.

alter table billet.jauges rename to dates;
alter table billet.dates alter column places drop not null;
alter table billet.dates add column debut timestamptz, add column fin timestamptz;
update billet.dates set debut = now() where debut is null;
alter table billet.dates alter column debut set not null;
alter table billet.dates add constraint dates_fin_check check (fin is null or fin >= debut);
alter table billet.dates rename constraint jauges_nom_check to dates_nom_check;
alter table billet.dates rename constraint jauges_places_check to dates_places_check;
alter table billet.jauges_formules rename to formules_dates;
alter table billet.formules_dates rename column jauge_id to date_id;

drop trigger controler_jauges on billet.participants;
drop function billet.controler_jauges();
drop function public.billet_admin_jauge_enregistrer(uuid, uuid, jsonb);
drop function billet.formule_restants(uuid);
drop function billet.jauge_prise(uuid);

-- Places prises sur une date : billets des formules qui la couvrent (valides, saisis à la main, ou en attente non expirés)
create or replace function billet.date_prise(p_date uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from billet.participants p join billet.commandes c on c.id = p.commande_id join billet.tarifs t on t.id = p.tarif_id
  join billet.formules_dates fd on fd.formule_id = t.formule_id and fd.date_id = p_date
  where p.etat in ('valide', 'hors_ligne') or (p.etat = 'en_attente' and c.etat = 'en_attente' and c.expire_le > now());
$$;
revoke all on function billet.date_prise(uuid) from public, anon, authenticated;

-- Places restantes d'une formule : la plus petite des dates à quota qu'elle couvre (null : aucune limite)
create or replace function billet.formule_restants(p_formule uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select min(greatest(d.places - billet.date_prise(d.id), 0))::integer
  from billet.dates d join billet.formules_dates fd on fd.date_id = d.id where fd.formule_id = p_formule and d.places is not null;
$$;
revoke all on function billet.formule_restants(uuid) from public, anon, authenticated;

-- Chaque nouveau billet : formule toujours proposée, et place libre dans chacune de ses dates à quota
create or replace function billet.controler_dates()
returns trigger language plpgsql security definer set search_path = '' as $$
declare f billet.formules; d billet.dates;
begin
  select fo.* into f from billet.formules fo join billet.tarifs t on t.formule_id = fo.id where t.id = new.tarif_id;
  if f.id is null then return new; end if;
  if not f.actif then raise exception 'La formule « % » n''est plus proposée.', f.nom using errcode = 'P0001'; end if;
  for d in select dd.* from billet.dates dd join billet.formules_dates fd on fd.date_id = dd.id
           where fd.formule_id = f.id and dd.places is not null order by dd.debut loop
    if billet.date_prise(d.id) + 1 > d.places then
      raise exception 'Il ne reste plus assez de places « % ».', d.nom using errcode = 'P0001';
    end if;
  end loop;
  return new;
end $$;
revoke all on function billet.controler_dates() from public, anon, authenticated;
create trigger controler_dates before insert on billet.participants for each row execute function billet.controler_dates();

-- Catalogue : les dates (avec leurs formules et les places prises) et, pour chaque formule, ses dates
create or replace function billet.catalogue(p_billetterie uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'dates', coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object(
        'formule_ids', coalesce((select jsonb_agg(x.formule_id) from billet.formules_dates x where x.date_id = d.id), '[]'::jsonb),
        'prises', billet.date_prise(d.id))
      order by d.debut, d.nom) from billet.dates d where d.billetterie_id = p_billetterie), '[]'::jsonb),
    'formules', coalesce((select jsonb_agg(to_jsonb(f) || jsonb_build_object(
        'date_ids', coalesce((select jsonb_agg(x.date_id) from billet.formules_dates x where x.formule_id = f.id), '[]'::jsonb),
        'tarifs', (select count(*) from billet.tarifs t where t.formule_id = f.id))
      order by f.ordre, f.nom) from billet.formules f where f.billetterie_id = p_billetterie), '[]'::jsonb),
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

-- Date : nom, début, fin, quota (vide : sans limite)
create or replace function public.billet_admin_date_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  perform billet.controler(p_billetterie, 'dates', p_id);
  if v_id is null then
    insert into billet.dates (billetterie_id, nom, debut, ordre)
    values (p_billetterie, btrim(p->>'nom'), (p->>'debut')::timestamptz,
            (select coalesce(max(ordre), 0) + 1 from billet.dates where billetterie_id = p_billetterie))
    returning id into v_id;
  end if;
  update billet.dates set
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    debut = case when p ? 'debut' then (p->>'debut')::timestamptz else debut end,
    fin = case when p ? 'fin' then (p->>'fin')::timestamptz else fin end,
    places = case when p ? 'places' then (p->>'places')::integer else places end
  where id = v_id;
  return billet.catalogue(p_billetterie);
end $$;

-- Formule : p.date_ids remplace la liste des dates qu'elle couvre
create or replace function public.billet_admin_formule_enregistrer(p_billetterie uuid, p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_dates uuid[];
begin
  perform billet.controler(p_billetterie, 'formules', p_id);
  if p ? 'date_ids' then v_dates := billet.ids(p_billetterie, 'dates', p->'date_ids'); end if;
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
  if v_dates is not null then
    delete from billet.formules_dates where formule_id = v_id;
    insert into billet.formules_dates (date_id, formule_id) select unnest(v_dates), v_id;
  end if;
  return billet.catalogue(p_billetterie);
end $$;

-- Suppression : « date » remplace « jauge » (toujours possible : la date est retirée des formules)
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

-- Ordre d'affichage : tarifs, options, questions, formules (les dates suivent leur début)
create or replace function public.billet_admin_ordonner(p_billetterie uuid, p_type text, p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t text := case p_type when 'tarif' then 'tarifs' when 'option' then 'options' when 'question' then 'questions'
  when 'formule' then 'formules' end;
begin
  if t is null then raise exception 'Type inconnu.' using errcode = '22023'; end if;
  perform billet.controler(p_billetterie, t, null);
  execute format('update billet.%I x set ordre = o.n from unnest($1) with ordinality as o(id, n) where x.id = o.id and x.billetterie_id = $2', t)
    using p_ids, p_billetterie;
  return billet.catalogue(p_billetterie);
end $$;

-- Page publique : chaque formule avec ses dates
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

revoke all on function public.billet_admin_date_enregistrer(uuid, uuid, jsonb) from public, anon;
grant execute on function public.billet_admin_date_enregistrer(uuid, uuid, jsonb) to authenticated;
