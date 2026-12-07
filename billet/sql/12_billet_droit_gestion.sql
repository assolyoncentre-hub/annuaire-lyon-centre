-- [module billet] Migration « billet_droit_gestion » : la gestion de la billetterie devient un droit à part, celui de
-- l'onglet « Billetterie » de l'annuaire. Il n'appartient plus d'office aux administrateurs de l'annuaire : seuls les
-- comptes inscrits dans billet.gestionnaires gèrent les billetteries (toutes, ou celles de leur ligne).
-- Le droit est donné ici au seul compte qui a déjà le droit « billetteries » (onglet CLC) ; son adresse est lue en base
-- (dépôt public : aucune adresse dans le code). Ensuite, les deux droits restent indépendants.

insert into billet.gestionnaires (email, billetterie_id, ajoute_par)
select lower(btrim(a.email)), null, 'migration billet_droit_gestion' from public.acces a
where a.billetteries and not exists (select 1 from public.comptes_desactives d where lower(d.email) = lower(btrim(a.email)))
on conflict do nothing;

-- Peut gérer cette billetterie (p_billetterie vide : toutes, c'est-à-dire créer) ? Plus d'exception pour les
-- administrateurs de l'annuaire.
create or replace function billet.peut_gerer(p_billetterie uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from billet.gestionnaires g
    where g.email = lower(auth.jwt() ->> 'email')
      and (g.billetterie_id is null or g.billetterie_id = p_billetterie)
      and not exists (select 1 from public.comptes_desactives d where lower(d.email) = g.email)
  );
$$;
revoke all on function billet.peut_gerer(uuid) from public, anon, authenticated;

-- Droit de la personne connectée, qui affiche l'onglet « Billetterie » : « toutes » (gère toutes les billetteries et
-- en crée), « gestionnaire » (certaines billetteries seulement), sinon rien. Compte désactivé : rien.
create or replace function public.billet_mon_droit()
returns text language sql stable security definer set search_path = '' as $$
  select case
    when bool_or(g.billetterie_id is null) then 'toutes'
    when count(*) > 0 then 'gestionnaire'
  end
  from billet.gestionnaires g
  where g.email = lower(auth.jwt() ->> 'email')
    and not exists (select 1 from public.comptes_desactives d where lower(d.email) = g.email);
$$;
revoke all on function public.billet_mon_droit() from public, anon;
grant execute on function public.billet_mon_droit() to authenticated;
