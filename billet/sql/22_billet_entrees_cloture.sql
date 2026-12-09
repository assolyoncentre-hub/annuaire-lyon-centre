-- [module billet] Migration « billet_entrees_cloture » : contrôle des entrées (application Entrées), lot 6 : clôture et bilan.
--   billet_entrees_fermer     : l'organisateur ferme le contrôle ; le code ne marche plus, et les téléphones des bénévoles,
--                               qui ne font plus partie de l'équipe (billet.benevole_actif), effacent la liste des billets ;
--   billet_entrees_absents    : billets payés (ou ajoutés à la main) jamais entrés, pour le bilan ;
--   billet_admin_participants : liste des participants du back-office, avec leur entrée, et « absent » une fois le
--                               contrôle fermé (pas d'export).

-- Ferme le contrôle des entrées (on peut le rouvrir : un nouveau code est alors créé)
create or replace function public.billet_entrees_fermer(p_billetterie uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform billet.admin_evenement_requis(p_billetterie);
  update billet.controles set ferme_le = now(), ferme_par = lower(auth.jwt() ->> 'email')
  where billetterie_id = p_billetterie and ferme_le is null;
  if not found then raise exception 'Le contrôle des entrées n''est pas ouvert.'; end if;
  return billet.equipe(p_billetterie);
end $$;

-- Absents : billets valables jamais entrés (après coup ; pendant l'événement, ce sont les billets pas encore entrés)
create or replace function public.billet_entrees_absents(p_billetterie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform billet.admin_evenement_requis(p_billetterie);
  return coalesce((select jsonb_agg(billet.billet_vu(s.id) order by s.nom, s.prenom) from (
    select p.id, p.nom, p.prenom from billet.participants p join billet.commandes c on c.id = p.commande_id
    where c.billetterie_id = p_billetterie and p.etat in ('valide', 'hors_ligne') and p.controle_le is null) s), '[]'::jsonb);
end $$;

-- Back-office : participants de la billetterie et leur entrée (gestionnaires)
create or replace function public.billet_admin_participants(p_billetterie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare ferme boolean;
begin
  if p_billetterie is null or not billet.peut_gerer(p_billetterie) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  select k.ferme_le is not null into ferme from billet.controles k where k.billetterie_id = p_billetterie;
  return jsonb_build_object(
    'controle', (select jsonb_build_object('ouvert', k.ferme_le is null, 'ferme_le', k.ferme_le) from billet.controles k where k.billetterie_id = p_billetterie),
    'participants', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom,
        'numero', c.numero, 'payeur', c.payeur_prenom || ' ' || c.payeur_nom, 'etat', p.etat, 'entre_le', p.controle_le, 'entre_par', p.controle_par,
        'absent', coalesce(ferme, false) and p.etat in ('valide', 'hors_ligne') and p.controle_le is null) order by p.nom, p.prenom)
      from billet.participants p join billet.commandes c on c.id = p.commande_id join billet.tarifs t on t.id = p.tarif_id
      left join billet.formules f on f.id = t.formule_id
      where c.billetterie_id = p_billetterie and p.etat in ('valide', 'hors_ligne', 'annule', 'rembourse')), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array['billet_entrees_fermer(uuid)', 'billet_entrees_absents(uuid)', 'billet_admin_participants(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;
