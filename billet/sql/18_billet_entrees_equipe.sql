-- [module billet] Migration « billet_entrees_equipe » : contrôle des entrées (application « Entrées », …/entrees/), lot 2.
-- 1. Administrateurs de chaque événement (une adresse Google par ligne, réglés dans le back-office) : ils ouvrent
--    l'espace organisateur de l'application Entrées pour cet événement. Les gestionnaires de la billetterie y ont
--    accès aussi (billet.peut_gerer).
-- 2. Contrôle des entrées d'une billetterie : code d'équipe à 6 chiffres, ouvert par un organisateur.
-- 3. Bénévoles : sans compte ; ils rejoignent l'équipe avec le code et leur prénom, et reçoivent un jeton secret
--    gardé dans leur téléphone. Le code n'est accepté que de la veille du premier jour au lendemain du dernier.
--    Trop d'essais de codes faux en peu de temps : refus pendant quelques minutes (codes à 6 chiffres).

-- 1. Tables (fermées comme les autres : RLS sans règle, aucun droit direct)
create table if not exists billet.administrateurs (
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  ajoute_le timestamptz not null default now(),
  ajoute_par text,
  primary key (billetterie_id, email)
);

create table if not exists billet.controles (
  billetterie_id uuid primary key references billet.billetteries on delete cascade,
  code text not null unique check (code ~ '^[0-9]{6}$'),
  ouvert_le timestamptz not null default now(),
  ouvert_par text,
  ferme_le timestamptz,
  ferme_par text
);

create table if not exists billet.benevoles (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  prenom text not null check (length(btrim(prenom)) between 1 and 40),
  jeton text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  rejoint_le timestamptz not null default now(),
  vu_le timestamptz not null default now(),
  retire_le timestamptz,
  retire_par text
);
create index if not exists benevoles_billetterie on billet.benevoles (billetterie_id);

-- Codes faux tapés (sans rien d'autre) : sert seulement à freiner les essais au hasard
create table if not exists billet.essais_code (le timestamptz not null default now());

do $$
declare t text;
begin
  foreach t in array array['administrateurs', 'controles', 'benevoles', 'essais_code'] loop
    execute format('alter table billet.%I enable row level security', t);
    execute format('revoke all on billet.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- 2. Droits
-- Administrateur de cet événement dans l'application Entrées : gestionnaire, ou adresse inscrite pour l'événement
create or replace function billet.est_admin_evenement(p_billetterie uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select billet.peut_gerer(p_billetterie) or exists (
    select 1 from billet.administrateurs a
    where a.billetterie_id = p_billetterie and a.email = lower(auth.jwt() ->> 'email')
      and not exists (select 1 from public.comptes_desactives d where lower(d.email) = a.email)
  );
$$;
revoke all on function billet.est_admin_evenement(uuid) from public, anon, authenticated;

-- Le code d'équipe marche de la veille du premier jour au lendemain du dernier (heure de Paris) ; sans date : toujours
create or replace function billet.code_dans_les_dates(b billet.billetteries)
returns boolean language sql stable set search_path = '' as $$
  select b.debut is null or (
    (now() at time zone 'Europe/Paris')::date between (b.debut at time zone 'Europe/Paris')::date - 1
      and (coalesce(b.fin, b.debut) at time zone 'Europe/Paris')::date + 1);
$$;
revoke all on function billet.code_dans_les_dates(billet.billetteries) from public, anon, authenticated;

create or replace function billet.nouveau_code_equipe()
returns text language plpgsql volatile set search_path = '' as $$
declare c text;
begin
  loop
    c := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from billet.controles k where k.code = c);
  end loop;
  return c;
end $$;
revoke all on function billet.nouveau_code_equipe() from public, anon, authenticated;

-- 3. Back-office : administrateurs de l'événement (p_emails vide : lecture seule ; sinon remplace la liste)
create or replace function public.billet_admin_administrateurs(p_billetterie uuid, p_emails text[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e text; moi text := lower(auth.jwt() ->> 'email');
begin
  if p_billetterie is null or not billet.peut_gerer(p_billetterie) then raise exception 'Accès refusé.' using errcode = '42501'; end if;
  if p_emails is not null then
    if cardinality(p_emails) > 30 then raise exception 'Pas plus de 30 administrateurs par événement.'; end if;
    foreach e in array p_emails loop
      if lower(btrim(e)) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse invalide : %', btrim(e); end if;
    end loop;
    delete from billet.administrateurs a where a.billetterie_id = p_billetterie
      and a.email <> all (select lower(btrim(x)) from unnest(p_emails) x);
    insert into billet.administrateurs (billetterie_id, email, ajoute_par)
      select distinct p_billetterie, lower(btrim(x)), moi from unnest(p_emails) x
      on conflict do nothing;
  end if;
  return coalesce((select jsonb_agg(a.email order by a.email) from billet.administrateurs a where a.billetterie_id = p_billetterie), '[]'::jsonb);
end $$;

-- 4. Espace organisateur
-- Contrôle et équipe d'une billetterie
create or replace function billet.equipe(p_billetterie uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'controle', (select jsonb_build_object('code', k.code, 'ouvert_le', k.ouvert_le, 'ferme_le', k.ferme_le, 'ouvert', k.ferme_le is null)
                 from billet.controles k where k.billetterie_id = p_billetterie),
    'benevoles', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'prenom', v.prenom, 'rejoint_le', v.rejoint_le, 'vu_le', v.vu_le,
                   'retire_le', v.retire_le) order by v.retire_le nulls first, v.vu_le desc)
                 from billet.benevoles v where v.billetterie_id = p_billetterie), '[]'::jsonb));
$$;
revoke all on function billet.equipe(uuid) from public, anon, authenticated;

-- Mes événements : ceux dont je suis administrateur (tous pour un gestionnaire de toutes les billetteries), sauf brouillons
create or replace function public.billet_entrees_moi()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('email', lower(auth.jwt() ->> 'email'), 'evenements', coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'nom', b.nom, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree, 'lieu_nom', b.lieu_nom, 'lieu_ville', b.lieu_ville,
      'couleur', b.couleur, 'etat', b.etat,
      'billets', (select count(*) from billet.participants p join billet.commandes c on c.id = p.commande_id
                  where c.billetterie_id = b.id and p.etat in ('valide', 'hors_ligne')),
      'controle', (select jsonb_build_object('ouvert', k.ferme_le is null, 'ferme_le', k.ferme_le) from billet.controles k where k.billetterie_id = b.id)
    ) order by b.debut nulls last)
    from billet.billetteries b where b.etat <> 'brouillon' and billet.est_admin_evenement(b.id)), '[]'::jsonb))
  where auth.jwt() ->> 'email' is not null;
$$;

create or replace function public.billet_entrees_equipe(p_billetterie uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not billet.est_admin_evenement(p_billetterie) then raise exception 'Accès réservé aux administrateurs de l''événement.' using errcode = '42501'; end if;
  return billet.equipe(p_billetterie);
end $$;

-- Ouvre le contrôle (code créé, ou nouveau code si le contrôle avait été fermé)
create or replace function public.billet_entrees_ouvrir(p_billetterie uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare moi text := lower(auth.jwt() ->> 'email');
begin
  if not billet.est_admin_evenement(p_billetterie) then raise exception 'Accès réservé aux administrateurs de l''événement.' using errcode = '42501'; end if;
  insert into billet.controles (billetterie_id, code, ouvert_par) values (p_billetterie, billet.nouveau_code_equipe(), moi)
  on conflict (billetterie_id) do update set
    code = case when billet.controles.ferme_le is null then billet.controles.code else excluded.code end,
    ouvert_le = case when billet.controles.ferme_le is null then billet.controles.ouvert_le else now() end,
    ouvert_par = case when billet.controles.ferme_le is null then billet.controles.ouvert_par else moi end,
    ferme_le = null, ferme_par = null;
  return billet.equipe(p_billetterie);
end $$;

-- Change le code : les bénévoles déjà dans l'équipe continuent ; l'ancien code ne permet plus d'en rejoindre
create or replace function public.billet_entrees_nouveau_code(p_billetterie uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not billet.est_admin_evenement(p_billetterie) then raise exception 'Accès réservé aux administrateurs de l''événement.' using errcode = '42501'; end if;
  update billet.controles set code = billet.nouveau_code_equipe() where billetterie_id = p_billetterie and ferme_le is null;
  if not found then raise exception 'Le contrôle des entrées n''est pas ouvert.'; end if;
  return billet.equipe(p_billetterie);
end $$;

-- Retire un bénévole de l'équipe (son téléphone ne peut plus rien faire)
create or replace function public.billet_entrees_retirer(p_billetterie uuid, p_benevole uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not billet.est_admin_evenement(p_billetterie) then raise exception 'Accès réservé aux administrateurs de l''événement.' using errcode = '42501'; end if;
  update billet.benevoles set retire_le = now(), retire_par = lower(auth.jwt() ->> 'email')
  where id = p_benevole and billetterie_id = p_billetterie and retire_le is null;
  return billet.equipe(p_billetterie);
end $$;

-- 5. Bénévoles (sans compte)
-- Rejoindre l'équipe : code d'équipe et prénom ; renvoie le jeton du téléphone et l'événement, ou { erreur }
create or replace function public.billet_entrees_rejoindre(p_code text, p_prenom text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k billet.controles; b billet.billetteries; v billet.benevoles; c text := regexp_replace(coalesce(p_code, ''), '\s', '', 'g');
begin
  if (select count(*) from billet.essais_code where le > now() - interval '10 minutes') >= 60 then
    return jsonb_build_object('erreur', 'Trop d''essais : réessayez dans quelques minutes.');
  end if;
  if length(btrim(coalesce(p_prenom, ''))) not between 1 and 40 then return jsonb_build_object('erreur', 'Indiquez votre prénom.'); end if;
  select * into k from billet.controles where code = c and ferme_le is null;
  if found then select * into b from billet.billetteries where id = k.billetterie_id; end if;
  if k.billetterie_id is not null and not billet.code_dans_les_dates(b) then
    return jsonb_build_object('erreur', 'Ce code ne marche que de la veille de l''événement au lendemain de sa fin.');
  end if;
  if k.billetterie_id is null then
    insert into billet.essais_code default values;
    delete from billet.essais_code where le < now() - interval '1 day';
    -- Pas d'exception : elle annulerait l'essai noté
    return jsonb_build_object('erreur', 'Code inconnu, ou contrôle des entrées fermé.');
  end if;
  insert into billet.benevoles (billetterie_id, prenom) values (b.id, btrim(p_prenom)) returning * into v;
  return jsonb_build_object('jeton', v.jeton, 'benevole', jsonb_build_object('id', v.id, 'prenom', v.prenom),
    'billetterie', jsonb_build_object('id', b.id, 'nom', b.nom, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree, 'couleur', b.couleur));
end $$;

-- Téléphone d'un bénévole : toujours dans l'équipe ? (null si retiré, contrôle fermé ou hors des dates)
create or replace function public.billet_entrees_benevole(p_jeton text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v billet.benevoles; b billet.billetteries;
begin
  select * into v from billet.benevoles where jeton = p_jeton and length(p_jeton) >= 32 and retire_le is null;
  if not found then return null; end if;
  select * into b from billet.billetteries where id = v.billetterie_id;
  if not exists (select 1 from billet.controles k where k.billetterie_id = b.id and k.ferme_le is null) or not billet.code_dans_les_dates(b) then return null; end if;
  update billet.benevoles set vu_le = now() where id = v.id;
  return jsonb_build_object('benevole', jsonb_build_object('id', v.id, 'prenom', v.prenom),
    'billetterie', jsonb_build_object('id', b.id, 'nom', b.nom, 'debut', b.debut, 'fin', b.fin, 'duree', b.duree, 'couleur', b.couleur));
end $$;

-- 6. Droits d'appel
do $$
declare f text;
begin
  foreach f in array array['billet_admin_administrateurs(uuid, text[])', 'billet_entrees_moi()', 'billet_entrees_equipe(uuid)',
    'billet_entrees_ouvrir(uuid)', 'billet_entrees_nouveau_code(uuid)', 'billet_entrees_retirer(uuid, uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['billet_entrees_rejoindre(text, text)', 'billet_entrees_benevole(text)'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated';
  end loop;
end $$;
