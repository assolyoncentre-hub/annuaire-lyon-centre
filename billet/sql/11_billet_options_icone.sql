-- [module billet] Migration « billet_options_icone » : une icône (facultative) par option, choisie dans le back-office
-- parmi les icônes Lucide de billet/icones.js, et affichée en or côté acheteur. On ne garde que son nom Lucide (« crown »).
-- Les deux fonctions concernées sont reprises telles qu'elles sont en base, avec un seul ajout chacune ; si le texte
-- attendu n'est pas trouvé, rien n'est modifié.

alter table billet.options add column if not exists icone text
  constraint options_icone_check check (icone ~ '^[a-z0-9-]{1,40}$');

do $$
declare d text;
  avant text := 'obligatoire = case when p ? ''obligatoire'' then (p->>''obligatoire'')::boolean else obligatoire end';
begin
  -- Back-office : billet_admin_option_enregistrer enregistre p.icone (vide : aucune icône)
  d := pg_get_functiondef('public.billet_admin_option_enregistrer(uuid, uuid, jsonb)'::regprocedure);
  if position(avant in d) = 0 then raise exception 'billet_admin_option_enregistrer : texte attendu introuvable, rien n''a été modifié.'; end if;
  execute replace(d, avant, avant || ',
    icone = case when p ? ''icone'' then nullif(btrim(p->>''icone''), '''') else icone end');

  -- Page publique : billet_evenement donne l'icône de chaque option
  d := pg_get_functiondef('public.billet_evenement(text, text)'::regprocedure);
  if position('''obligatoire'', o.obligatoire,' in d) = 0 then raise exception 'billet_evenement : texte attendu introuvable, rien n''a été modifié.'; end if;
  execute replace(d, '''obligatoire'', o.obligatoire,', '''obligatoire'', o.obligatoire, ''icone'', o.icone,');
end $$;
