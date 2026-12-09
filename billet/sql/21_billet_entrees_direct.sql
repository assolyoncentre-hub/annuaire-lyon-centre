-- [module billet] Migration « billet_entrees_direct » : contrôle des entrées (application Entrées), lot 5 : l'organisateur
-- suit les entrées en direct (l'application relit ces fonctions toutes les quelques secondes).
--   billet_entrees_direct : billets entrés / vendus, attendus aujourd'hui, arrivées par jour et par quart d'heure,
--                           par formule, tarif et option, refus, alertes, entrées par bénévole, téléphones actifs ;
--   billet_entrees_fil    : les derniers passages de toutes les portes, et les alertes (entrée en double faite hors ligne,
--                           billet laissé entrer alors qu'il était déjà entré, billet d'un autre jour, billet inconnu
--                           ou d'un autre événement) ;
--   billet_entrees_orga_chercher, billet_entrees_orga_billet, billet_entrees_orga_annuler : recherche sur tous les
--                           participants, détail d'un billet et de ses passages, annulation de son entrée ;
--   billet_entrees_orga_scanner : l'organisateur scanne aussi, comme un bénévole de l'équipe (même téléphone).
-- Réservé aux administrateurs de l'événement (billet.est_admin_evenement).

-- Refus si je ne suis pas administrateur de l'événement
create or replace function billet.admin_evenement_requis(p_billetterie uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_billetterie is null or not billet.est_admin_evenement(p_billetterie) then
    raise exception 'Accès réservé aux administrateurs de l''événement.' using errcode = '42501';
  end if;
end $$;
revoke all on function billet.admin_evenement_requis(uuid) from public, anon, authenticated;

-- Un passage, tel que l'organisateur le voit dans le fil
create or replace function billet.passage_fil(x billet.passages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'le', x.le, 'resultat', x.resultat, 'raison', x.raison, 'mode', x.mode, 'hors_ligne', x.hors_ligne,
    'doublon', x.doublon, 'annule', x.annule_le is not null, 'par', x.par, 'participant', x.participant_id,
    'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom,
    'options', case when p.id is null then '[]'::jsonb else (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb)
                from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id) end)
  from (select 1) u left join billet.participants p on p.id = x.participant_id left join billet.tarifs t on t.id = p.tarif_id;
$$;
revoke all on function billet.passage_fil(billet.passages) from public, anon, authenticated;

-- Alerte : passage à signaler à l'organisateur
create or replace function billet.est_alerte(x billet.passages)
returns boolean language sql immutable set search_path = '' as $$
  select x.annule_le is null and (x.doublon or x.resultat = 'laisse' or coalesce(x.raison, '') in ('autre_jour', 'inconnu', 'autre_evenement'));
$$;
revoke all on function billet.est_alerte(billet.passages) from public, anon, authenticated;

-- Tableau de bord
create or replace function public.billet_entrees_direct(p_billetterie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform billet.admin_evenement_requis(p_billetterie);
  return (
    with b as (
      select p.id, p.controle_le, p.tarif_id, t.nom as tarif, t.ordre as tarif_ordre, f.nom as formule, f.ordre as formule_ordre
      from billet.participants p join billet.commandes c on c.id = p.commande_id join billet.tarifs t on t.id = p.tarif_id
      left join billet.formules f on f.id = t.formule_id
      where c.billetterie_id = p_billetterie and p.etat in ('valide', 'hors_ligne')
    ), x as (select * from billet.passages y where y.billetterie_id = p_billetterie)
    select jsonb_build_object(
      'maj', now(),
      'vendus', (select count(*) from b),
      'entres', (select count(*) from b where controle_le is not null),
      'attendus', (select count(*) from b where controle_le is null and billet.valable_aujourdhui(tarif_id)),
      'jours', coalesce((select jsonb_agg(jsonb_build_object('jour', j, 'n', n) order by j) from (
          select to_char(controle_le at time zone 'Europe/Paris', 'YYYY-MM-DD') j, count(*) n from b where controle_le is not null group by 1) s), '[]'::jsonb),
      'quarts', coalesce((select jsonb_agg(jsonb_build_object('q', q, 'n', n) order by q) from (
          select to_char(date_bin('15 minutes', controle_le at time zone 'Europe/Paris', timestamp '2000-01-01'), 'YYYY-MM-DD"T"HH24:MI') q, count(*) n
          from b where controle_le is not null group by 1) s), '[]'::jsonb),
      'formules', coalesce((select jsonb_agg(jsonb_build_object('nom', nom, 'vendus', v, 'entres', e) order by o, nom) from (
          select formule nom, min(formule_ordre) o, count(*) v, count(controle_le) e from b where formule is not null group by formule) s), '[]'::jsonb),
      'tarifs', coalesce((select jsonb_agg(jsonb_build_object('nom', nom, 'vendus', v, 'entres', e) order by o, nom) from (
          select tarif nom, min(tarif_ordre) o, count(*) v, count(controle_le) e from b group by tarif) s), '[]'::jsonb),
      'options', coalesce((select jsonb_agg(jsonb_build_object('nom', nom, 'icone', icone, 'vendus', v, 'entres', e) order by o, nom) from (
          select op.nom, op.icone, min(op.ordre) o, count(*) v, count(b.controle_le) e
          from b join billet.options_choisies oc on oc.participant_id = b.id join billet.options op on op.id = oc.option_id
          group by op.nom, op.icone) s), '[]'::jsonb),
      'refus', (select count(*) from x where resultat = 'rouge'),
      'laisses', (select count(*) from x where resultat = 'laisse' and annule_le is null),
      'alertes', (select count(*) from x where annule_le is null and (doublon or resultat = 'laisse' or coalesce(raison, '') in ('autre_jour', 'inconnu', 'autre_evenement'))),
      'benevoles', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'prenom', v.prenom, 'vu_le', v.vu_le,
            'entrees', (select count(*) from x where x.benevole_id = v.id and x.resultat = 'vert' and x.annule_le is null),
            'refus', (select count(*) from x where x.benevole_id = v.id and x.resultat = 'rouge'))
          order by v.vu_le desc) from billet.benevoles v where v.billetterie_id = p_billetterie and v.retire_le is null), '[]'::jsonb),
      'controle', (select jsonb_build_object('ouvert', k.ferme_le is null, 'ferme_le', k.ferme_le) from billet.controles k where k.billetterie_id = p_billetterie)
    ));
end $$;

-- Fil des entrées : les 100 derniers passages, et les alertes (50 au plus), les plus récents d'abord
create or replace function public.billet_entrees_fil(p_billetterie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform billet.admin_evenement_requis(p_billetterie);
  return jsonb_build_object('maj', now(),
    'alertes', coalesce((select jsonb_agg(billet.passage_fil(x) order by x.le desc) from billet.passages x where x.id in (
        select y.id from billet.passages y where y.billetterie_id = p_billetterie and billet.est_alerte(y) order by y.le desc limit 50)), '[]'::jsonb),
    'passages', coalesce((select jsonb_agg(billet.passage_fil(x) order by x.le desc) from billet.passages x where x.id in (
        select y.id from billet.passages y where y.billetterie_id = p_billetterie order by y.le desc limit 100)), '[]'::jsonb));
end $$;

-- Recherche sur tous les participants (nom du participant ou du payeur, n° de commande, code court) ; 30 au plus
create or replace function public.billet_entrees_orga_chercher(p_billetterie uuid, p_texte text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q text := billet.plat(btrim(p_texte));
begin
  perform billet.admin_evenement_requis(p_billetterie);
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(billet.billet_vu(s.id) order by s.nom, s.prenom) from (
    select p.id, p.nom, p.prenom from billet.participants p join billet.commandes c on c.id = p.commande_id
    where c.billetterie_id = p_billetterie and p.etat in ('valide', 'hors_ligne', 'annule', 'rembourse')
      and (billet.plat(p.prenom || ' ' || p.nom) like '%' || q || '%' or billet.plat(p.nom || ' ' || p.prenom) like '%' || q || '%'
        or billet.plat(c.payeur_prenom || ' ' || c.payeur_nom) like '%' || q || '%' or billet.plat(c.payeur_nom || ' ' || c.payeur_prenom) like '%' || q || '%'
        or c.numero::text = regexp_replace(q, '\D', '', 'g') or p.code_court = upper(regexp_replace(q, '[^0-9a-z]', '', 'g')))
    order by p.nom, p.prenom limit 30) s), '[]'::jsonb);
end $$;

-- Un billet de l'événement et tous ses passages
create or replace function public.billet_entrees_orga_billet(p_billetterie uuid, p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform billet.admin_evenement_requis(p_billetterie);
  if not exists (select 1 from billet.participants p join billet.commandes c on c.id = p.commande_id where p.id = p_participant and c.billetterie_id = p_billetterie) then
    raise exception 'Billet introuvable.';
  end if;
  return billet.billet_vu(p_participant) || jsonb_build_object('passages', coalesce((select jsonb_agg(billet.passage_fil(x) order by x.le desc)
    from billet.passages x where x.participant_id = p_participant), '[]'::jsonb));
end $$;

-- Annule l'entrée d'un billet (erreur d'un bénévole) : ses entrées sont annulées, le billet redevient « jamais entré »
create or replace function public.billet_entrees_orga_annuler(p_billetterie uuid, p_participant uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare moi text := lower(auth.jwt() ->> 'email');
begin
  perform billet.admin_evenement_requis(p_billetterie);
  if not exists (select 1 from billet.participants p join billet.commandes c on c.id = p.commande_id where p.id = p_participant and c.billetterie_id = p_billetterie) then
    raise exception 'Billet introuvable.';
  end if;
  update billet.passages set annule_le = now(), annule_par = moi
  where participant_id = p_participant and resultat in ('vert', 'laisse') and annule_le is null;
  update billet.participants set controle_le = null, controle_par = null where id = p_participant;
  return public.billet_entrees_orga_billet(p_billetterie, p_participant);
end $$;

-- L'organisateur scanne aussi : il rejoint l'équipe sans le code, avec son prénom Google (sinon le début de son adresse)
create or replace function public.billet_entrees_orga_scanner(p_billetterie uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b billet.billetteries; v billet.benevoles;
  prenom text := left(btrim(coalesce(nullif(btrim(auth.jwt() -> 'user_metadata' ->> 'given_name'), ''),
    initcap(split_part(split_part(auth.jwt() ->> 'email', '@', 1), '.', 1)))), 40);
begin
  perform billet.admin_evenement_requis(p_billetterie);
  select * into b from billet.billetteries where id = p_billetterie;
  if not exists (select 1 from billet.controles k where k.billetterie_id = b.id and k.ferme_le is null) then
    return jsonb_build_object('erreur', 'Ouvrez d''abord le contrôle des entrées.');
  end if;
  if not billet.code_dans_les_dates(b) then
    return jsonb_build_object('erreur', 'On ne peut scanner que de la veille de l''événement au lendemain de sa fin.');
  end if;
  insert into billet.benevoles (billetterie_id, prenom) values (b.id, coalesce(nullif(prenom, ''), 'Organisateur')) returning * into v;
  return jsonb_build_object('jeton', v.jeton, 'benevole', jsonb_build_object('id', v.id, 'prenom', v.prenom),
    'billetterie', jsonb_build_object('id', b.id, 'nom', b.nom, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree, 'couleur', b.couleur));
end $$;

do $$
declare f text;
begin
  foreach f in array array['billet_entrees_direct(uuid)', 'billet_entrees_fil(uuid)', 'billet_entrees_orga_chercher(uuid, text)',
    'billet_entrees_orga_billet(uuid, uuid)', 'billet_entrees_orga_annuler(uuid, uuid)', 'billet_entrees_orga_scanner(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
