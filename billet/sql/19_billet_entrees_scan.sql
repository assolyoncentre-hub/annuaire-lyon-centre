-- [module billet] Migration « billet_entrees_scan » : contrôle des entrées (application Entrées), lot 3 : le bénévole scanne.
-- Chaque scan (QR, code court tapé, ou participant choisi dans la recherche) est un passage, décidé par la base :
--   vert   : billet payé (ou ajouté à la main), valable aujourd'hui, jamais entré : l'entrée est notée sur le billet
--            (participants.controle_le, controle_par = prénom du bénévole) ;
--   orange : déjà entré (une seule entrée par billet) ; « laisse » si le bénévole le laisse entrer quand même ;
--   rouge  : inconnu, autre événement, annulé ou remboursé, paiement non terminé, ou pas valable aujourd'hui (la formule
--            du billet ne couvre aucune date d'aujourd'hui, heure de Paris).
-- Un passage porte un identifiant choisi par le téléphone : renvoyé deux fois (réseau coupé), il n'est noté qu'une fois.
-- Le bénévole ne voit que ses propres passages, et peut annuler une entrée qu'il a validée.

create table if not exists billet.passages (
  id uuid primary key,
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  participant_id uuid references billet.participants on delete cascade,
  benevole_id uuid references billet.benevoles on delete set null,
  par text not null,
  le timestamptz not null default now(),
  recu_le timestamptz not null default now(),
  resultat text not null check (resultat in ('vert', 'orange', 'laisse', 'rouge')),
  raison text check (raison in ('deja_entre', 'autre_jour', 'annule', 'non_paye', 'autre_evenement', 'inconnu')),
  mode text not null check (mode in ('scan', 'code', 'recherche')),
  hors_ligne boolean not null default false,
  annule_le timestamptz,
  annule_par text
);
create index if not exists passages_billetterie on billet.passages (billetterie_id, le);
create index if not exists passages_participant on billet.passages (participant_id);
create index if not exists passages_benevole on billet.passages (benevole_id);
alter table billet.passages enable row level security;
revoke all on billet.passages from public, anon, authenticated;

-- Bénévole dont le téléphone a ce jeton, toujours dans l'équipe d'un contrôle ouvert, aux dates de l'événement
create or replace function billet.benevole_actif(p_jeton text)
returns billet.benevoles language plpgsql stable security definer set search_path = '' as $$
declare v billet.benevoles; b billet.billetteries;
begin
  select * into v from billet.benevoles where jeton = p_jeton and length(p_jeton) >= 32 and retire_le is null;
  if found then select * into b from billet.billetteries where id = v.billetterie_id; end if;
  if v.id is null or not exists (select 1 from billet.controles k where k.billetterie_id = b.id and k.ferme_le is null)
     or not billet.code_dans_les_dates(b) then
    raise exception 'Vous ne faites plus partie de l''équipe.' using errcode = '42501';
  end if;
  return v;
end $$;
revoke all on function billet.benevole_actif(text) from public, anon, authenticated;

-- Le billet est-il valable aujourd'hui ? Sans formule, ou formule sans dates : tous les jours de l'événement
create or replace function billet.valable_aujourdhui(p_tarif uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from billet.tarifs t join billet.formules_dates fd on fd.formule_id = t.formule_id where t.id = p_tarif)
    or exists (select 1 from billet.tarifs t join billet.formules_dates fd on fd.formule_id = t.formule_id join billet.dates d on d.id = fd.date_id
               where t.id = p_tarif and (now() at time zone 'Europe/Paris')::date
                 between (d.debut at time zone 'Europe/Paris')::date and (coalesce(d.fin, d.debut) at time zone 'Europe/Paris')::date);
$$;
revoke all on function billet.valable_aujourdhui(uuid) from public, anon, authenticated;

-- Ce qu'un bénévole voit d'un billet : jamais d'e-mail, de téléphone, de montant ni de réponse aux questions
create or replace function billet.billet_vu(p_participant uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom, 'etat', p.etat,
    'numero', c.numero, 'payeur', c.payeur_prenom || ' ' || c.payeur_nom, 'entre_le', p.controle_le, 'entre_par', p.controle_par,
    'options', (select coalesce(jsonb_agg(jsonb_build_object('nom', o.nom, 'icone', o.icone) order by o.ordre, o.nom), '[]'::jsonb)
                from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id),
    'jours', (select coalesce(jsonb_agg(d.nom order by d.debut), '[]'::jsonb) from billet.formules_dates fd join billet.dates d on d.id = fd.date_id
              where fd.formule_id = t.formule_id))
  from billet.participants p join billet.commandes c on c.id = p.commande_id join billet.tarifs t on t.id = p.tarif_id
  left join billet.formules f on f.id = t.formule_id
  where p.id = p_participant;
$$;
revoke all on function billet.billet_vu(uuid) from public, anon, authenticated;

-- Passage déjà noté : sa réponse
create or replace function billet.reponse_passage(x billet.passages)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', x.id, 'resultat', x.resultat, 'raison', x.raison, 'le', x.le, 'annule', x.annule_le is not null,
    'billet', case when x.participant_id is not null then billet.billet_vu(x.participant_id) end);
$$;
revoke all on function billet.reponse_passage(billet.passages) from public, anon, authenticated;

-- Scan d'un billet. p : { id (uuid du téléphone), qr | code | participant, laisser (orange : laisser entrer quand même) }
create or replace function public.billet_entrees_passer(p_jeton text, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v billet.benevoles := billet.benevole_actif(p_jeton);
  x billet.passages; pa billet.participants; c billet.commandes;
  pid uuid := coalesce((p->>'id')::uuid, gen_random_uuid());
  mode text := case when p ? 'qr' then 'scan' when p ? 'code' then 'code' else 'recherche' end;
  res text; rai text; autre text;
begin
  select * into x from billet.passages where id = pid;
  if found then
    if x.benevole_id is distinct from v.id then raise exception 'Passage inconnu.'; end if;
    return billet.reponse_passage(x);
  end if;
  update billet.benevoles set vu_le = now() where id = v.id;
  -- Le billet scanné, tapé ou choisi (verrouillé : deux portes en même temps, le premier gagne)
  if mode = 'scan' then
    select * into pa from billet.participants where code_qr = btrim(p->>'qr') for update;
  elsif mode = 'code' then
    select * into pa from billet.participants where code_court = upper(regexp_replace(p->>'code', '[^0-9A-Za-z]', '', 'g')) for update;
  else
    select pp.* into pa from billet.participants pp join billet.commandes cc on cc.id = pp.commande_id
    where pp.id = (p->>'participant')::uuid and cc.billetterie_id = v.billetterie_id for update of pp;
  end if;
  if pa.id is not null then select * into c from billet.commandes where id = pa.commande_id; end if;
  if pa.id is null then res := 'rouge'; rai := 'inconnu';
  elsif c.billetterie_id <> v.billetterie_id then
    res := 'rouge'; rai := 'autre_evenement';
    select nom into autre from billet.billetteries where id = c.billetterie_id;
    pa := null;
  elsif pa.etat in ('annule', 'rembourse') then res := 'rouge'; rai := 'annule';
  elsif pa.etat = 'en_attente' then res := 'rouge'; rai := 'non_paye';
  elsif pa.controle_le is not null then
    res := case when coalesce((p->>'laisser')::boolean, false) then 'laisse' else 'orange' end; rai := 'deja_entre';
  elsif not billet.valable_aujourdhui(pa.tarif_id) then res := 'rouge'; rai := 'autre_jour';
  else
    res := 'vert';
    update billet.participants set controle_le = now(), controle_par = v.prenom where id = pa.id;
  end if;
  insert into billet.passages (id, billetterie_id, participant_id, benevole_id, par, resultat, raison, mode)
  values (pid, v.billetterie_id, pa.id, v.id, v.prenom, res, rai, mode) returning * into x;
  -- Orange : quand et par qui le billet est entré (avant ce passage)
  return billet.reponse_passage(x) || jsonb_build_object('autre_evenement', autre,
    'deja', case when rai = 'deja_entre' then jsonb_build_object('le', pa.controle_le, 'par', pa.controle_par) end);
end $$;

-- Annule une entrée que j'ai validée (erreur) : le billet redevient « jamais entré » s'il n'a pas d'autre entrée
create or replace function public.billet_entrees_annuler(p_jeton text, p_passage uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v billet.benevoles := billet.benevole_actif(p_jeton); x billet.passages;
begin
  update billet.passages set annule_le = now(), annule_par = v.prenom
  where id = p_passage and benevole_id = v.id and resultat in ('vert', 'laisse') and annule_le is null returning * into x;
  if not found then raise exception 'Cette entrée ne peut pas être annulée.'; end if;
  if x.resultat = 'vert' and not exists (select 1 from billet.passages y where y.participant_id = x.participant_id and y.resultat = 'vert' and y.annule_le is null) then
    update billet.participants set controle_le = null, controle_par = null where id = x.participant_id;
  end if;
  return billet.reponse_passage(x);
end $$;

-- Mes entrées : les passages de ce téléphone, les plus récents d'abord ; entrees : billets que j'ai fait entrer
create or replace function public.billet_entrees_mes_entrees(p_jeton text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v billet.benevoles := billet.benevole_actif(p_jeton);
begin
  return jsonb_build_object(
    'entrees', (select count(*) from billet.passages x where x.benevole_id = v.id and x.resultat = 'vert' and x.annule_le is null),
    'passages', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'le', x.le, 'resultat', x.resultat, 'raison', x.raison, 'mode', x.mode,
        'annule', x.annule_le is not null, 'participant', x.participant_id, 'prenom', pp.prenom, 'nom', pp.nom,
        'options', (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb) from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = pp.id)
      ) order by x.le desc)
      from (select * from billet.passages y where y.benevole_id = v.id order by y.le desc limit 300) x
      left join billet.participants pp on pp.id = x.participant_id), '[]'::jsonb));
end $$;

-- Minuscules sans accents, pour chercher un nom
create or replace function billet.plat(t text)
returns text language sql immutable set search_path = '' as $$
  select translate(lower(coalesce(t, '')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ', 'aaaaaaceeeeiiiinooooouuuuyyoa');
$$;

-- Recherche (billet oublié) : nom du participant ou du payeur, numéro de commande, code court ; 30 billets au plus
create or replace function public.billet_entrees_chercher(p_jeton text, p_texte text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v billet.benevoles := billet.benevole_actif(p_jeton); q text := billet.plat(btrim(p_texte));
begin
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(billet.billet_vu(s.id) order by s.nom, s.prenom) from (
    select p.id, p.nom, p.prenom from billet.participants p join billet.commandes c on c.id = p.commande_id
    where c.billetterie_id = v.billetterie_id and p.etat in ('valide', 'hors_ligne', 'annule', 'rembourse')
      and (billet.plat(p.prenom || ' ' || p.nom) like '%' || q || '%' or billet.plat(p.nom || ' ' || p.prenom) like '%' || q || '%'
        or billet.plat(c.payeur_prenom || ' ' || c.payeur_nom) like '%' || q || '%' or billet.plat(c.payeur_nom || ' ' || c.payeur_prenom) like '%' || q || '%'
        or c.numero::text = regexp_replace(q, '\D', '', 'g') or p.code_court = upper(regexp_replace(q, '[^0-9a-z]', '', 'g')))
    order by p.nom, p.prenom limit 30) s), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['billet_entrees_passer(text, jsonb)', 'billet_entrees_annuler(text, uuid)', 'billet_entrees_mes_entrees(text)', 'billet_entrees_chercher(text, text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
revoke all on function billet.plat(text) from public, anon, authenticated;
