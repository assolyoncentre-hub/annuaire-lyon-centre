-- [module billet] Migration « billet_schema » : tables de la billetterie de la paroisse, dans leur propre schéma.
-- Tout le module vit dans le schéma « billet » (tables) et dans des fonctions « public.billet_* » (appels RPC) :
-- desinstaller.sql retire l'ensemble sans toucher à l'annuaire.
-- Tables fermées : RLS activé sans règle, aucun droit pour anon / authenticated ; seules les fonctions
-- « security definer » du module y accèdent. Montants en centimes d'euro.

create schema if not exists billet;
revoke all on schema billet from public, anon, authenticated;

-- Billetterie (et son lieu, 0 ou 1 par billetterie : gardé dans la même ligne)
create table billet.billetteries (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 80),
  nom text not null check (length(nom) between 1 and 80),
  type_campagne text,
  presentation text check (length(presentation) <= 500),
  description text,
  duree text not null default 'journee' check (duree in ('sans', 'journee', 'plusieurs')),
  debut timestamptz,
  fin timestamptz check (fin is null or debut is null or fin >= debut),
  lieu_nom text check (length(lieu_nom) <= 80),
  lieu_adresse text,
  lieu_code_postal text,
  lieu_ville text,
  lieu_pays text default 'France',
  lieu_latitude double precision,
  lieu_longitude double precision,
  jauge integer check (jauge > 0),
  places_restantes_affichees boolean not null default false,
  vente_debut timestamptz,
  vente_fin timestamptz,
  contact_email text,
  contact_telephone text,
  couleur text check (couleur ~ '^#[0-9a-f]{6}$'),
  vignette_url text,
  banniere_url text,
  message_remerciement text,
  don_propose boolean not null default false,
  don_suggere_centimes integer check (don_suggere_centimes > 0),
  etat text not null default 'brouillon' check (etat in ('brouillon', 'public', 'prive', 'archive')),
  -- Lien privé : …/billet/?e=<slug>&k=<jeton_prive>
  jeton_prive text not null default encode(extensions.gen_random_bytes(16), 'hex'),
  cree_le timestamptz not null default now(),
  cree_par text,
  modifie_le timestamptz not null default now()
);

-- Comptes de l'annuaire qui gèrent les billetteries (billetterie_id vide : toutes). Les administrateurs de
-- l'annuaire les gèrent toutes sans figurer ici.
create table billet.gestionnaires (
  email text not null check (email = lower(btrim(email))),
  billetterie_id uuid references billet.billetteries on delete cascade,
  ajoute_le timestamptz not null default now(),
  ajoute_par text,
  unique nulls not distinct (email, billetterie_id)
);

create table billet.tarifs (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  nom text not null check (length(nom) between 1 and 80),
  description text check (length(description) <= 250),
  type text not null check (type in ('fixe', 'libre', 'gratuit')),
  montant_centimes integer not null default 0 check (montant_centimes >= 0),
  minimum_centimes integer check (minimum_centimes >= 0),
  quantite_max integer check (quantite_max > 0),
  quantite_restante_affichee boolean not null default false,
  max_par_commande integer check (max_par_commande > 0),
  ordre integer not null default 0,
  actif boolean not null default true,
  check (type <> 'gratuit' or montant_centimes = 0)
);
create index on billet.tarifs (billetterie_id);

create table billet.options (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  nom text not null check (length(nom) between 1 and 80),
  description text check (length(description) <= 250),
  type text not null check (type in ('fixe', 'gratuit')),
  prix_centimes integer not null default 0 check (prix_centimes >= 0),
  quantite_max integer check (quantite_max > 0),
  obligatoire boolean not null default false,
  ordre integer not null default 0
);
create index on billet.options (billetterie_id);

-- Tarifs auxquels une option est proposée
create table billet.options_tarifs (
  option_id uuid not null references billet.options on delete cascade,
  tarif_id uuid not null references billet.tarifs on delete cascade,
  primary key (option_id, tarif_id)
);

-- Questions posées pour chaque participant (prénom et nom sont toujours demandés, hors de cette table)
create table billet.questions (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  intitule text not null check (length(intitule) between 1 and 250),
  type text not null check (type in ('telephone', 'code_postal', 'date', 'fichier', 'liste', 'nombre', 'oui_non', 'texte_court', 'texte_long')),
  valeurs text[],
  obligatoire boolean not null default false,
  ordre integer not null default 0
);
create index on billet.questions (billetterie_id);

-- Une question porte sur des tarifs et / ou des options
create table billet.questions_tarifs (
  question_id uuid not null references billet.questions on delete cascade,
  tarif_id uuid not null references billet.tarifs on delete cascade,
  primary key (question_id, tarif_id)
);
create table billet.questions_options (
  question_id uuid not null references billet.questions on delete cascade,
  option_id uuid not null references billet.options on delete cascade,
  primary key (question_id, option_id)
);

create table billet.codes_promo (
  id uuid primary key default gen_random_uuid(),
  billetterie_id uuid not null references billet.billetteries on delete cascade,
  code text not null check (code ~ '^[A-Z0-9]{1,10}$'),
  reduction_type text not null check (reduction_type in ('euros', 'pourcent')),
  valeur integer not null check (valeur > 0 and (reduction_type = 'euros' or valeur <= 100)),
  debut timestamptz,
  fin timestamptz,
  utilisations_max integer check (utilisations_max > 0),
  unique (billetterie_id, code)
);
create table billet.codes_tarifs (
  code_id uuid not null references billet.codes_promo on delete cascade,
  tarif_id uuid not null references billet.tarifs on delete cascade,
  primary key (code_id, tarif_id)
);

-- Commande (et son payeur, toujours un particulier)
create table billet.commandes (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  billetterie_id uuid not null references billet.billetteries on delete restrict,
  payeur_prenom text not null,
  payeur_nom text not null,
  payeur_email text not null,
  total_centimes integer not null default 0 check (total_centimes >= 0),
  reduction_centimes integer not null default 0 check (reduction_centimes >= 0),
  don_centimes integer not null default 0 check (don_centimes >= 0),
  code_promo_id uuid references billet.codes_promo on delete set null,
  etat text not null default 'en_attente' check (etat in ('en_attente', 'validee', 'expiree', 'annulee', 'remboursee')),
  -- Lien secret de la commande (« espace personnel ») : billets et attestation de paiement
  jeton text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  -- Places réservées jusqu'à cette heure tant que la commande est en attente de paiement
  expire_le timestamptz,
  saisie_par text, -- ajout manuel par un gestionnaire
  cree_le timestamptz not null default now()
);
create index on billet.commandes (billetterie_id);

-- Billet : un par participant
create table billet.participants (
  id uuid primary key default gen_random_uuid(),
  commande_id uuid not null references billet.commandes on delete cascade,
  tarif_id uuid not null references billet.tarifs on delete restrict,
  prenom text not null,
  nom text not null,
  montant_initial_centimes integer not null default 0,
  montant_centimes integer not null default 0,
  etat text not null default 'en_attente' check (etat in ('en_attente', 'valide', 'hors_ligne', 'annule', 'rembourse')),
  -- Contenu du QR code : aléatoire et long, jamais l'identifiant
  code_qr text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  controle_le timestamptz,
  controle_par text
);
create index on billet.participants (commande_id);
create index on billet.participants (tarif_id);

create table billet.options_choisies (
  participant_id uuid not null references billet.participants on delete cascade,
  option_id uuid not null references billet.options on delete restrict,
  montant_centimes integer not null default 0,
  primary key (participant_id, option_id)
);

create table billet.reponses (
  participant_id uuid not null references billet.participants on delete cascade,
  question_id uuid not null references billet.questions on delete restrict,
  valeur text,
  fichier_chemin text,
  primary key (participant_id, question_id)
);

create table billet.paiements (
  id uuid primary key default gen_random_uuid(),
  commande_id uuid not null references billet.commandes on delete restrict,
  montant_centimes integer not null check (montant_centimes >= 0),
  moyen text not null check (moyen in ('carte', 'especes', 'cheque', 'virement', 'autre')),
  en_ligne boolean not null default true,
  etat text not null default 'en_attente' check (etat in ('en_attente', 'paye', 'refuse', 'rembourse', 'rembourse_partiel', 'conteste')),
  stripe_session text unique,
  stripe_paiement text,
  saisi_par text,
  cree_le timestamptz not null default now(),
  paye_le timestamptz
);
create index on billet.paiements (commande_id);

create table billet.remboursements (
  id uuid primary key default gen_random_uuid(),
  paiement_id uuid not null references billet.paiements on delete restrict,
  montant_centimes integer not null check (montant_centimes > 0),
  etat text not null default 'en_cours' check (etat in ('en_cours', 'effectue', 'echoue')),
  stripe_remboursement text,
  commande_annulee boolean not null default false,
  email_envoye boolean not null default false,
  cree_le timestamptz not null default now(),
  cree_par text
);
create index on billet.remboursements (paiement_id);

-- Tables fermées : RLS sans règle, aucun droit direct
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'billet' loop
    execute format('alter table billet.%I enable row level security', t);
    execute format('revoke all on billet.%I from public, anon, authenticated', t);
  end loop;
end $$;
