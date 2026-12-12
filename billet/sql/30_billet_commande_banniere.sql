-- [module billet] Migration « billet_commande_banniere » : la page de la commande reprend en tête la bannière de l'événement
-- (photo ou vidéo, thème, sous-thème), comme la page d'achat. billet_commande renvoie en plus presentation, sous_theme,
-- banniere_url et banniere_video_url (déjà publics sur la page de l'événement) ; reprise de la migration 29 avec ce seul ajout.
create or replace function public.billet_commande(p_jeton text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', c.numero,
    'etat', case when c.etat = 'en_attente' and c.expire_le <= now() then 'expiree' else c.etat end,
    'total_centimes', c.total_centimes, 'reduction_centimes', c.reduction_centimes, 'don_centimes', c.don_centimes,
    'expire_le', c.expire_le, 'cree_le', c.cree_le,
    'payeur', jsonb_build_object('prenom', c.payeur_prenom, 'nom', c.payeur_nom, 'email', c.payeur_email),
    'billetterie', jsonb_build_object('nom', b.nom, 'slug', b.slug, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree,
      'lieu_nom', b.lieu_nom, 'lieu_adresse', b.lieu_adresse, 'lieu_code_postal', b.lieu_code_postal, 'lieu_ville', b.lieu_ville,
      'contact_email', b.contact_email, 'contact_telephone', b.contact_telephone,
      'couleur', b.couleur, 'message_remerciement', b.message_remerciement,
      'presentation', b.presentation, 'sous_theme', b.sous_theme, 'banniere_url', b.banniere_url, 'banniere_video_url', b.banniere_video_url),
    'participants', coalesce((select jsonb_agg(jsonb_build_object(
        'prenom', p.prenom, 'nom', p.nom, 'tarif', t.nom, 'formule', f.nom, 'montant_centimes', p.montant_centimes, 'etat', p.etat,
        'sans_nom', t.sans_nom,
        'options', (select coalesce(jsonb_agg(o.nom order by o.ordre, o.nom), '[]'::jsonb) from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = p.id),
        'options_centimes', (select coalesce(sum(oc.montant_centimes), 0) from billet.options_choisies oc where oc.participant_id = p.id),
        'dates', (select coalesce(jsonb_agg(jsonb_build_object('debut', d.debut, 'fin', d.fin) order by d.debut), '[]'::jsonb)
          from billet.formules_dates fd join billet.dates d on d.id = fd.date_id where fd.formule_id = t.formule_id),
        -- No QR code for the buyer on a ticket without a name: it is not meant for the buyer
        'code_qr', case when p.etat in ('valide', 'hors_ligne') and not t.sans_nom then p.code_qr end,
        'code_court', case when p.etat in ('valide', 'hors_ligne') and not t.sans_nom then p.code_court end
      ) order by f.ordre nulls first, t.ordre, p.nom, p.prenom)
      from billet.participants p join billet.tarifs t on t.id = p.tarif_id left join billet.formules f on f.id = t.formule_id
      where p.commande_id = c.id), '[]'::jsonb))
  from billet.commandes c join billet.billetteries b on b.id = c.billetterie_id
  where p_jeton is not null and length(p_jeton) >= 32 and c.jeton = p_jeton;
$$;
