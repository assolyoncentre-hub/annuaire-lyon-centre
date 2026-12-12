-- [module billet] Migration « billet_billet_pdf » : billet PDF A4 de chaque participant, généré dans le back-office.
--   billetteries.infos_pratiques : texte facultatif imprimé sous « Informations pratiques » du billet PDF
--     (blocs séparés par une ligne vide, la première ligne de chaque bloc est son titre ; 2 000 caractères au plus) ;
--   billet_admin_enregistrer (reprise de la base, un seul ajout : infos_pratiques) ;
--   billet_admin_billet(p_participant) : tout ce qu'il faut pour dessiner le billet d'un participant (événement,
--     participant, formule et ses dates, options, QR et code court, commande, rang du billet dans la commande),
--     pour ceux qui gèrent la billetterie, et seulement pour un billet payé ou ajouté à la main.
alter table billet.billetteries add column if not exists infos_pratiques text
  constraint billetteries_infos_pratiques_check check (length(infos_pratiques) <= 2000);

create or replace function public.billet_admin_enregistrer(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b billet.billetteries; moi text := lower(auth.jwt() ->> 'email');
begin
  if not billet.peut_gerer(p_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if p_id is null then
    insert into billet.billetteries (slug, nom, cree_par) values (p->>'slug', p->>'nom', moi) returning * into b;
  else
    select * into b from billet.billetteries where id = p_id for update;
    if not found then raise exception 'Billetterie introuvable.' using errcode = 'P0002'; end if;
  end if;
  update billet.billetteries set
    slug = case when p ? 'slug' then lower(btrim(p->>'slug')) else slug end,
    nom = case when p ? 'nom' then btrim(p->>'nom') else nom end,
    type_campagne = case when p ? 'type_campagne' then nullif(btrim(p->>'type_campagne'), '') else type_campagne end,
    presentation = case when p ? 'presentation' then nullif(btrim(p->>'presentation'), '') else presentation end,
    sous_theme = case when p ? 'sous_theme' then nullif(btrim(p->>'sous_theme'), '') else sous_theme end,
    description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
    duree = case when p ? 'duree' then p->>'duree' else duree end,
    debut = case when p ? 'debut' then (p->>'debut')::timestamptz else debut end,
    fin = case when p ? 'fin' then (p->>'fin')::timestamptz else fin end,
    lieu_nom = case when p ? 'lieu_nom' then nullif(btrim(p->>'lieu_nom'), '') else lieu_nom end,
    lieu_adresse = case when p ? 'lieu_adresse' then nullif(btrim(p->>'lieu_adresse'), '') else lieu_adresse end,
    lieu_code_postal = case when p ? 'lieu_code_postal' then nullif(btrim(p->>'lieu_code_postal'), '') else lieu_code_postal end,
    lieu_ville = case when p ? 'lieu_ville' then nullif(btrim(p->>'lieu_ville'), '') else lieu_ville end,
    lieu_pays = case when p ? 'lieu_pays' then nullif(btrim(p->>'lieu_pays'), '') else lieu_pays end,
    jauge = case when p ? 'jauge' then (p->>'jauge')::integer else jauge end,
    places_restantes_affichees = case when p ? 'places_restantes_affichees' then (p->>'places_restantes_affichees')::boolean else places_restantes_affichees end,
    vente_debut = case when p ? 'vente_debut' then (p->>'vente_debut')::timestamptz else vente_debut end,
    vente_fin = case when p ? 'vente_fin' then (p->>'vente_fin')::timestamptz else vente_fin end,
    contact_email = case when p ? 'contact_email' then nullif(lower(btrim(p->>'contact_email')), '') else contact_email end,
    contact_telephone = case when p ? 'contact_telephone' then nullif(btrim(p->>'contact_telephone'), '') else contact_telephone end,
    couleur = case when p ? 'couleur' then nullif(lower(p->>'couleur'), '') else couleur end,
    vignette_url = case when p ? 'vignette_url' then nullif(btrim(p->>'vignette_url'), '') else vignette_url end,
    banniere_url = case when p ? 'banniere_url' then nullif(btrim(p->>'banniere_url'), '') else banniere_url end,
    message_remerciement = case when p ? 'message_remerciement' then nullif(btrim(p->>'message_remerciement'), '') else message_remerciement end,
    infos_pratiques = case when p ? 'infos_pratiques' then nullif(btrim(p->>'infos_pratiques'), '') else infos_pratiques end,
    don_propose = case when p ? 'don_propose' then (p->>'don_propose')::boolean else don_propose end,
    don_suggere_centimes = case when p ? 'don_suggere_centimes' then (p->>'don_suggere_centimes')::integer else don_suggere_centimes end,
    etat = case when p ? 'etat' then p->>'etat' else etat end,
    modifie_le = now()
  where id = b.id returning * into b;
  return billet.fiche(b);
exception
  when unique_violation then raise exception 'Cette adresse est déjà prise par une autre billetterie.' using errcode = '23505';
end $$;

create or replace function public.billet_admin_billet(p_participant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare pa billet.participants; c billet.commandes; b billet.billetteries; rang integer; total integer;
begin
  select * into pa from billet.participants where id = p_participant;
  if not found then raise exception 'Billet introuvable.' using errcode = 'P0002'; end if;
  select * into c from billet.commandes where id = pa.commande_id;
  if not billet.peut_gerer(c.billetterie_id) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if pa.etat not in ('valide', 'hors_ligne') then raise exception 'Ce billet n''est pas valable (annulé ou non payé).'; end if;
  select * into b from billet.billetteries where id = c.billetterie_id;
  -- Rang du billet parmi les billets valables de la commande, dans l'ordre de la page de la commande
  select r.rang, r.total into rang, total from (
    select p.id, row_number() over (order by f.ordre nulls first, t.ordre, p.nom, p.prenom, p.id) as rang, count(*) over () as total
    from billet.participants p join billet.tarifs t on t.id = p.tarif_id left join billet.formules f on f.id = t.formule_id
    where p.commande_id = c.id and p.etat in ('valide', 'hors_ligne')) r
  where r.id = pa.id;
  return (select jsonb_build_object(
    'billetterie', jsonb_build_object('nom', b.nom, 'presentation', b.presentation, 'sous_theme', b.sous_theme, 'duree', b.duree,
      'debut', b.debut, 'fin', b.fin, 'lieu_nom', b.lieu_nom, 'lieu_adresse', b.lieu_adresse, 'lieu_code_postal', b.lieu_code_postal,
      'lieu_ville', b.lieu_ville, 'contact_email', b.contact_email, 'contact_telephone', b.contact_telephone, 'infos_pratiques', b.infos_pratiques),
    'participant', jsonb_build_object('prenom', pa.prenom, 'nom', pa.nom, 'tarif', t.nom, 'formule', f.nom,
      'code_qr', pa.code_qr, 'code_court', pa.code_court,
      'options', (select coalesce(jsonb_agg(jsonb_build_object('nom', o.nom, 'icone', o.icone, 'montant_centimes', oc.montant_centimes) order by o.ordre, o.nom), '[]'::jsonb)
        from billet.options_choisies oc join billet.options o on o.id = oc.option_id where oc.participant_id = pa.id),
      'dates', (select coalesce(jsonb_agg(jsonb_build_object('debut', d.debut, 'fin', d.fin) order by d.debut), '[]'::jsonb)
        from billet.formules_dates fd join billet.dates d on d.id = fd.date_id where fd.formule_id = t.formule_id)),
    'commande', jsonb_build_object('numero', c.numero, 'cree_le', c.cree_le),
    'rang', rang, 'total', total)
    from billet.tarifs t left join billet.formules f on f.id = t.formule_id where t.id = pa.tarif_id);
end $$;

revoke all on function public.billet_admin_billet(uuid) from public, anon;
grant execute on function public.billet_admin_billet(uuid) to authenticated;
