-- [module billet] Migration « billet_commande_vider » : « Vider la commande » sur l'écran « Commande en attente de
-- paiement ». L'acheteur abandonne sa commande non payée : elle passe à « annulée », ses places et son code promo sont
-- libérés tout de suite (places_prises et les utilisations ne comptent que les commandes en attente ou validées).
-- Appelée seulement par la fonction Edge billet-paiement (action « annuler »), avec la clé de service, après avoir fermé
-- côté Stripe les pages de paiement encore ouvertes : une commande annulée ne peut donc plus être payée.
create or replace function public.billet_commande_annuler(p_jeton text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c billet.commandes;
begin
  select * into c from billet.commandes where jeton = p_jeton for update;
  if not found then raise exception 'Commande introuvable.' using errcode = 'P0002'; end if;
  if c.etat = 'validee' then raise exception 'Cette commande est déjà payée.' using errcode = 'P0001'; end if;
  if c.etat in ('en_attente', 'expiree') then
    -- Paiement encore ouvert (la fonction Edge le ferme d'abord) : refusée
    if exists (select 1 from billet.paiements p where p.commande_id = c.id and p.etat = 'en_attente') then
      raise exception 'Un paiement est en cours pour cette commande.' using errcode = 'P0001'; end if;
    update billet.participants set etat = 'annule' where commande_id = c.id and etat = 'en_attente';
    update billet.commandes set etat = 'annulee', expire_le = null where id = c.id returning * into c;
  end if;
  return jsonb_build_object('numero', c.numero, 'etat', c.etat);
end $$;
revoke all on function public.billet_commande_annuler(text) from public, anon, authenticated;
grant execute on function public.billet_commande_annuler(text) to service_role;
