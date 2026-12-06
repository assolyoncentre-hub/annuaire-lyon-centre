// [module billet] Faux serveur de la billetterie, injecté avant les scripts de la page (window.__billetApi).
// Mêmes règles que les fonctions de base billet_* (billet/sql) : à faire évoluer avec elles.
// window.__billetS contient les données (modifiables par les tests), window.__billetCalls la liste des appels.
// user : e-mail de la personne connectée (ou null) ; gestion : { e-mail: "admin" | "toutes" | [ids des billetteries] }
// (« admin » : administrateur de l'annuaire ; « toutes » / liste : ligne de billet.gestionnaires)
module.exports = function installBilletFakeApi({ data, user = null, gestion = {} }) {
  const S = JSON.parse(JSON.stringify(data));
  window.__billetS = S;
  window.__billetCalls = [];
  const log = (name, arg) => window.__billetCalls.push({ name, arg });
  const now = () => Date.now();
  const t = d => (d ? Date.parse(d) : null);
  // Comme billet.places_prises
  const prises = (billetterie, tarif) => S.participants.filter(p => {
    const c = S.commandes.find(x => x.id === p.commande_id);
    if (!c || c.billetterie_id !== billetterie || (tarif && p.tarif_id !== tarif)) return false;
    return ["valide", "hors_ligne"].includes(p.etat) || (p.etat === "en_attente" && c.etat === "en_attente" && t(c.expire_le) > now());
  }).length;
  const moi = () => (user ? String(user).toLowerCase() : null);
  // Comme billet_mon_droit et billet.peut_gerer
  const monDroit = () => { const g = gestion[moi()]; return g === "admin" ? "admin" : g ? "gestionnaire" : null; };
  const peutGerer = id => { const g = gestion[moi()]; return g === "admin" || g === "toutes" || (Array.isArray(g) && !!id && g.includes(id)); };
  const refuse = () => { throw new Error("Accès refusé."); };
  // Comme billet.fiche
  const fiche = b => ({ ...JSON.parse(JSON.stringify(b)),
    billets: S.participants.filter(p => ["valide", "hors_ligne"].includes(p.etat) && S.commandes.find(c => c.id === p.commande_id)?.billetterie_id === b.id).length,
    commandes: S.commandes.filter(c => c.billetterie_id === b.id).length });
  const COLONNES = ["slug", "nom", "type_campagne", "presentation", "description", "duree", "debut", "fin", "lieu_nom", "lieu_adresse", "lieu_code_postal",
    "lieu_ville", "lieu_pays", "jauge", "places_restantes_affichees", "vente_debut", "vente_fin", "contact_email", "contact_telephone", "couleur",
    "vignette_url", "banniere_url", "message_remerciement", "don_propose", "don_suggere_centimes", "etat"];
  const TEXTE = new Set(["type_campagne", "presentation", "description", "lieu_nom", "lieu_adresse", "lieu_code_postal", "lieu_ville", "lieu_pays", "contact_telephone", "vignette_url", "banniere_url", "message_remerciement"]);
  let n = S.billetteries.length + 1;
  for (const k of ["tarifs", "options", "questions", "codes_promo", "commandes", "participants", "options_choisies", "reponses"]) S[k] ||= [];
  let nElement = 1;
  // Étape 2 (comme billet/sql/04_billet_fonctions_catalogue.sql). Liens tarifs / options gardés dans l'élément (tarif_ids, option_ids).
  const TABLES = { tarif: "tarifs", option: "options", question: "questions", code: "codes_promo" };
  const contrainte = (table, nom) => { throw new Error("new row for relation \"" + table + "\" violates check constraint \"" + nom + "\""); };
  const vendus = id => S.participants.filter(p => p.tarif_id === id && ["valide", "hors_ligne"].includes(p.etat)).length;
  const catalogue = b => JSON.parse(JSON.stringify({
    tarifs: S.tarifs.filter(x => x.billetterie_id === b).sort(parOrdre("nom")).map(x => ({ description: null, minimum_centimes: null, quantite_max: null,
      max_par_commande: null, quantite_restante_affichee: false, actif: true, ordre: 0, ...x, vendus: vendus(x.id) })),
    options: S.options.filter(x => x.billetterie_id === b).sort(parOrdre("nom")).map(x => ({ description: null, quantite_max: null, obligatoire: false, ordre: 0, tarif_ids: [], ...x,
      choisies: S.options_choisies.filter(c => c.option_id === x.id && ["valide", "hors_ligne"].includes(S.participants.find(p => p.id === c.participant_id)?.etat)).length })),
    questions: S.questions.filter(x => x.billetterie_id === b).sort(parOrdre("intitule")).map(x => ({ valeurs: null, obligatoire: false, ordre: 0, tarif_ids: [], option_ids: [], ...x })),
    codes: S.codes_promo.filter(x => x.billetterie_id === b).sort((a, c) => a.code.localeCompare(c.code)).map(x => ({ debut: null, fin: null, utilisations_max: null, tarif_ids: [], ...x,
      utilisations: S.commandes.filter(c => c.code_promo_id === x.id && ["en_attente", "validee"].includes(c.etat)).length })),
  }));
  function parOrdre(k) { return (a, c) => (a.ordre || 0) - (c.ordre || 0) || String(a[k]).localeCompare(String(c[k])); }
  // Comme billet.controler
  const controler = (b, table, id) => {
    if (!b || !peutGerer(b)) refuse();
    if (!S.billetteries.some(x => x.id === b)) throw new Error("Billetterie introuvable.");
    if (id && !S[table].some(x => x.id === id && x.billetterie_id === b)) throw new Error("Élément introuvable.");
  };
  // Comme billet.ids
  const ids = (b, table, v) => {
    const r = [...new Set(Array.isArray(v) ? v.map(String) : [])];
    if (r.some(i => !S[table].some(x => x.id === i && x.billetterie_id === b))) throw new Error("Élément inconnu pour cette billetterie.");
    return r;
  };
  const texte = v => (v == null ? null : String(v).trim() || null);
  const entier = v => (v == null || v === "" ? null : Math.trunc(Number(v)));
  const ENREGISTRER = {
    tarif(b, x, p) {
      for (const k of ["nom", "type", "quantite_restante_affichee", "actif"]) if (k in p) x[k] = typeof p[k] === "string" ? p[k].trim() : p[k];
      if ("description" in p) x.description = texte(p.description);
      for (const k of ["montant_centimes", "minimum_centimes", "quantite_max", "max_par_commande"]) if (k in p) x[k] = entier(p[k]);
      x.montant_centimes = x.type === "gratuit" ? 0 : x.montant_centimes || 0;
      if (x.type !== "libre") x.minimum_centimes = null;
      if (!x.nom || x.nom.length > 80) contrainte("tarifs", "tarifs_nom_check");
      if (x.description && x.description.length > 250) contrainte("tarifs", "tarifs_description_check");
      if (!["fixe", "libre", "gratuit"].includes(x.type)) contrainte("tarifs", "tarifs_type_check");
      if (x.montant_centimes < 0) contrainte("tarifs", "tarifs_montant_centimes_check");
      if (x.minimum_centimes != null && x.minimum_centimes < 0) contrainte("tarifs", "tarifs_minimum_centimes_check");
      if (x.quantite_max != null && !(x.quantite_max > 0)) contrainte("tarifs", "tarifs_quantite_max_check");
      if (x.max_par_commande != null && !(x.max_par_commande > 0)) contrainte("tarifs", "tarifs_max_par_commande_check");
    },
    option(b, x, p) {
      const t = "tarif_ids" in p ? ids(b, "tarifs", p.tarif_ids) : null;
      for (const k of ["nom", "type", "obligatoire"]) if (k in p) x[k] = typeof p[k] === "string" ? p[k].trim() : p[k];
      if ("description" in p) x.description = texte(p.description);
      for (const k of ["prix_centimes", "quantite_max"]) if (k in p) x[k] = entier(p[k]);
      x.prix_centimes = x.type === "gratuit" ? 0 : x.prix_centimes || 0;
      if (t) x.tarif_ids = t;
      if (!x.nom || x.nom.length > 80) contrainte("options", "options_nom_check");
      if (x.description && x.description.length > 250) contrainte("options", "options_description_check");
      if (!["fixe", "gratuit"].includes(x.type)) contrainte("options", "options_type_check");
      if (x.prix_centimes < 0) contrainte("options", "options_prix_centimes_check");
      if (x.quantite_max != null && !(x.quantite_max > 0)) contrainte("options", "options_quantite_max_check");
    },
    question(b, x, p) {
      const t = "tarif_ids" in p ? ids(b, "tarifs", p.tarif_ids) : null;
      const o = "option_ids" in p ? ids(b, "options", p.option_ids) : null;
      for (const k of ["intitule", "type", "obligatoire"]) if (k in p) x[k] = typeof p[k] === "string" ? p[k].trim() : p[k];
      if ("valeurs" in p) { const v = (Array.isArray(p.valeurs) ? p.valeurs : []).map(s => String(s).trim()).filter(Boolean); x.valeurs = v.length ? v : null; }
      if (!x.intitule || x.intitule.length > 250) contrainte("questions", "questions_intitule_check");
      if (!["telephone", "code_postal", "date", "fichier", "liste", "nombre", "oui_non", "texte_court", "texte_long"].includes(x.type)) contrainte("questions", "questions_type_check");
      if (x.type === "liste" && !x.valeurs) throw new Error("Une liste de choix a besoin d'au moins un choix.");
      if (x.type !== "liste") x.valeurs = null;
      if (t) x.tarif_ids = t;
      if (o) x.option_ids = o;
    },
    code(b, x, p) {
      const t = "tarif_ids" in p ? ids(b, "tarifs", p.tarif_ids) : null;
      if ("code" in p) x.code = String(p.code ?? "").trim().toUpperCase();
      if ("reduction_type" in p) x.reduction_type = p.reduction_type;
      for (const k of ["valeur", "utilisations_max"]) if (k in p) x[k] = entier(p[k]);
      for (const k of ["debut", "fin"]) if (k in p) x[k] = p[k] || null;
      if (t) x.tarif_ids = t;
      if (!/^[A-Z0-9]{1,10}$/.test(x.code || "")) contrainte("codes_promo", "codes_promo_code_check");
      if (!["euros", "pourcent"].includes(x.reduction_type)) contrainte("codes_promo", "codes_promo_reduction_type_check");
      if (!(x.valeur > 0) || (x.reduction_type === "pourcent" && x.valeur > 100)) contrainte("codes_promo", "codes_promo_check");
      if (x.utilisations_max != null && !(x.utilisations_max > 0)) contrainte("codes_promo", "codes_promo_utilisations_max_check");
      if (S.codes_promo.some(c => c.billetterie_id === b && c.code === x.code && c.id !== x.id)) throw new Error("Ce code existe déjà pour cette billetterie.");
    },
  };
  window.__billetApi = {
    async moi() { return moi(); },
    async monDroit() { log("monDroit"); return monDroit(); },
    // Comme billet_admin_liste : billetteries que je gère, les plus récentes (date de début) d'abord, sans date en tête
    async adminListe() {
      log("adminListe");
      if (!monDroit()) refuse();
      const cle = b => (b.debut ? Date.parse(b.debut) : Infinity);
      return S.billetteries.filter(b => peutGerer(b.id)).sort((a, b) => cle(b) - cle(a)).map(fiche);
    },
    async adminLire(id) {
      log("adminLire", id);
      if (!peutGerer(id)) refuse();
      const b = S.billetteries.find(x => x.id === id);
      if (!b) throw new Error("Billetterie introuvable.");
      return fiche(b);
    },
    // Comme billet_admin_enregistrer, contraintes de la table comprises
    async adminEnregistrer(id, p) {
      log("adminEnregistrer", { id, p });
      if (!peutGerer(id || null)) refuse();
      let b = id ? S.billetteries.find(x => x.id === id) : { id: "b" + n++, etat: "brouillon", duree: "journee", lieu_pays: "France", places_restantes_affichees: false,
        don_propose: false, jeton_prive: Math.random().toString(16).slice(2, 18), cree_le: new Date().toISOString(), cree_par: moi() };
      if (!b) throw new Error("Billetterie introuvable.");
      const v = { ...b };
      for (const k of COLONNES) if (k in p) {
        let x = p[k];
        if (typeof x === "string") x = x.trim();
        if (TEXTE.has(k)) x = x || null;
        if (k === "slug") x = String(x || "").toLowerCase();
        if (k === "contact_email") x = x ? x.toLowerCase() : null;
        if (k === "couleur") x = x ? x.toLowerCase() : null;
        v[k] = x === undefined ? null : x;
      }
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.slug || "") || v.slug.length < 3 || v.slug.length > 80) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_slug_check\"");
      if (!v.nom || v.nom.length > 80) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_nom_check\"");
      if (v.presentation && v.presentation.length > 500) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_presentation_check\"");
      if (v.fin && v.debut && Date.parse(v.fin) < Date.parse(v.debut)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_check\"");
      if (v.jauge != null && !(v.jauge > 0)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_jauge_check\"");
      if (v.couleur && !/^#[0-9a-f]{6}$/.test(v.couleur)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_couleur_check\"");
      if (!["brouillon", "public", "prive", "archive"].includes(v.etat)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_etat_check\"");
      if (S.billetteries.some(x => x.slug === v.slug && x.id !== v.id)) throw new Error("Cette adresse est déjà prise par une autre billetterie.");
      v.modifie_le = new Date().toISOString();
      if (id) Object.assign(b, v); else S.billetteries.push(b = v);
      return fiche(b);
    },
    async adminSupprimer(id) {
      log("adminSupprimer", id);
      if (!peutGerer(id)) refuse();
      if (S.commandes.some(c => c.billetterie_id === id)) throw new Error("Cette billetterie a des commandes : archivez-la plutôt.");
      S.billetteries = S.billetteries.filter(b => b.id !== id);
    },
    async adminCatalogue(b) {
      log("adminCatalogue", b);
      controler(b, "tarifs", null);
      return catalogue(b);
    },
    // Comme billet_admin_<type>_enregistrer : nouvel ordre à la fin, une clé absente garde la valeur actuelle
    async adminElementEnregistrer(type, b, id, p) {
      log("adminElementEnregistrer", { type, b, id, p });
      const table = TABLES[type];
      if (!table) throw new Error("Type inconnu.");
      controler(b, table, id);
      const ancien = id ? S[table].find(x => x.id === id) : null;
      const x = ancien ? JSON.parse(JSON.stringify(ancien))
        : { id: type[0] + "n" + nElement++, billetterie_id: b, ordre: Math.max(0, ...S[table].filter(e => e.billetterie_id === b).map(e => e.ordre || 0)) + 1,
          ...(type === "tarif" ? { type: "fixe", actif: true } : type === "option" ? { type: "fixe" } : type === "question" ? { type: "texte_court" } : {}) };
      if (type === "code") delete x.ordre;
      ENREGISTRER[type](b, x, p || {});
      if (ancien) Object.assign(ancien, x); else S[table].push(x);
      return catalogue(b);
    },
    // Comme billet_admin_element_supprimer : seulement un élément qui n'a jamais servi
    async adminElementSupprimer(type, b, id) {
      log("adminElementSupprimer", { type, b, id });
      const table = TABLES[type];
      if (!table) throw new Error("Type inconnu.");
      controler(b, table, id || "-");
      if (type === "tarif" && S.participants.some(p => p.tarif_id === id)) throw new Error("Ce tarif a déjà des billets : désactivez-le plutôt.");
      if (type === "option" && S.options_choisies.some(c => c.option_id === id)) throw new Error("Cette option a déjà été choisie : retirez-la plutôt de tous les tarifs.");
      if (type === "question" && S.reponses.some(r => r.question_id === id)) throw new Error("Cette question a déjà des réponses : retirez-la plutôt de tous les tarifs et options.");
      if (type === "code" && S.commandes.some(c => c.code_promo_id === id)) throw new Error("Ce code a déjà servi : fixez plutôt sa date de fin.");
      S[table] = S[table].filter(x => x.id !== id);
      // Liens supprimés en cascade, comme les tables options_tarifs, questions_tarifs…
      const retirer = (k, v) => [...S.options, ...S.questions, ...S.codes_promo].forEach(e => { if (Array.isArray(e[k])) e[k] = e[k].filter(i => i !== v); });
      if (type === "tarif") retirer("tarif_ids", id);
      if (type === "option") retirer("option_ids", id);
      return catalogue(b);
    },
    // Comme billet_admin_ordonner
    async adminOrdonner(type, b, liste) {
      log("adminOrdonner", { type, b, ids: liste });
      const table = { tarif: "tarifs", option: "options", question: "questions" }[type];
      if (!table) throw new Error("Type inconnu.");
      controler(b, table, null);
      liste.forEach((id, i) => { const x = S[table].find(e => e.id === id && e.billetterie_id === b); if (x) x.ordre = i + 1; });
      return catalogue(b);
    },
    // Comme billet_evenement
    async evenement(slug, jeton) {
      log("evenement", { slug, jeton });
      const b = S.billetteries.find(x => x.slug === String(slug || "").trim().toLowerCase());
      if (!b || !(b.etat === "public" || (b.etat === "prive" && jeton && jeton === b.jeton_prive))) return null;
      const pris = prises(b.id), fin = t(b.fin || b.debut);
      const vente = b.vente_debut && now() < t(b.vente_debut) ? "pas_ouverte"
        : (b.vente_fin && now() > t(b.vente_fin)) || (fin && now() > fin) ? "terminee"
        : b.jauge && pris >= b.jauge ? "complet" : "ouverte";
      const lieu = b.lieu_nom || b.lieu_adresse || b.lieu_ville ? { nom: b.lieu_nom || null, adresse: b.lieu_adresse || null, code_postal: b.lieu_code_postal || null, ville: b.lieu_ville || null, pays: b.lieu_pays || null } : null;
      const tarifs = S.tarifs.filter(x => x.billetterie_id === b.id && x.actif !== false)
        .sort((a, c) => (a.ordre || 0) - (c.ordre || 0) || a.nom.localeCompare(c.nom))
        .map(x => ({
          id: x.id, nom: x.nom, description: x.description || null, type: x.type, montant_centimes: x.montant_centimes || 0,
          minimum_centimes: x.minimum_centimes ?? null, max_par_commande: x.max_par_commande ?? null,
          complet: !!x.quantite_max && prises(b.id, x.id) >= x.quantite_max,
          restants: x.quantite_restante_affichee && x.quantite_max ? Math.max(x.quantite_max - prises(b.id, x.id), 0) : null,
        }));
      return JSON.parse(JSON.stringify({
        slug: b.slug, nom: b.nom, type_campagne: b.type_campagne || null, presentation: b.presentation || null, description: b.description || null,
        duree: b.duree || "journee", debut: b.debut || null, fin: b.fin || null, lieu,
        contact_email: b.contact_email || null, contact_telephone: b.contact_telephone || null, couleur: b.couleur || null,
        vignette_url: b.vignette_url || null, banniere_url: b.banniere_url || null,
        don_propose: !!b.don_propose, don_suggere_centimes: b.don_suggere_centimes || null,
        vente, vente_debut: b.vente_debut || null, vente_fin: b.vente_fin || null,
        places_restantes: b.places_restantes_affichees && b.jauge ? Math.max(b.jauge - pris, 0) : null,
        tarifs,
      }));
    },
  };
};
