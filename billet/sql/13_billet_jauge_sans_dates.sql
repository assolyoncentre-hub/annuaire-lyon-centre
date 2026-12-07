-- [module billet] Migration « billet_jauge_sans_dates » : la jauge totale ne sert qu'aux billetteries sans dates.
-- Avec des dates, ce sont leurs places qui limitent ; la jauge totale n'apparaît plus dans le back-office et la page
-- d'achat l'ignore. Ici : on la remet à vide là où il y a des dates, la base refuse d'en fixer une sur une billetterie
-- qui a des dates, et l'ajout d'une première date la remet à vide.

update billet.billetteries b set jauge = null
where b.jauge is not null and exists (select 1 from billet.dates d where d.billetterie_id = b.id);

-- Pas de jauge sur une billetterie qui a des dates
create or replace function billet.controler_jauge_sans_dates()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.jauge is not null and exists (select 1 from billet.dates d where d.billetterie_id = new.id) then
    raise exception 'billetteries_jauge_dates';
  end if;
  return new;
end;
$$;
drop trigger if exists jauge_sans_dates on billet.billetteries;
create trigger jauge_sans_dates before insert or update of jauge on billet.billetteries
  for each row execute function billet.controler_jauge_sans_dates();

-- Première date ajoutée : la jauge totale est remise à vide
create or replace function billet.retirer_jauge_avec_dates()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update billet.billetteries set jauge = null where id = new.billetterie_id and jauge is not null;
  return new;
end;
$$;
revoke all on function billet.retirer_jauge_avec_dates() from public, anon, authenticated;
drop trigger if exists retirer_jauge on billet.dates;
create trigger retirer_jauge after insert on billet.dates
  for each row execute function billet.retirer_jauge_avec_dates();
