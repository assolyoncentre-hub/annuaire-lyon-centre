-- [module billet] Migration « billet_envoi_billets » : e-mail de confirmation avec les billets PDF, envoyé une seule fois
-- par commande confirmée (fonction Edge billet-email, appelée par billet-paiement quand le paiement est confirmé et par la
-- page d'achat après une commande gratuite).
--   commandes.billets_envoyes_le : quand l'e-mail est parti (null tant qu'il n'est pas parti) ;
--   commandes.billets_envoi_tente_le : envoi en cours (évite deux envois en même temps : webhook Stripe et retour du paiement) ;
--   commandes.billets_envoi_erreur : raison du dernier échec (relance possible aussitôt).
--   billet_envoi_reserver(p_jeton) : réserve l'envoi d'une commande confirmée pas encore envoyée et renvoie tout ce qu'il faut
--     pour l'e-mail et les billets (null si déjà envoyée, en cours depuis moins de 10 minutes, ou pas confirmée) ;
--   billet_envoi_resultat(p_jeton, p_erreur) : note l'envoi (p_erreur null) ou l'échec.
-- Réservées à la fonction Edge (service_role).

alter table billet.commandes
  add column billets_envoyes_le timestamptz,
  add column billets_envoi_tente_le timestamptz,
  add column billets_envoi_erreur text;

create or replace function public.billet_envoi_reserver(p_jeton text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c billet.commandes; b billet.billetteries;
begin
  update billet.commandes set billets_envoi_tente_le = now(), billets_envoi_erreur = null
  where p_jeton is not null and length(p_jeton) >= 32 and jeton = p_jeton and etat = 'validee' and billets_envoyes_le is null
    and (billets_envoi_tente_le is null or billets_envoi_tente_le < now() - interval '10 minutes')
  returning * into c;
  if not found then return null; end if;
  select * into b from billet.billetteries where id = c.billetterie_id;
  return jsonb_build_object(
    'commande', jsonb_build_object('numero', c.numero, 'cree_le', c.cree_le, 'total_centimes', c.total_centimes,
      'don_centimes', c.don_centimes, 'reduction_centimes', c.reduction_centimes,
      'payeur', jsonb_build_object('prenom', c.payeur_prenom, 'nom', c.payeur_nom, 'email', c.payeur_email)),
    'billetterie', jsonb_build_object('nom', b.nom, 'slug', b.slug, 'presentation', b.presentation, 'sous_theme', b.sous_theme,
      'duree', b.duree, 'debut', b.debut, 'fin', b.fin, 'lieu_nom', b.lieu_nom, 'lieu_adresse', b.lieu_adresse,
      'lieu_code_postal', b.lieu_code_postal, 'lieu_ville', b.lieu_ville, 'contact_email', b.contact_email,
      'contact_telephone', b.contact_telephone, 'infos_pratiques', b.infos_pratiques, 'couleur', b.couleur,
      'message_remerciement', b.message_remerciement),
    -- Valid tickets, in the order of the order page (as billet_admin_billet)
    'participants', coalesce((select jsonb_agg(jsonb_build_object(
        'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom, 'sans_nom', t.sans_nom,
        'code_qr', p.code_qr, 'code_court', p.code_court, 'montant_centimes', p.montant_centimes,
        'options', (select coalesce(jsonb_agg(jsonb_build_object('nom', o.nom, 'icone', o.icone, 'montant_centimes', oc.montant_centimes) order by o.ordre, o.nom), '[]'::jsonb)
          from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id),
        'dates', (select coalesce(jsonb_agg(jsonb_build_object('debut', d.debut, 'fin', d.fin) order by d.debut), '[]'::jsonb)
          from billet.formules_dates fd join billet.dates d on d.id = fd.date_id where fd.formule_id = t.formule_id)
      ) order by f.ordre nulls first, t.ordre, p.nom, p.prenom, p.id)
      from billet.participants p join billet.tarifs t on t.id = p.tarif_id left join billet.formules f on f.id = t.formule_id
      where p.commande_id = c.id and p.etat in ('valide', 'hors_ligne')), '[]'::jsonb));
end $$;

create or replace function public.billet_envoi_resultat(p_jeton text, p_erreur text)
returns void language sql security definer set search_path = '' as $$
  update billet.commandes set
    billets_envoyes_le = case when p_erreur is null then now() end,
    billets_envoi_tente_le = case when p_erreur is null then billets_envoi_tente_le end,
    billets_envoi_erreur = left(p_erreur, 500)
  where jeton = p_jeton and billets_envoyes_le is null;
$$;

revoke all on function public.billet_envoi_reserver(text) from public, anon, authenticated;
revoke all on function public.billet_envoi_resultat(text, text) from public, anon, authenticated;
grant execute on function public.billet_envoi_reserver(text) to service_role;
grant execute on function public.billet_envoi_resultat(text, text) to service_role;
