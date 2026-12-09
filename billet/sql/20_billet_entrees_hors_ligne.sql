-- [module billet] Migration « billet_entrees_hors_ligne » : contrôle des entrées (application Entrées), lot 4 : mode déconnecté.
-- Le téléphone du bénévole télécharge la liste des billets de l'événement (et la remet à jour chaque minute) : sans
-- réseau, il décide lui-même vert, orange ou rouge, garde ses passages et les envoie dès que le réseau revient.
-- La liste ne contient pas les QR ni les codes courts eux-mêmes, seulement leur empreinte SHA-256 : un téléphone
-- perdu ne permet pas de fabriquer des billets. Jamais d'e-mail, de téléphone, de montant ni de réponse aux questions.
-- À l'envoi, un billet que le téléphone a fait entrer alors qu'il était déjà entré par une autre porte (deux téléphones
-- hors ligne en même temps) est marqué « doublon », signalé à l'organisateur.

alter table billet.passages add column if not exists doublon boolean not null default false;

-- Liste des billets de l'événement, pour décider sans réseau
create or replace function public.billet_entrees_liste(p_jeton text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v billet.benevoles := billet.benevole_actif(p_jeton);
begin
  update billet.benevoles set vu_le = now() where id = v.id;
  return jsonb_build_object('maj', now(), 'billets', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'h', encode(extensions.digest(p.code_qr, 'sha256'), 'hex'), 'c', encode(extensions.digest(p.code_court, 'sha256'), 'hex'),
      'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom, 'etat', p.etat,
      'numero', c.numero, 'payeur', c.payeur_prenom || ' ' || c.payeur_nom, 'entre_le', p.controle_le, 'entre_par', p.controle_par,
      'options', (select coalesce(jsonb_agg(jsonb_build_object('nom', o.nom, 'icone', o.icone) order by o.ordre, o.nom), '[]'::jsonb)
                  from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id),
      'jours', (select coalesce(jsonb_agg(d.nom order by d.debut), '[]'::jsonb) from billet.formules_dates fd join billet.dates d on d.id = fd.date_id
                where fd.formule_id = t.formule_id),
      -- Jours (heure de Paris) où le billet est valable : vide = tous les jours de l'événement
      'periodes', (select coalesce(jsonb_agg(jsonb_build_array(to_char(d.debut at time zone 'Europe/Paris', 'YYYY-MM-DD'),
                    to_char(coalesce(d.fin, d.debut) at time zone 'Europe/Paris', 'YYYY-MM-DD')) order by d.debut), '[]'::jsonb)
                   from billet.formules_dates fd join billet.dates d on d.id = fd.date_id where fd.formule_id = t.formule_id)
    ))
    from billet.participants p join billet.commandes c on c.id = p.commande_id join billet.tarifs t on t.id = p.tarif_id
    left join billet.formules f on f.id = t.formule_id
    where c.billetterie_id = v.billetterie_id and (p.etat <> 'en_attente' or (c.etat = 'en_attente' and c.expire_le > now()))), '[]'::jsonb));
end $$;

-- Envoi des passages décidés hors ligne (et des entrées annulées hors ligne).
-- p : { passages: [{ id, participant, mode, le, resultat, raison }], annulations: [id de passage] }
-- Un passage déjà reçu (même identifiant) est ignoré : l'envoi peut être refait sans risque.
create or replace function public.billet_entrees_envoyer(p_jeton text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v billet.benevoles := billet.benevole_actif(p_jeton);
  e jsonb; pa billet.participants; x billet.passages; pid uuid; le timestamptz; res text; dbl boolean; n integer := 0; nd integer := 0;
begin
  update billet.benevoles set vu_le = now() where id = v.id;
  for e in select * from jsonb_array_elements(coalesce(p->'passages', '[]'::jsonb)) loop
    pid := (e->>'id')::uuid;
    continue when exists (select 1 from billet.passages y where y.id = pid);
    res := e->>'resultat';
    if res not in ('vert', 'orange', 'laisse', 'rouge') then continue; end if;
    le := least(greatest(coalesce((e->>'le')::timestamptz, now()), now() - interval '3 days'), now());
    pa := null; dbl := false;
    select pp.* into pa from billet.participants pp join billet.commandes cc on cc.id = pp.commande_id
    where pp.id = (e->>'participant')::uuid and cc.billetterie_id = v.billetterie_id for update of pp;
    if pa.id is not null and res in ('vert', 'laisse') then
      if pa.controle_le is null then
        update billet.participants set controle_le = le, controle_par = v.prenom where id = pa.id;
      elsif res = 'vert' then
        dbl := true; nd := nd + 1;
      end if;
    end if;
    insert into billet.passages (id, billetterie_id, participant_id, benevole_id, par, le, resultat, raison, mode, hors_ligne, doublon)
    values (pid, v.billetterie_id, pa.id, v.id, v.prenom, le, res,
      case when e->>'raison' in ('deja_entre', 'autre_jour', 'annule', 'non_paye', 'autre_evenement', 'inconnu') then e->>'raison' end,
      case when e->>'mode' in ('scan', 'code', 'recherche') then e->>'mode' else 'scan' end, true, dbl);
    n := n + 1;
  end loop;
  for e in select * from jsonb_array_elements(coalesce(p->'annulations', '[]'::jsonb)) loop
    update billet.passages set annule_le = now(), annule_par = v.prenom
    where id = (e #>> '{}')::uuid and benevole_id = v.id and resultat in ('vert', 'laisse') and annule_le is null returning * into x;
    if found and x.resultat = 'vert' and not exists (select 1 from billet.passages y where y.participant_id = x.participant_id and y.resultat = 'vert' and y.annule_le is null) then
      update billet.participants set controle_le = null, controle_par = null where id = x.participant_id;
    end if;
  end loop;
  return jsonb_build_object('recus', n, 'doublons', nd);
end $$;

do $$
declare f text;
begin
  foreach f in array array['billet_entrees_liste(text)', 'billet_entrees_envoyer(text, jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
