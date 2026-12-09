-- [module billet] Migration « billet_code_court » : billet avec son QR et un code court, pour le contrôle des entrées.
-- Chaque billet (participant) reçoit un code court de 8 caractères, à taper quand le QR ne se lit pas (écran sombre,
-- papier froissé). Alphabet sans caractères ambigus (ni 0 / O, ni 1 / I / L).
-- billet_commande (version de 07_billet_formules_jauges.sql) renvoie en plus, pour chaque billet payé ou ajouté à la
-- main, le contenu de son QR (code_qr, déjà en base) et son code court ; rien pour un billet en attente ou annulé.

-- 1. Code court
create or replace function billet.nouveau_code_court()
returns text language plpgsql volatile set search_path = '' as $$
declare
  a constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  b bytea;
  c text;
begin
  loop
    b := extensions.gen_random_bytes(8);
    c := '';
    for i in 0..7 loop
      c := c || substr(a, 1 + get_byte(b, i) % 31, 1);
    end loop;
    exit when not exists (select 1 from billet.participants p where p.code_court = c);
  end loop;
  return c;
end $$;
revoke all on function billet.nouveau_code_court() from public;

alter table billet.participants add column if not exists code_court text;
update billet.participants set code_court = billet.nouveau_code_court() where code_court is null;
alter table billet.participants
  alter column code_court set default billet.nouveau_code_court(),
  alter column code_court set not null,
  add constraint participants_code_court_key unique (code_court);

-- 2. Commande vue par son acheteur : QR et code court des billets valables
create or replace function public.billet_commande(p_jeton text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', c.numero,
    'etat', case when c.etat = 'en_attente' and c.expire_le <= now() then 'expiree' else c.etat end,
    'total_centimes', c.total_centimes, 'reduction_centimes', c.reduction_centimes, 'don_centimes', c.don_centimes,
    'expire_le', c.expire_le, 'cree_le', c.cree_le,
    'payeur', jsonb_build_object('prenom', c.payeur_prenom, 'nom', c.payeur_nom, 'email', c.payeur_email),
    'billetterie', jsonb_build_object('nom', b.nom, 'slug', b.slug, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree,
      'lieu_nom', b.lieu_nom, 'lieu_ville', b.lieu_ville, 'couleur', b.couleur, 'message_remerciement', b.message_remerciement),
    'participants', coalesce((select jsonb_agg(jsonb_build_object(
        'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom, 'montant_centimes', p.montant_centimes, 'etat', p.etat,
        'options', (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb) from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id),
        'code_qr', case when p.etat in ('valide', 'hors_ligne') then p.code_qr end,
        'code_court', case when p.etat in ('valide', 'hors_ligne') then p.code_court end
      ) order by f.ordre nulls first, t.ordre, p.nom, p.prenom)
      from billet.participants p join billet.tarifs t on t.id = p.tarif_id left join billet.formules f on f.id = t.formule_id
      where p.commande_id = c.id), '[]'::jsonb))
  from billet.commandes c join billet.billetteries b on b.id = c.billetterie_id
  where p_jeton is not null and length(p_jeton) >= 32 and c.jeton = p_jeton;
$$;
revoke all on function public.billet_commande(text) from public;
grant execute on function public.billet_commande(text) to anon, authenticated;
