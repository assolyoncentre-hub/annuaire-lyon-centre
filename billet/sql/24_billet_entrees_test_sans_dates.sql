-- [module billet] Contrôle des entrées : règle des dates du code d'équipe suspendue pour les essais (10 décembre 2026).
-- Le code d'équipe (et le scan, qui passe par la même fonction) marche à toute date, pas seulement de la veille du
-- premier jour au lendemain du dernier. La règle « billet valable aujourd'hui » (billet.valable_aujourdhui) ne change pas.
-- À remettre avant l'ouverture des entrées : réexécuter la définition de billet.code_dans_les_dates de 18_billet_entrees_equipe.sql.
create or replace function billet.code_dans_les_dates(b billet.billetteries)
returns boolean language sql stable set search_path = '' as $$
  select true;
$$;
revoke all on function billet.code_dans_les_dates(billet.billetteries) from public, anon, authenticated;
