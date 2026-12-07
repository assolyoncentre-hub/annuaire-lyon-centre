-- [module billet] Migration « billet_quota_par_tarif » : le quota d'un tarif est commun à toutes les formules.
-- Un tarif de la grille des prix (« PMR ») existe une fois par formule (PMR en Vendredi seul, en Samedi + Dimanche…).
-- Son quota (« PMR : 10 ») vaut désormais pour l'ensemble : les billets de tous les tarifs du même nom d'une
-- billetterie comptent ensemble. Le quota reste dans tarifs.quantite_max (et l'affichage du reste dans
-- quantite_restante_affichee), recopié à l'identique sur chacun de ces tarifs par le déclencheur quota_par_nom.
-- billet_evenement et billet_commander n'ont pas à changer : ils lisent billet.places_prises(billetterie, tarif), qui
-- compte maintenant les billets de tous les tarifs du même nom ; un déclencheur sur les billets vérifie le quota billet
-- par billet (plusieurs tarifs du même nom dans une seule commande).

-- 1. Places prises : avec un tarif, celles de tous les tarifs du même nom de la billetterie
create or replace function billet.places_prises(p_billetterie uuid, p_tarif uuid default null)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer
  from billet.participants p join billet.commandes c on c.id = p.commande_id
  where c.billetterie_id = p_billetterie
    and (p_tarif is null or p.tarif_id in (
      select u.id from billet.tarifs t join billet.tarifs u on u.billetterie_id = t.billetterie_id and u.nom = t.nom
      where t.id = p_tarif))
    and (p.etat in ('valide', 'hors_ligne') or (p.etat = 'en_attente' and c.etat = 'en_attente' and c.expire_le > now()));
$$;
revoke all on function billet.places_prises(uuid, uuid) from public, anon, authenticated;

-- 2. Quotas existants harmonisés : pour chaque nom, le plus grand quota (aucun quota si l'un des tarifs n'en a pas)
update billet.tarifs t set
  quantite_max = g.quantite_max,
  quantite_restante_affichee = g.affichee
from (
  select billetterie_id, nom,
    case when bool_and(quantite_max is not null) then max(quantite_max) end as quantite_max,
    bool_or(quantite_restante_affichee) as affichee
  from billet.tarifs group by billetterie_id, nom
) g
where g.billetterie_id = t.billetterie_id and g.nom = t.nom
  and (t.quantite_max is distinct from g.quantite_max or t.quantite_restante_affichee is distinct from g.affichee);

-- 3. Un seul quota par nom : un tarif nouveau ou renommé reprend celui des tarifs de son nom ; un quota changé est
-- recopié sur eux. Les mises à jour faites ici ne relancent pas le déclencheur (pg_trigger_depth).
create or replace function billet.quota_par_nom()
returns trigger language plpgsql security definer set search_path = '' as $$
declare g billet.tarifs;
begin
  if pg_trigger_depth() > 1 then return null; end if;
  select * into g from billet.tarifs
  where billetterie_id = new.billetterie_id and nom = new.nom and id <> new.id order by id limit 1;
  if g.id is null then return null; end if;
  if tg_op = 'INSERT' or new.nom is distinct from old.nom then
    update billet.tarifs set quantite_max = g.quantite_max, quantite_restante_affichee = g.quantite_restante_affichee
    where id = new.id;
  else
    update billet.tarifs set quantite_max = new.quantite_max, quantite_restante_affichee = new.quantite_restante_affichee
    where billetterie_id = new.billetterie_id and nom = new.nom and id <> new.id;
  end if;
  return null;
end $$;
revoke all on function billet.quota_par_nom() from public, anon, authenticated;
drop trigger if exists quota_par_nom on billet.tarifs;
create trigger quota_par_nom after insert or update of nom, quantite_max, quantite_restante_affichee on billet.tarifs
  for each row execute function billet.quota_par_nom();

-- 4. Chaque nouveau billet : il reste une place dans le quota commun de son tarif
create or replace function billet.controler_quota_tarif()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t billet.tarifs;
begin
  select * into t from billet.tarifs where id = new.tarif_id;
  if t.quantite_max is not null and billet.places_prises(t.billetterie_id, t.id) + 1 > t.quantite_max then
    raise exception 'Il ne reste plus assez de billets « % ».', t.nom using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function billet.controler_quota_tarif() from public, anon, authenticated;
drop trigger if exists controler_quota_tarif on billet.participants;
create trigger controler_quota_tarif before insert on billet.participants
  for each row execute function billet.controler_quota_tarif();
