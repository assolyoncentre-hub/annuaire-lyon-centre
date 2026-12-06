-- [module billet] Migration « billet_fonctions_paiement » : paiement par carte avec Stripe Checkout (lot 5).
-- Ces fonctions ne sont appelées que par la fonction Edge billet-paiement, avec la clé de service : ni le public ni
-- les comptes connectés n'y ont accès. La fonction Edge parle à Stripe ; la base garde l'état des paiements.

-- Commande à payer, par son lien secret : prolonge la réservation pendant le paiement (la page Stripe reste ouverte
-- 30 minutes au moins). Refusée si elle est déjà payée, annulée ou expirée.
create or replace function public.billet_paiement_ouvrir(p_jeton text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c billet.commandes; b billet.billetteries;
begin
  select * into c from billet.commandes where jeton = p_jeton for update;
  if not found then raise exception 'Commande introuvable.' using errcode = 'P0002'; end if;
  if c.etat = 'validee' then raise exception 'Cette commande est déjà payée.' using errcode = 'P0001'; end if;
  if c.etat <> 'en_attente' or c.expire_le <= now() then
    raise exception 'Cette commande a expiré : refaites-la depuis la page de l''événement.' using errcode = 'P0001'; end if;
  if c.total_centimes <= 0 then raise exception 'Rien à payer.' using errcode = 'P0001'; end if;
  update billet.commandes set expire_le = greatest(expire_le, now() + interval '35 minutes') where id = c.id returning * into c;
  select * into b from billet.billetteries where id = c.billetterie_id;
  return jsonb_build_object('id', c.id, 'numero', c.numero, 'jeton', c.jeton, 'total_centimes', c.total_centimes,
    'payeur_email', c.payeur_email, 'billetterie_nom', b.nom, 'billetterie_slug', b.slug, 'expire_le', c.expire_le,
    'billets', (select count(*) from billet.participants where commande_id = c.id));
end $$;

-- Session Stripe créée pour cette commande
create or replace function public.billet_paiement_session(p_jeton text, p_session text, p_montant integer)
returns void language plpgsql security definer set search_path = '' as $$
declare c billet.commandes;
begin
  select * into c from billet.commandes where jeton = p_jeton;
  if not found then raise exception 'Commande introuvable.' using errcode = 'P0002'; end if;
  insert into billet.paiements (commande_id, montant_centimes, moyen, en_ligne, etat, stripe_session)
  values (c.id, p_montant, 'carte', true, 'en_attente', p_session);
end $$;

-- Sessions en attente d'une commande (pour vérifier auprès de Stripe au retour de la page de paiement)
create or replace function public.billet_paiement_sessions(p_jeton text)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.stripe_session order by p.cree_le desc), '{}')
  from billet.paiements p join billet.commandes c on c.id = p.commande_id
  where c.jeton = p_jeton and p.etat = 'en_attente' and p.stripe_session is not null;
$$;

-- Paiement confirmé par Stripe (webhook ou vérification au retour) : la commande et ses billets sont validés.
-- Sans effet si c'est déjà fait. Validée même si la réservation avait expiré entre-temps : la personne a payé.
create or replace function public.billet_paiement_confirmer(p_session text, p_stripe_paiement text, p_montant integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare pa billet.paiements; c billet.commandes;
begin
  select * into pa from billet.paiements where stripe_session = p_session for update;
  if not found then raise exception 'Paiement inconnu.' using errcode = 'P0002'; end if;
  select * into c from billet.commandes where id = pa.commande_id for update;
  if pa.etat <> 'paye' then
    update billet.paiements set etat = 'paye', paye_le = now(), stripe_paiement = p_stripe_paiement,
      montant_centimes = coalesce(p_montant, montant_centimes) where id = pa.id;
  end if;
  if c.etat in ('en_attente', 'expiree') then
    if p_montant is not null and p_montant < c.total_centimes then
      raise warning 'billet : commande % payée % au lieu de %', c.numero, p_montant, c.total_centimes;
    end if;
    update billet.participants set etat = 'valide' where commande_id = c.id and etat = 'en_attente';
    update billet.commandes set etat = 'validee', expire_le = null where id = c.id returning * into c;
  end if;
  return jsonb_build_object('numero', c.numero, 'etat', c.etat);
end $$;

-- Session Stripe expirée ou abandonnée : le paiement est noté refusé (la réservation suit son propre délai)
create or replace function public.billet_paiement_abandonne(p_session text)
returns void language sql security definer set search_path = '' as $$
  update billet.paiements set etat = 'refuse' where stripe_session = p_session and etat = 'en_attente';
$$;

do $$
declare f text;
begin
  foreach f in array array['billet_paiement_ouvrir(text)', 'billet_paiement_session(text, text, integer)', 'billet_paiement_sessions(text)',
    'billet_paiement_confirmer(text, text, integer)', 'billet_paiement_abandonne(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
