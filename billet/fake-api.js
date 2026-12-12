// [module billet] Faux serveur de la billetterie, injecté avant les scripts de la page (window.__billetApi).
// Mêmes règles que les fonctions de base billet_* (billet/sql) : à faire évoluer avec elles.
// window.__billetS contient les données (modifiables par les tests), window.__billetCalls la liste des appels.
// user : e-mail de la personne connectée (ou null) ; gestion : { e-mail: "toutes" | [ids des billetteries] }, comme les
// lignes de billet.gestionnaires (les administrateurs de l'annuaire n'ont pas de droit d'office)
// google : adresse que le faux bouton « Continuer avec Google » de l'application Entrées connecte (null : pas de bouton)
module.exports = function installBilletFakeApi({ data, user = null, gestion = {}, google = null }) {
  const S = JSON.parse(JSON.stringify(data));
  window.__billetS = S;
  window.__billetCalls = [];
  const log = (name, arg) => window.__billetCalls.push({ name, arg });
  const now = () => Date.now();
  const t = d => (d ? Date.parse(d) : null);
  // Comme billet.places_prises : avec un tarif, les billets de tous les tarifs du même nom (quota commun aux formules)
  const memeNom = (tarif, id) => { const t = S.tarifs.find(x => x.id === tarif), u = S.tarifs.find(x => x.id === id); return !!t && !!u && u.billetterie_id === t.billetterie_id && u.nom === t.nom; };
  const prises = (billetterie, tarif) => S.participants.filter(p => {
    const c = S.commandes.find(x => x.id === p.commande_id);
    if (!c || c.billetterie_id !== billetterie || (tarif && !memeNom(tarif, p.tarif_id))) return false;
    return ["valide", "hors_ligne"].includes(p.etat) || (p.etat === "en_attente" && c.etat === "en_attente" && t(c.expire_le) > now());
  }).length;
  const moi = () => (user ? String(user).toLowerCase() : null);
  const authCbs = [];
  // Comme billet_mon_droit et billet.peut_gerer
  const monDroit = () => { const g = gestion[moi()]; return g === "toutes" ? "toutes" : g?.length ? "gestionnaire" : null; };
  const peutGerer = id => { const g = gestion[moi()]; return g === "toutes" || (Array.isArray(g) && !!id && g.includes(id)); };
  const refuse = () => { throw new Error("Accès refusé."); };
  // Comme billet.fiche
  const fiche = b => ({ ...JSON.parse(JSON.stringify(b)),
    billets: S.participants.filter(p => ["valide", "hors_ligne"].includes(p.etat) && S.commandes.find(c => c.id === p.commande_id)?.billetterie_id === b.id).length,
    commandes: S.commandes.filter(c => c.billetterie_id === b.id).length });
  const COLONNES = ["slug", "nom", "type_campagne", "presentation", "sous_theme", "description", "duree", "debut", "fin", "lieu_nom", "lieu_adresse", "lieu_code_postal",
    "lieu_ville", "lieu_pays", "jauge", "places_restantes_affichees", "vente_debut", "vente_fin", "contact_email", "contact_telephone", "couleur",
    "vignette_url", "banniere_url", "banniere_video_url", "message_remerciement", "infos_pratiques", "don_propose", "don_suggere_centimes", "etat"];
  const TEXTE = new Set(["type_campagne", "presentation", "sous_theme", "description", "lieu_nom", "lieu_adresse", "lieu_code_postal", "lieu_ville", "lieu_pays", "contact_telephone", "vignette_url", "banniere_url", "banniere_video_url", "message_remerciement", "infos_pratiques"]);
  let n = S.billetteries.length + 1;
  for (const k of ["formules", "dates", "tarifs", "options", "questions", "codes_promo", "commandes", "participants", "options_choisies", "reponses", "reponses_payeur", "paiements", "stripe_payees",
    "administrateurs", "controles", "benevoles", "essais_code", "passages"]) S[k] ||= [];
  // Comme billet.nouveau_code_court (migration 17) : 8 caractères sans ambiguïté ; code_qr comme en base (36 hexadécimaux)
  const codeCourt = () => Array.from({ length: 8 }, () => "23456789ABCDEFGHJKMNPQRSTUVWXYZ"[Math.floor(Math.random() * 31)]).join("");
  const codeQr = () => Array.from({ length: 36 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
  S.participants.forEach(p => { p.code_qr ||= codeQr(); p.code_court ||= codeCourt(); });
  let nElement = 1;
  // Étape 2 (comme billet/sql/04_billet_fonctions_catalogue.sql). Liens tarifs / options gardés dans l'élément (tarif_ids, option_ids).
  // Comme billet.visible, billet.etat_vente, billet.options_prises et billet.code_valable
  const visible = (slug, jeton) => S.billetteries.find(x => x.slug === String(slug || "").trim().toLowerCase() && (x.etat === "public" || (x.etat === "prive" && jeton && jeton === x.jeton_prive))) || null;
  const etatVente = b => { const fin = t(b.fin || b.debut);
    return b.vente_debut && now() < t(b.vente_debut) ? "pas_ouverte" : (b.vente_fin && now() > t(b.vente_fin)) || (fin && now() > fin) ? "terminee" : b.jauge && prises(b.id) >= b.jauge ? "complet" : "ouverte"; };
  const optionsPrises = o => S.options_choisies.filter(oc => {
    const p = S.participants.find(x => x.id === oc.participant_id), c = p && S.commandes.find(x => x.id === p.commande_id);
    return oc.option_id === o && p && (["valide", "hors_ligne"].includes(p.etat) || (p.etat === "en_attente" && c?.etat === "en_attente" && t(c.expire_le) > now()));
  }).length;
  const codeValable = (b, code) => S.codes_promo.find(k => k.billetterie_id === b && k.code === String(code || "").trim().toUpperCase()
    && (!k.debut || now() >= t(k.debut)) && (!k.fin || now() <= t(k.fin))
    && (!k.utilisations_max || k.utilisations_max > S.commandes.filter(c => c.code_promo_id === k.id && (c.etat === "validee" || (c.etat === "en_attente" && t(c.expire_le) > now()))).length)) || null;
  // Comme billet.date_prise et billet.formule_restants (dates d'une formule gardées dans la formule : date_ids)
  const formulesDe = d => S.formules.filter(f => (f.date_ids || []).includes(d.id)).map(f => f.id);
  const datePrise = d => S.participants.filter(p => {
    const c = S.commandes.find(x => x.id === p.commande_id), f = S.tarifs.find(x => x.id === p.tarif_id)?.formule_id;
    return c && f && formulesDe(d).includes(f) && (["valide", "hors_ligne"].includes(p.etat) || (p.etat === "en_attente" && c.etat === "en_attente" && t(c.expire_le) > now()));
  }).length;
  const parDebut = (a, c) => t(a.debut) - t(c.debut) || String(a.nom).localeCompare(String(c.nom));
  const datesDe = f => { const ids = S.formules.find(x => x.id === f)?.date_ids || []; return S.dates.filter(d => ids.includes(d.id)).sort(parDebut); };
  const formuleRestants = f => { const ds = datesDe(f).filter(d => d.places); return ds.length ? Math.min(...ds.map(d => Math.max(d.places - datePrise(d), 0))) : null; };
  const formuleActive = id => !id || S.formules.find(f => f.id === id)?.actif !== false;
  const ordreFormule = id => (id ? S.formules.find(f => f.id === id)?.ordre ?? 0 : -Infinity);
  const TABLES = { tarif: "tarifs", option: "options", question: "questions", code: "codes_promo", formule: "formules", date: "dates" };
  const contrainte = (table, nom) => { throw new Error("new row for relation \"" + table + "\" violates check constraint \"" + nom + "\""); };
  const vendus = id => S.participants.filter(p => p.tarif_id === id && ["valide", "hors_ligne"].includes(p.etat)).length;
  const catalogue = b => JSON.parse(JSON.stringify({
    formules: S.formules.filter(x => x.billetterie_id === b).sort(parOrdre("nom")).map(x => ({ description: null, actif: true, ordre: 0, ...x,
      date_ids: x.date_ids || [], tarifs: S.tarifs.filter(e => e.formule_id === x.id).length })),
    dates: S.dates.filter(x => x.billetterie_id === b).sort(parDebut).map(x => ({ fin: null, places: null, ordre: 0, ...x, formule_ids: formulesDe(x), prises: datePrise(x) })),
    tarifs: S.tarifs.filter(x => x.billetterie_id === b).sort((a, c) => ordreFormule(a.formule_id) - ordreFormule(c.formule_id) || parOrdre("nom")(a, c)).map(x => ({ description: null, formule_id: null, minimum_centimes: null, quantite_max: null,
      max_par_commande: null, quantite_restante_affichee: false, actif: true, sans_nom: false, ordre: 0, ...x, vendus: vendus(x.id) })),
    options: S.options.filter(x => x.billetterie_id === b).sort(parOrdre("nom")).map(x => ({ description: null, quantite_max: null, obligatoire: false, icone: null, ordre: 0, tarif_ids: [], ...x,
      choisies: S.options_choisies.filter(c => c.option_id === x.id && ["valide", "hors_ligne"].includes(S.participants.find(p => p.id === c.participant_id)?.etat)).length })),
    questions: S.questions.filter(x => x.billetterie_id === b).sort(parOrdre("intitule")).map(x => ({ valeurs: null, obligatoire: false, cible: "participants", ordre: 0, tarif_ids: [], option_ids: [], ...x })),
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
      if ("formule_id" in p) x.formule_id = p.formule_id ? ids(b, "formules", [p.formule_id])[0] : null;
      for (const k of ["nom", "type", "quantite_restante_affichee", "actif"]) if (k in p) x[k] = typeof p[k] === "string" ? p[k].trim() : p[k];
      if ("sans_nom" in p) x.sans_nom = !!p.sans_nom;
      if ("sans_nom_texte" in p) x.sans_nom_texte = texte(p.sans_nom_texte);
      if (x.sans_nom_texte && x.sans_nom_texte.length > 300) contrainte("tarifs", "tarifs_sans_nom_texte_check");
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
      if ("icone" in p) x.icone = texte(p.icone);
      for (const k of ["prix_centimes", "quantite_max"]) if (k in p) x[k] = entier(p[k]);
      x.prix_centimes = x.type === "gratuit" ? 0 : x.prix_centimes || 0;
      if (t) x.tarif_ids = t;
      if (!x.nom || x.nom.length > 80) contrainte("options", "options_nom_check");
      if (x.description && x.description.length > 250) contrainte("options", "options_description_check");
      if (!["fixe", "gratuit"].includes(x.type)) contrainte("options", "options_type_check");
      if (x.prix_centimes < 0) contrainte("options", "options_prix_centimes_check");
      if (x.quantite_max != null && !(x.quantite_max > 0)) contrainte("options", "options_quantite_max_check");
      if (x.icone != null && !/^[a-z0-9-]{1,40}$/.test(x.icone)) contrainte("options", "options_icone_check");
    },
    question(b, x, p) {
      const t = "tarif_ids" in p ? ids(b, "tarifs", p.tarif_ids) : null;
      const o = "option_ids" in p ? ids(b, "options", p.option_ids) : null;
      for (const k of ["intitule", "type", "obligatoire", "cible"]) if (k in p) x[k] = typeof p[k] === "string" ? p[k].trim() : p[k];
      if ("valeurs" in p) { const v = (Array.isArray(p.valeurs) ? p.valeurs : []).map(s => String(s).trim()).filter(Boolean); x.valeurs = v.length ? v : null; }
      if (!x.intitule || x.intitule.length > 250) contrainte("questions", "questions_intitule_check");
      if (!["telephone", "code_postal", "date", "fichier", "liste", "nombre", "oui_non", "texte_court", "texte_long"].includes(x.type)) contrainte("questions", "questions_type_check");
      if (x.type === "liste" && !x.valeurs) throw new Error("Une liste de choix a besoin d'au moins un choix.");
      if (x.type !== "liste") x.valeurs = null;
      x.cible ||= "participants";
      if (!["payeur", "participants", "tous"].includes(x.cible)) contrainte("questions", "questions_cible_check");
      if (t) x.tarif_ids = t;
      if (o) x.option_ids = o;
      // Au payeur seul : ni tarifs ni options
      if (x.cible === "payeur") { x.tarif_ids = []; x.option_ids = []; }
    },
    formule(b, x, p) {
      if ("date_ids" in p) x.date_ids = ids(b, "dates", p.date_ids);
      for (const k of ["nom", "actif"]) if (k in p) x[k] = typeof p[k] === "string" ? p[k].trim() : p[k];
      if ("description" in p) x.description = texte(p.description);
      if (!x.nom || x.nom.length > 80) contrainte("formules", "formules_nom_check");
      if (x.description && x.description.length > 1000) contrainte("formules", "formules_description_check");
    },
    date(b, x, p) {
      if ("nom" in p) x.nom = String(p.nom ?? "").trim();
      if ("places" in p) x.places = entier(p.places);
      for (const k of ["debut", "fin"]) if (k in p) x[k] = p[k] || null;
      if (!x.nom || x.nom.length > 80) contrainte("dates", "dates_nom_check");
      if (x.places != null && !(x.places > 0)) contrainte("dates", "dates_places_check");
      if (!x.debut) throw new Error("null value in column \"debut\" of relation \"dates\" violates not-null constraint");
      if (x.fin && t(x.fin) < t(x.debut)) contrainte("dates", "dates_fin_check");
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
      if (v.sous_theme && v.sous_theme.length > 200) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_sous_theme_check\"");
      if (v.fin && v.debut && Date.parse(v.fin) < Date.parse(v.debut)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_check\"");
      if (v.jauge != null && !(v.jauge > 0)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_jauge_check\"");
      if (v.jauge != null && S.dates.some(d => d.billetterie_id === v.id)) throw new Error("billetteries_jauge_dates");
      if (v.couleur && !/^#[0-9a-f]{6}$/.test(v.couleur)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_couleur_check\"");
      if (!["brouillon", "public", "prive", "archive"].includes(v.etat)) throw new Error("new row for relation \"billetteries\" violates check constraint \"billetteries_etat_check\"");
      if (S.billetteries.some(x => x.slug === v.slug && x.id !== v.id)) throw new Error("Cette adresse est déjà prise par une autre billetterie.");
      v.modifie_le = new Date().toISOString();
      if (id) Object.assign(b, v); else S.billetteries.push(b = v);
      return fiche(b);
    },
    // Comme billet_images (espace de stockage) : l'image est gardée telle quelle, en adresse data:
    async adminImage(id, nom, blob) {
      log("adminImage", { id, nom, type: blob.type, taille: blob.size });
      if (!id || !S.billetteries.some(b => b.id === id) || !peutGerer(id)) refuse();
      return await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    },
    // Comme billet_banniere_video (espace « billet-videos » : MP4 ou WebM, 50 Mo au plus) : la vidéo n'est gardée que
    // le temps de la page (adresse blob:), trop lourde pour les données de démo gardées dans le navigateur
    async adminVideo(id, blob) {
      log("adminVideo", { id, type: blob.type, taille: blob.size });
      if (!id || !S.billetteries.some(b => b.id === id) || !peutGerer(id)) refuse();
      if (!["video/mp4", "video/webm"].includes(blob.type)) throw new Error("mime type " + blob.type + " is not supported");
      if (blob.size > 52428800) throw new Error("The object exceeded the maximum allowed size");
      return URL.createObjectURL(blob);
    },
    // Comme adminFichierSupprimer (photo ou vidéo retirée) : les droits, puis l'adresse blob: d'une vidéo libérée
    async adminFichierSupprimer(id, adresse) {
      log("adminFichierSupprimer", { id, adresse });
      if (!id || !S.billetteries.some(b => b.id === id) || !peutGerer(id)) refuse();
      if (String(adresse).startsWith("blob:")) URL.revokeObjectURL(adresse);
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
      const ancien = id ? S[table].find(x => x.id === id) : null, nomAvant = ancien?.nom;
      const x = ancien ? JSON.parse(JSON.stringify(ancien))
        : { id: type[0] + "n" + nElement++, billetterie_id: b, ordre: Math.max(0, ...S[table].filter(e => e.billetterie_id === b).map(e => e.ordre || 0)) + 1,
          ...(type === "tarif" ? { type: "fixe", actif: true } : type === "option" ? { type: "fixe" } : type === "question" ? { type: "texte_court" } : type === "formule" ? { actif: true } : {}) };
      if (type === "code") delete x.ordre;
      ENREGISTRER[type](b, x, p || {});
      if (ancien) Object.assign(ancien, x); else S[table].push(x);
      // Comme le déclencheur quota_par_nom : un tarif nouveau ou renommé reprend le quota des tarifs de son nom ; un quota
      // changé est recopié sur eux
      if (type === "tarif") {
        const t = ancien || x, autres = S.tarifs.filter(u => u.billetterie_id === b && u.nom === t.nom && u.id !== t.id);
        if (autres.length && (!ancien || nomAvant !== t.nom)) Object.assign(t, { quantite_max: autres[0].quantite_max ?? null, quantite_restante_affichee: !!autres[0].quantite_restante_affichee });
        else if (autres.length) for (const u of autres) Object.assign(u, { quantite_max: t.quantite_max ?? null, quantite_restante_affichee: !!t.quantite_restante_affichee });
      }
      // Comme le déclencheur jauge_sans_dates : une billetterie avec des dates n'a plus de jauge totale
      if (type === "date" && !ancien) { const bb = S.billetteries.find(e => e.id === b); if (bb) bb.jauge = null; }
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
      if (type === "question" && [...S.reponses, ...S.reponses_payeur].some(r => r.question_id === id)) throw new Error("Cette question a déjà des réponses : retirez-la plutôt de tous les tarifs et options.");
      if (type === "code" && S.commandes.some(c => c.code_promo_id === id)) throw new Error("Ce code a déjà servi : fixez plutôt sa date de fin.");
      if (type === "formule" && S.tarifs.some(x => x.formule_id === id)) throw new Error("Cette formule a encore des tarifs : rattachez-les à une autre formule, ou désactivez-la plutôt.");
      S[table] = S[table].filter(x => x.id !== id);
      // Liens supprimés en cascade, comme les tables options_tarifs, questions_tarifs…
      const retirer = (k, v) => [...S.options, ...S.questions, ...S.codes_promo].forEach(e => { if (Array.isArray(e[k])) e[k] = e[k].filter(i => i !== v); });
      if (type === "tarif") retirer("tarif_ids", id);
      if (type === "option") retirer("option_ids", id);
      if (type === "date") S.formules.forEach(f => { f.date_ids = (f.date_ids || []).filter(i => i !== id); });
      return catalogue(b);
    },
    // Comme billet_admin_ordonner
    async adminOrdonner(type, b, liste) {
      log("adminOrdonner", { type, b, ids: liste });
      const table = { tarif: "tarifs", option: "options", question: "questions", formule: "formules" }[type];
      if (!table) throw new Error("Type inconnu.");
      controler(b, table, null);
      liste.forEach((id, i) => { const x = S[table].find(e => e.id === id && e.billetterie_id === b); if (x) x.ordre = i + 1; });
      return catalogue(b);
    },
    // Comme billet_evenement
    async evenement(slug, jeton) {
      log("evenement", { slug, jeton });
      const b = visible(slug, jeton);
      if (!b) return null;
      const pris = prises(b.id);
      const lieu = b.lieu_nom || b.lieu_adresse || b.lieu_ville ? { nom: b.lieu_nom || null, adresse: b.lieu_adresse || null, code_postal: b.lieu_code_postal || null, ville: b.lieu_ville || null, pays: b.lieu_pays || null } : null;
      const tarifs = S.tarifs.filter(x => x.billetterie_id === b.id && x.actif !== false && formuleActive(x.formule_id))
        .sort(parOrdre("nom"))
        .map(x => ({
          id: x.id, nom: x.nom, description: x.description || null, type: x.type, formule_id: x.formule_id || null, montant_centimes: x.montant_centimes || 0,
          minimum_centimes: x.minimum_centimes ?? null, max_par_commande: x.max_par_commande ?? null, sans_nom: !!x.sans_nom, sans_nom_texte: x.sans_nom_texte || null,
          complet: !!x.quantite_max && prises(b.id, x.id) >= x.quantite_max,
          restants: x.quantite_restante_affichee && x.quantite_max ? Math.max(x.quantite_max - prises(b.id, x.id), 0) : null,
        }));
      const options = S.options.filter(x => x.billetterie_id === b.id).sort(parOrdre("nom")).map(o => ({
        id: o.id, nom: o.nom, description: o.description || null, type: o.type, prix_centimes: o.prix_centimes || 0, obligatoire: !!o.obligatoire, icone: o.icone || null,
        complet: !!o.quantite_max && optionsPrises(o.id) >= o.quantite_max, tarif_ids: o.tarif_ids || [] }));
      const questions = S.questions.filter(x => x.billetterie_id === b.id && x.type !== "fichier").sort(parOrdre("intitule")).map(q => ({
        id: q.id, intitule: q.intitule, type: q.type, valeurs: q.valeurs || null, obligatoire: !!q.obligatoire, cible: q.cible || "participants", tarif_ids: q.tarif_ids || [], option_ids: q.option_ids || [] }));
      return JSON.parse(JSON.stringify({
        slug: b.slug, nom: b.nom, type_campagne: b.type_campagne || null, presentation: b.presentation || null, sous_theme: b.sous_theme || null, description: b.description || null,
        duree: b.duree || "journee", debut: b.debut || null, fin: b.fin || null, lieu,
        contact_email: b.contact_email || null, contact_telephone: b.contact_telephone || null, couleur: b.couleur || null,
        vignette_url: b.vignette_url || null, banniere_url: b.banniere_url || null, banniere_video_url: b.banniere_video_url || null,
        don_propose: !!b.don_propose, don_suggere_centimes: b.don_suggere_centimes || null,
        vente: etatVente(b), vente_debut: b.vente_debut || null, vente_fin: b.vente_fin || null,
        places_restantes: b.places_restantes_affichees && b.jauge ? Math.max(b.jauge - pris, 0) : null,
        formules: S.formules.filter(f => f.billetterie_id === b.id && f.actif !== false && tarifs.some(x => x.formule_id === f.id)).sort(parOrdre("nom")).map(f => {
          const r = formuleRestants(f.id);
          return { id: f.id, nom: f.nom, description: f.description || null, complet: r === 0, restants: b.places_restantes_affichees ? r : null,
            dates: datesDe(f.id).map(d => ({ nom: d.nom, debut: d.debut, fin: d.fin || null })) };
        }),
        tarifs, options, questions, codes_promo: S.codes_promo.some(k => k.billetterie_id === b.id),
      }));
    },
    // Comme billet_code_verifier
    async codeVerifier(slug, jeton, code) {
      log("codeVerifier", { slug, jeton, code });
      const b = visible(slug, jeton);
      if (!b) throw new Error("Événement introuvable.");
      const k = codeValable(b.id, code);
      if (!k) throw new Error("Ce code n'est pas valable.");
      return { code: k.code, reduction_type: k.reduction_type, valeur: k.valeur, tarif_ids: k.tarif_ids || [] };
    },
    // Comme billet_commander : prix recalculé ici, places vérifiées, commande à 0 € validée tout de suite
    async commander(slug, jeton, p) {
      log("commander", { slug, jeton, p });
      const b = visible(slug, jeton);
      if (!b) throw new Error("Événement introuvable.");
      if (etatVente(b) !== "ouverte") throw new Error("La vente n'est pas ouverte.");
      const payeur = p?.payeur || {}, pr = String(payeur.prenom || "").trim(), nm = String(payeur.nom || "").trim(), email = String(payeur.email || "").trim().toLowerCase();
      if (!pr || !nm || pr.length > 80 || nm.length > 80) throw new Error("Indiquez le prénom et le nom du payeur.");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("L'adresse e-mail du payeur n'est pas valide.");
      const parts = Array.isArray(p.participants) ? p.participants : [];
      if (!parts.length) throw new Error("Choisissez au moins un billet.");
      if (parts.length > 50) throw new Error("Pas plus de 50 billets par commande.");
      const nb = {};
      for (const x of parts) nb[x.tarif_id] = (nb[x.tarif_id] || 0) + 1;
      for (const [id, n] of Object.entries(nb)) {
        const t = S.tarifs.find(x => x.id === id && x.billetterie_id === b.id && x.actif !== false);
        if (!t) throw new Error("Ce tarif n'est plus proposé.");
        if (t.max_par_commande && n > t.max_par_commande) throw new Error("Pas plus de " + t.max_par_commande + " billet(s) « " + t.nom + " » par commande.");
        // Comme le déclencheur controler_quota_tarif : quota commun aux tarifs du même nom
        const n2 = Object.entries(nb).filter(([id2]) => memeNom(id, id2)).reduce((a, [, k]) => a + k, 0);
        if (t.quantite_max && prises(b.id, t.id) + n2 > t.quantite_max) throw new Error("Il ne reste plus assez de billets « " + t.nom + " ».");
      }
      if (b.jauge && prises(b.id) + parts.length > b.jauge) throw new Error("Il ne reste plus assez de places.");
      // Comme le déclencheur billet.controler_dates, billet par billet
      const ajoutes = new Map();
      for (const x of parts) {
        const f = S.formules.find(e => e.id === S.tarifs.find(tt => tt.id === x.tarif_id)?.formule_id);
        if (!f) continue;
        if (f.actif === false) throw new Error("La formule « " + f.nom + " » n'est plus proposée.");
        for (const d of datesDe(f.id).filter(e => e.places)) {
          ajoutes.set(d.id, (ajoutes.get(d.id) || 0) + 1);
          if (datePrise(d) + ajoutes.get(d.id) > d.places) throw new Error("Il ne reste plus assez de places « " + d.nom + " ».");
        }
      }
      let k = null;
      if (String(p.code || "").trim()) { k = codeValable(b.id, p.code); if (!k) throw new Error("Ce code n'est pas valable."); }
      let don = 0;
      if (b.don_propose && p.don_centimes != null && p.don_centimes !== "") {
        don = Math.trunc(Number(p.don_centimes));
        if (!(don >= 0 && don <= 1000000)) throw new Error("Le montant du don n'est pas valide.");
      }
      // Tout est vérifié avant d'écrire (la base annule tout en cas d'erreur)
      const id = "cmd" + (S.commandes.length + 1), nouveaux = [], choix = [], reps = [], repsPayeur = [];
      // Comme billet.reponse_valable
      const controler = (q, brut) => {
        const val = String(brut ?? "").trim();
        if (!val) { if (q.obligatoire) throw new Error("Réponse obligatoire : « " + q.intitule + " »."); return null; }
        const ok = { liste: () => (q.valeurs || []).includes(val), oui_non: () => ["oui", "non"].includes(val), nombre: () => /^-?[0-9]{1,9}([.,][0-9]{1,4})?$/.test(val),
          date: () => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(val) && new Date(val + "T00:00:00Z").toISOString().slice(0, 10) === val,
          code_postal: () => /^[0-9A-Za-z -]{3,10}$/.test(val), telephone: () => /^[0-9 +().-]{6,20}$/.test(val),
          texte_court: () => val.length <= 250, texte_long: () => val.length <= 2000 }[q.type];
        if (ok && !ok()) throw new Error("Réponse non valable : « " + q.intitule + " ».");
        return val;
      };
      // Questions posées au payeur (seul ou avec les participants), une fois par commande
      for (const q of S.questions.filter(q => q.billetterie_id === b.id && q.type !== "fichier" && (q.cible || "participants") !== "participants").sort(parOrdre("intitule"))) {
        const val = controler(q, p.payeur?.reponses?.[q.id]);
        if (val != null) repsPayeur.push({ commande_id: id, question_id: q.id, valeur: val });
      }
      let total = 0, reduc = 0;
      for (const [i, x] of parts.entries()) {
        const t = S.tarifs.find(e => e.id === x.tarif_id);
        // « Ne pas demander nom et prénom » (migration 27): no name, no answers; the participant bears the tarif's name
        const xp = t.sans_nom ? "" : String(x.prenom || "").trim(), xn = t.sans_nom ? t.nom : String(x.nom || "").trim();
        if (!t.sans_nom && (!xp || !xn) || xp.length > 80 || xn.length > 80) throw new Error("Indiquez le prénom et le nom de chaque participant.");
        const initial = t.type === "fixe" ? t.montant_centimes : t.type === "gratuit" ? 0 : (x.montant_centimes == null || x.montant_centimes === "" ? -1 : Math.trunc(Number(x.montant_centimes)));
        if (t.type === "libre" && !(initial >= (t.minimum_centimes || 0) && initial <= 1000000))
          throw new Error("Le prix libre de « " + t.nom + " » doit être d'au moins " + ((t.minimum_centimes || 0) / 100).toFixed(2).replace(".", ",") + " €.");
        const r = k && (!(k.tarif_ids || []).length || k.tarif_ids.includes(t.id))
          ? Math.min(initial, k.reduction_type === "pourcent" ? Math.round(initial * k.valeur / 100) : k.valeur) : 0;
        const pid = id + "-p" + (i + 1);
        nouveaux.push({ id: pid, commande_id: id, tarif_id: t.id, prenom: xp, nom: xn, montant_initial_centimes: initial, montant_centimes: initial - r, etat: "en_attente", code_qr: codeQr(), code_court: codeCourt() });
        total += initial - r; reduc += r;
        const opts = [...new Set([...(Array.isArray(x.options) ? x.options : []), ...S.options.filter(o => o.obligatoire && (o.tarif_ids || []).includes(t.id)).map(o => o.id)])];
        for (const oid of opts) {
          const o = S.options.find(e => e.id === oid);
          if (!o) throw new Error("Option inconnue.");
          if (o.billetterie_id !== b.id || !(o.tarif_ids || []).includes(t.id)) throw new Error("L'option « " + o.nom + " » n'est pas proposée avec ce tarif.");
          if (o.quantite_max && optionsPrises(o.id) + choix.filter(c => c.option_id === o.id).length >= o.quantite_max) throw new Error("Il ne reste plus d'option « " + o.nom + " ».");
          choix.push({ participant_id: pid, option_id: o.id, montant_centimes: o.prix_centimes || 0 });
          total += o.prix_centimes || 0;
        }
        const questions = t.sans_nom ? [] : S.questions.filter(q => q.billetterie_id === b.id && q.type !== "fichier" && q.cible !== "payeur" && ((q.tarif_ids || []).includes(t.id) || (q.option_ids || []).some(o => opts.includes(o))));
        for (const q of questions) {
          const val = controler(q, x.reponses?.[q.id]);
          if (val != null) reps.push({ participant_id: pid, question_id: q.id, valeur: val });
        }
      }
      total += don;
      const c = { id, numero: 1000 + S.commandes.length + 1, billetterie_id: b.id, payeur_prenom: pr, payeur_nom: nm, payeur_email: email, code_promo_id: k?.id || null,
        jeton: Array.from({ length: 48 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join(""), cree_le: new Date().toISOString(),
        total_centimes: total, reduction_centimes: reduc, don_centimes: total ? don : 0, etat: total ? "en_attente" : "validee", expire_le: total ? new Date(now() + 30 * 6e4).toISOString() : null };
      if (!total) nouveaux.forEach(x => { x.etat = "valide"; });
      S.commandes.push(c); S.participants.push(...nouveaux); S.options_choisies.push(...choix); S.reponses.push(...reps); S.reponses_payeur.push(...repsPayeur);
      return { numero: c.numero, jeton: c.jeton, etat: c.etat, total_centimes: c.total_centimes, reduction_centimes: c.reduction_centimes, don_centimes: c.don_centimes, expire_le: c.expire_le };
    },
    // Comme la fonction Edge billet-paiement (action « ouvrir ») et billet_paiement_ouvrir : session Stripe simulée.
    // S.stripe_payees : sessions que « Stripe » dira payées (les tests et la version de test les y ajoutent).
    async payer(jeton) {
      log("payer", jeton);
      const c = S.commandes.find(x => x.jeton === jeton);
      if (!c) throw new Error("Commande introuvable.");
      if (c.etat === "validee") throw new Error("Cette commande est déjà payée.");
      if (c.etat !== "en_attente" || t(c.expire_le) <= now()) throw new Error("Cette commande a expiré : refaites-la depuis la page de l'événement.");
      c.expire_le = new Date(Math.max(t(c.expire_le), now() + 35 * 6e4)).toISOString();
      const session = "cs_simule_" + (S.paiements.length + 1);
      S.paiements.push({ id: "pa" + (S.paiements.length + 1), commande_id: c.id, montant_centimes: c.total_centimes, moyen: "carte", en_ligne: true, etat: "en_attente", stripe_session: session, cree_le: new Date().toISOString() });
      return { url: "https://checkout.stripe.com/c/pay/" + session };
    },
    // Comme l'action « verifier » : confirme la commande si une de ses sessions est payée
    async verifierPaiement(jeton) {
      log("verifierPaiement", jeton);
      const c = S.commandes.find(x => x.jeton === jeton);
      if (!c) throw new Error("Commande introuvable.");
      const pa = S.paiements.find(x => x.commande_id === c.id && x.etat === "en_attente" && S.stripe_payees.includes(x.stripe_session));
      if (!pa) return { resultat: null };
      Object.assign(pa, { etat: "paye", paye_le: new Date().toISOString(), stripe_paiement: "pi_simule" });
      if (["en_attente", "expiree"].includes(c.etat)) {
        S.participants.filter(x => x.commande_id === c.id && x.etat === "en_attente").forEach(x => { x.etat = "valide"; });
        Object.assign(c, { etat: "validee", expire_le: null });
      }
      return { resultat: { numero: c.numero, etat: c.etat } };
    },
    // Comme l'action « annuler » de billet-paiement puis billet_commande_annuler : une session « payée » confirme la
    // commande ; les autres sessions en attente sont fermées ; la commande non payée passe à « annulée »
    // E-mail with the tickets: once per confirmed order (billet_envoi_reserver), nothing is really sent here
    async envoyerBillets(jeton) {
      log("envoyerBillets", jeton);
      const c = S.commandes.find(x => x.jeton === jeton);
      if (!c || c.etat !== "validee" || c.billets_envoyes_le) return { envoye: false, deja: true };
      c.billets_envoyes_le = new Date().toISOString();
      return { envoye: true, essai: true };
    },
    async viderCommande(jeton) {
      log("viderCommande", jeton);
      const c = S.commandes.find(x => x.jeton === jeton);
      if (!c) throw new Error("Commande introuvable.");
      const r = await this.verifierPaiement(jeton);
      if (r.resultat) return r;
      S.paiements.filter(x => x.commande_id === c.id && x.etat === "en_attente").forEach(x => { x.etat = "refuse"; });
      if (c.etat === "validee") throw new Error("Cette commande est déjà payée.");
      if (["en_attente", "expiree"].includes(c.etat)) {
        S.participants.filter(x => x.commande_id === c.id && x.etat === "en_attente").forEach(x => { x.etat = "annule"; });
        Object.assign(c, { etat: "annulee", expire_le: null });
      }
      return { resultat: { numero: c.numero, etat: c.etat } };
    },
    // Comme billet_commande : la commande vue par son acheteur (lien secret)
    async commande(jeton) {
      log("commande", jeton);
      const c = jeton && String(jeton).length >= 32 ? S.commandes.find(x => x.jeton === jeton) : null;
      if (!c) return null;
      const b = S.billetteries.find(x => x.id === c.billetterie_id);
      const ordre = t => { const x = S.tarifs.find(e => e.id === t); return x?.formule_id ? (ordreFormule(x.formule_id) + 1) * 1000 + (x.ordre || 0) : x?.ordre || 0; };
      return JSON.parse(JSON.stringify({
        numero: c.numero, etat: c.etat === "en_attente" && t(c.expire_le) <= now() ? "expiree" : c.etat,
        total_centimes: c.total_centimes, reduction_centimes: c.reduction_centimes, don_centimes: c.don_centimes, expire_le: c.expire_le, cree_le: c.cree_le,
        payeur: { prenom: c.payeur_prenom, nom: c.payeur_nom, email: c.payeur_email },
        // Infos pratiques (migration 29): full place and contact
        billetterie: { nom: b.nom, slug: b.slug, debut: b.debut || null, fin: b.fin || null, duree: b.duree || "journee", lieu_nom: b.lieu_nom || null,
          lieu_adresse: b.lieu_adresse || null, lieu_code_postal: b.lieu_code_postal || null, lieu_ville: b.lieu_ville || null,
          contact_email: b.contact_email || null, contact_telephone: b.contact_telephone || null,
          // Banner (migration 30)
          presentation: b.presentation || null, sous_theme: b.sous_theme || null, banniere_url: b.banniere_url || null, banniere_video_url: b.banniere_video_url || null,
          couleur: b.couleur || null, message_remerciement: b.message_remerciement || null },
        participants: S.participants.filter(x => x.commande_id === c.id).sort((a, d) => ordre(a.tarif_id) - ordre(d.tarif_id)).map(x => ({
          prenom: x.prenom, nom: x.nom, tarif: S.tarifs.find(e => e.id === x.tarif_id)?.nom,
          formule: S.formules.find(f => f.id === S.tarifs.find(e => e.id === x.tarif_id)?.formule_id)?.nom || null, montant_centimes: x.montant_centimes, etat: x.etat,
          options: S.options_choisies.filter(oc => oc.participant_id === x.id).map(oc => S.options.find(o => o.id === oc.option_id)?.nom),
          options_centimes: S.options_choisies.filter(oc => oc.participant_id === x.id).reduce((a, oc) => a + (oc.montant_centimes || 0), 0),
          dates: (() => { const f = S.tarifs.find(e => e.id === x.tarif_id)?.formule_id; return f ? datesDe(f).map(d => ({ debut: d.debut, fin: d.fin || null })) : []; })(),
          // No QR code for the buyer on a ticket without a name (migration 27)
          sans_nom: !!S.tarifs.find(e => e.id === x.tarif_id)?.sans_nom,
          ...(() => { const qr = ["valide", "hors_ligne"].includes(x.etat) && !S.tarifs.find(e => e.id === x.tarif_id)?.sans_nom;
            return { code_qr: qr ? x.code_qr : null, code_court: qr ? x.code_court : null }; })() })),
      }));
    },

    // ——— Contrôle des entrées (application Entrées), comme billet/sql/18_billet_entrees_equipe.sql ———
    // Comme billet_admin_administrateurs : lecture (emails vide) ou remplacement de la liste
    async adminAdministrateurs(billetterie, emails = null) {
      log("adminAdministrateurs", { billetterie, emails });
      if (!billetterie || !peutGerer(billetterie)) refuse();
      if (emails) {
        if (emails.length > 30) throw new Error("Pas plus de 30 administrateurs par événement.");
        const propres = emails.map(e => String(e).trim().toLowerCase());
        const faux = propres.find(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
        if (faux != null) throw new Error("Adresse invalide : " + faux);
        S.administrateurs = S.administrateurs.filter(a => a.billetterie_id !== billetterie || propres.includes(a.email));
        for (const e of new Set(propres)) if (!S.administrateurs.some(a => a.billetterie_id === billetterie && a.email === e)) S.administrateurs.push({ billetterie_id: billetterie, email: e, ajoute_par: moi() });
      }
      return S.administrateurs.filter(a => a.billetterie_id === billetterie).map(a => a.email).sort();
    },
    // Connexion de l'organisateur (Google) ; null : personne
    async entreesSession() { return moi(); },
    async googleButton(el, onError) {
      if (!google) { onError("Connexion Google indisponible."); return; }
      el.innerHTML = '<button type="button" class="btn btn-ghost en-google-faux">Continuer avec Google (version de test)</button>';
      el.firstChild.addEventListener("click", () => { user = google; authCbs.forEach(cb => cb(moi())); });
    },
    onAuth(cb) { authCbs.push(cb); },
    async deconnecter() { user = null; authCbs.forEach(cb => cb(null)); },
    // Comme billet_entrees_moi
    async entreesMoi() {
      log("entreesMoi");
      if (!moi()) return null;
      return { email: moi(), evenements: S.billetteries.filter(b => b.etat !== "brouillon" && estAdminEvenement(b.id)).sort((a, b) => (t(a.debut) ?? Infinity) - (t(b.debut) ?? Infinity)).map(b => ({
        id: b.id, nom: b.nom, debut: b.debut || null, fin: b.fin || null, duree: b.duree || "journee", lieu_nom: b.lieu_nom || null, lieu_ville: b.lieu_ville || null,
        couleur: b.couleur || null, etat: b.etat, billets: fiche(b).billets,
        controle: (k => (k ? { ouvert: !k.ferme_le, ferme_le: k.ferme_le || null } : null))(S.controles.find(k => k.billetterie_id === b.id)) })) };
    },
    async entreesEquipe(billetterie) { log("entreesEquipe", billetterie); adminEvenement(billetterie); return equipe(billetterie); },
    async entreesOuvrir(billetterie) {
      log("entreesOuvrir", billetterie); adminEvenement(billetterie);
      const k = S.controles.find(x => x.billetterie_id === billetterie);
      if (!k) S.controles.push({ billetterie_id: billetterie, code: codeEquipe(), ouvert_le: new Date().toISOString(), ouvert_par: moi(), ferme_le: null });
      else if (k.ferme_le) Object.assign(k, { code: codeEquipe(), ouvert_le: new Date().toISOString(), ouvert_par: moi(), ferme_le: null, ferme_par: null });
      return equipe(billetterie);
    },
    async entreesNouveauCode(billetterie) {
      log("entreesNouveauCode", billetterie); adminEvenement(billetterie);
      const k = S.controles.find(x => x.billetterie_id === billetterie && !x.ferme_le);
      if (!k) throw new Error("Le contrôle des entrées n'est pas ouvert.");
      k.code = codeEquipe();
      return equipe(billetterie);
    },
    async entreesRetirer(billetterie, benevole) {
      log("entreesRetirer", { billetterie, benevole }); adminEvenement(billetterie);
      const v = S.benevoles.find(x => x.id === benevole && x.billetterie_id === billetterie && !x.retire_le);
      if (v) Object.assign(v, { retire_le: new Date().toISOString(), retire_par: moi() });
      return equipe(billetterie);
    },
    // Comme billet_entrees_rejoindre : { jeton, benevole, billetterie } ou { erreur }
    async entreesRejoindre(code, prenom) {
      log("entreesRejoindre", { code, prenom });
      if (S.essais_code.filter(e => e > now() - 10 * 6e4).length >= 60) return { erreur: "Trop d'essais : réessayez dans quelques minutes." };
      const p = String(prenom || "").trim();
      if (!p || p.length > 40) return { erreur: "Indiquez votre prénom." };
      const k = S.controles.find(x => x.code === String(code || "").replace(/\s/g, "") && !x.ferme_le);
      const b = k && S.billetteries.find(x => x.id === k.billetterie_id);
      if (b && !dansLesDates(b)) return { erreur: "Ce code ne marche que de la veille de l'événement au lendemain de sa fin." };
      if (!b) { S.essais_code.push(now()); return { erreur: "Code inconnu, ou contrôle des entrées fermé." }; }
      const v = { id: "v" + (S.benevoles.length + 1), billetterie_id: b.id, prenom: p, jeton: hex(48), rejoint_le: new Date().toISOString(), vu_le: new Date().toISOString(), retire_le: null };
      S.benevoles.push(v);
      return { jeton: v.jeton, benevole: { id: v.id, prenom: v.prenom }, billetterie: evtBenevole(b) };
    },
    // Comme billet_entrees_benevole
    async entreesBenevole(jeton) {
      log("entreesBenevole"); reseau();
      const v = jeton && String(jeton).length >= 32 ? S.benevoles.find(x => x.jeton === jeton && !x.retire_le) : null;
      const b = v && S.billetteries.find(x => x.id === v.billetterie_id);
      if (!b || !S.controles.some(k => k.billetterie_id === b.id && !k.ferme_le) || !dansLesDates(b)) return null;
      v.vu_le = new Date().toISOString();
      return { benevole: { id: v.id, prenom: v.prenom }, billetterie: evtBenevole(b) };
    },
    // Comme billet_entrees_liste
    async entreesListe(jeton) {
      log("entreesListe"); reseau();
      const v = benevoleActif(jeton);
      v.vu_le = new Date().toISOString();
      const billets = [];
      for (const p of S.participants) {
        const c = S.commandes.find(x => x.id === p.commande_id);
        if (!c || c.billetterie_id !== v.billetterie_id || (p.etat === "en_attente" && !(c.etat === "en_attente" && t(c.expire_le) > now()))) continue;
        billets.push({ ...billetVu(p.id), h: await sha256(p.code_qr), c: await sha256(p.code_court),
          periodes: datesDuTarif(p.tarif_id).sort((a, b) => t(a.debut) - t(b.debut)).map(d => [jourParis(d.debut), jourParis(d.fin || d.debut)]) });
      }
      return { maj: new Date().toISOString(), billets };
    },
    // Comme billet_entrees_envoyer
    async entreesEnvoyer(jeton, p) {
      log("entreesEnvoyer", p); reseau();
      const v = benevoleActif(jeton);
      v.vu_le = new Date().toISOString();
      let n = 0, nd = 0;
      for (const e of p.passages || []) {
        if (S.passages.some(y => y.id === e.id) || !["vert", "orange", "laisse", "rouge"].includes(e.resultat)) continue;
        const le = new Date(Math.min(Math.max(t(e.le) || now(), now() - 3 * 864e5), now())).toISOString();
        const pa = S.participants.find(x => x.id === e.participant && S.commandes.find(c => c.id === x.commande_id)?.billetterie_id === v.billetterie_id);
        let doublon = false;
        if (pa && ["vert", "laisse"].includes(e.resultat)) {
          if (!pa.controle_le) Object.assign(pa, { controle_le: le, controle_par: v.prenom });
          else if (e.resultat === "vert") { doublon = true; nd++; }
        }
        S.passages.push({ id: e.id, billetterie_id: v.billetterie_id, participant_id: pa?.id || null, benevole_id: v.id, par: v.prenom, le, resultat: e.resultat,
          raison: e.raison || null, mode: ["scan", "code", "recherche"].includes(e.mode) ? e.mode : "scan", hors_ligne: true, doublon, annule_le: null });
        n++;
      }
      for (const id of p.annulations || []) {
        const x = S.passages.find(y => y.id === id && y.benevole_id === v.id && ["vert", "laisse"].includes(y.resultat) && !y.annule_le);
        if (!x) continue;
        Object.assign(x, { annule_le: new Date().toISOString(), annule_par: v.prenom });
        if (x.resultat === "vert" && !S.passages.some(y => y.participant_id === x.participant_id && y.resultat === "vert" && !y.annule_le))
          Object.assign(S.participants.find(pp => pp.id === x.participant_id), { controle_le: null, controle_par: null });
      }
      return { recus: n, doublons: nd };
    },
    // Comme billet_entrees_passer
    async entreesPasser(jeton, p) {
      log("entreesPasser", p); reseau();
      const v = benevoleActif(jeton);
      const ancien = S.passages.find(x => x.id === p.id);
      if (ancien) { if (ancien.benevole_id !== v.id) throw new Error("Passage inconnu."); return reponsePassage(ancien); }
      v.vu_le = new Date().toISOString();
      const mode = "qr" in p ? "scan" : "code" in p ? "code" : "recherche";
      let pa = mode === "scan" ? S.participants.find(x => x.code_qr === String(p.qr).trim())
        : mode === "code" ? S.participants.find(x => x.code_court === String(p.code).replace(/[^0-9A-Za-z]/g, "").toUpperCase())
        : S.participants.find(x => x.id === p.participant && S.commandes.find(c => c.id === x.commande_id)?.billetterie_id === v.billetterie_id);
      const c = pa && S.commandes.find(x => x.id === pa.commande_id);
      let res, rai, autre = null, deja = null;
      if (!pa) [res, rai] = ["rouge", "inconnu"];
      else if (c.billetterie_id !== v.billetterie_id) { [res, rai] = ["rouge", "autre_evenement"]; autre = S.billetteries.find(b => b.id === c.billetterie_id)?.nom; pa = null; }
      else if (["annule", "rembourse"].includes(pa.etat)) [res, rai] = ["rouge", "annule"];
      else if (pa.etat === "en_attente") [res, rai] = ["rouge", "non_paye"];
      else if (pa.controle_le) { [res, rai] = [p.laisser ? "laisse" : "orange", "deja_entre"]; deja = { le: pa.controle_le, par: pa.controle_par }; }
      else if (!valableAujourdhui(pa.tarif_id)) [res, rai] = ["rouge", "autre_jour"];
      else { res = "vert"; Object.assign(pa, { controle_le: new Date().toISOString(), controle_par: v.prenom }); }
      const x = { id: p.id || hex(32), billetterie_id: v.billetterie_id, participant_id: pa?.id || null, benevole_id: v.id, par: v.prenom, le: new Date().toISOString(),
        resultat: res, raison: rai || null, mode, hors_ligne: false, annule_le: null };
      S.passages.push(x);
      return { ...reponsePassage(x), autre_evenement: autre, deja };
    },
    async entreesAnnuler(jeton, passage) {
      log("entreesAnnuler", passage); reseau();
      const v = benevoleActif(jeton);
      const x = S.passages.find(y => y.id === passage && y.benevole_id === v.id && ["vert", "laisse"].includes(y.resultat) && !y.annule_le);
      if (!x) throw new Error("Cette entrée ne peut pas être annulée.");
      Object.assign(x, { annule_le: new Date().toISOString(), annule_par: v.prenom });
      if (x.resultat === "vert" && !S.passages.some(y => y.participant_id === x.participant_id && y.resultat === "vert" && !y.annule_le))
        Object.assign(S.participants.find(pp => pp.id === x.participant_id), { controle_le: null, controle_par: null });
      return reponsePassage(x);
    },
    async entreesMesEntrees(jeton) {
      log("entreesMesEntrees"); reseau();
      const v = benevoleActif(jeton);
      const miens = S.passages.filter(x => x.benevole_id === v.id).sort((a, b) => t(b.le) - t(a.le)).slice(0, 300);
      return JSON.parse(JSON.stringify({ entrees: miens.filter(x => x.resultat === "vert" && !x.annule_le).length,
        passages: miens.map(x => { const pp = S.participants.find(y => y.id === x.participant_id);
          return { id: x.id, le: x.le, resultat: x.resultat, raison: x.raison, mode: x.mode, annule: !!x.annule_le, participant: x.participant_id, prenom: pp?.prenom || null, nom: pp?.nom || null,
            options: pp ? S.options_choisies.filter(oc => oc.participant_id === pp.id).map(oc => S.options.find(o => o.id === oc.option_id)?.nom) : [] }; }) }));
    },
    async entreesChercher(jeton, texte) {
      log("entreesChercher", texte); reseau();
      const v = benevoleActif(jeton);
      const q = plat(String(texte || "").trim());
      if (q.length < 2) return [];
      return S.participants.filter(p => {
        const c = S.commandes.find(x => x.id === p.commande_id);
        if (!c || c.billetterie_id !== v.billetterie_id || !["valide", "hors_ligne", "annule", "rembourse"].includes(p.etat)) return false;
        return [p.prenom + " " + p.nom, p.nom + " " + p.prenom, c.payeur_prenom + " " + c.payeur_nom, c.payeur_nom + " " + c.payeur_prenom].some(n => plat(n).includes(q))
          || String(c.numero) === q.replace(/\D/g, "") || p.code_court === q.replace(/[^0-9a-z]/g, "").toUpperCase();
      }).sort((a, b) => (a.nom + " " + a.prenom).localeCompare(b.nom + " " + b.prenom)).slice(0, 30).map(p => billetVu(p.id));
    },

    // ——— Organisateur en direct, comme billet/sql/21_billet_entrees_direct.sql ———
    // Comme billet_entrees_direct
    async entreesDirect(billetterie) {
      log("entreesDirect", billetterie); adminEvenement(billetterie);
      const b = S.participants.filter(p => ["valide", "hors_ligne"].includes(p.etat) && S.commandes.find(c => c.id === p.commande_id)?.billetterie_id === billetterie);
      const x = S.passages.filter(y => y.billetterie_id === billetterie), entres = b.filter(p => p.controle_le);
      const grouper = (liste, cle) => { const m = new Map(); for (const e of liste) { const k = cle(e); if (k != null) m.set(k, (m.get(k) || 0) + 1); } return m; };
      const parNom = (cle, ordre) => { const m = new Map(); for (const p of b) for (const [nom, o, ic] of cle(p)) { const e = m.get(nom) || { nom, o, icone: ic, vendus: 0, entres: 0 }; e.vendus++; if (p.controle_le) e.entres++; m.set(nom, e); }
        return [...m.values()].sort((a, d) => (a.o || 0) - (d.o || 0) || a.nom.localeCompare(d.nom)).map(({ o, icone, ...r }) => (ordre ? { ...r, icone: icone || null } : r)); };
      const tarif = p => S.tarifs.find(e => e.id === p.tarif_id);
      const k = S.controles.find(y => y.billetterie_id === billetterie);
      return JSON.parse(JSON.stringify({
        maj: new Date().toISOString(), vendus: b.length, entres: entres.length,
        attendus: b.filter(p => !p.controle_le && valableAujourdhui(p.tarif_id)).length,
        jours: [...grouper(entres, p => jourParis(p.controle_le))].sort().map(([jour, n]) => ({ jour, n })),
        quarts: [...grouper(entres, p => quartParis(p.controle_le))].sort().map(([q, n]) => ({ q, n })),
        formules: parNom(p => { const f = S.formules.find(e => e.id === tarif(p)?.formule_id); return f ? [[f.nom, f.ordre]] : []; }),
        tarifs: parNom(p => [[tarif(p)?.nom, tarif(p)?.ordre]]),
        options: parNom(p => S.options_choisies.filter(oc => oc.participant_id === p.id).map(oc => S.options.find(o => o.id === oc.option_id)).filter(Boolean).map(o => [o.nom, o.ordre, o.icone]), true),
        refus: x.filter(y => y.resultat === "rouge").length, laisses: x.filter(y => y.resultat === "laisse" && !y.annule_le).length, alertes: x.filter(estAlerte).length,
        benevoles: S.benevoles.filter(v => v.billetterie_id === billetterie && !v.retire_le).sort((a, d) => t(d.vu_le) - t(a.vu_le)).map(v => ({ id: v.id, prenom: v.prenom, vu_le: v.vu_le,
          entrees: x.filter(y => y.benevole_id === v.id && y.resultat === "vert" && !y.annule_le).length, refus: x.filter(y => y.benevole_id === v.id && y.resultat === "rouge").length })),
        controle: k ? { ouvert: !k.ferme_le, ferme_le: k.ferme_le || null } : null,
      }));
    },
    // Comme billet_entrees_fil
    async entreesFil(billetterie) {
      log("entreesFil", billetterie); adminEvenement(billetterie);
      const x = S.passages.filter(y => y.billetterie_id === billetterie).sort((a, d) => t(d.le) - t(a.le));
      return { maj: new Date().toISOString(), alertes: x.filter(estAlerte).slice(0, 50).map(passageFil), passages: x.slice(0, 100).map(passageFil) };
    },
    // Comme billet_entrees_orga_chercher
    async entreesOrgaChercher(billetterie, texte) {
      log("entreesOrgaChercher", texte); adminEvenement(billetterie);
      const q = plat(String(texte || "").trim());
      if (q.length < 2) return [];
      return S.participants.filter(p => {
        const c = S.commandes.find(x => x.id === p.commande_id);
        if (!c || c.billetterie_id !== billetterie || !["valide", "hors_ligne", "annule", "rembourse"].includes(p.etat)) return false;
        return [p.prenom + " " + p.nom, p.nom + " " + p.prenom, c.payeur_prenom + " " + c.payeur_nom, c.payeur_nom + " " + c.payeur_prenom].some(n => plat(n).includes(q))
          || String(c.numero) === q.replace(/\D/g, "") || p.code_court === q.replace(/[^0-9a-z]/g, "").toUpperCase();
      }).sort((a, b) => (a.nom + " " + a.prenom).localeCompare(b.nom + " " + b.prenom)).slice(0, 30).map(p => billetVu(p.id));
    },
    // Comme billet_entrees_orga_billet
    async entreesOrgaBillet(billetterie, participant) {
      log("entreesOrgaBillet", participant); adminEvenement(billetterie);
      const p = S.participants.find(x => x.id === participant && S.commandes.find(c => c.id === x.commande_id)?.billetterie_id === billetterie);
      if (!p) throw new Error("Billet introuvable.");
      return { ...billetVu(p.id), passages: S.passages.filter(y => y.participant_id === p.id).sort((a, d) => t(d.le) - t(a.le)).map(passageFil) };
    },
    // Comme billet_entrees_orga_annuler
    async entreesOrgaAnnuler(billetterie, participant) {
      log("entreesOrgaAnnuler", participant); adminEvenement(billetterie);
      const p = S.participants.find(x => x.id === participant && S.commandes.find(c => c.id === x.commande_id)?.billetterie_id === billetterie);
      if (!p) throw new Error("Billet introuvable.");
      for (const y of S.passages) if (y.participant_id === p.id && ["vert", "laisse"].includes(y.resultat) && !y.annule_le) Object.assign(y, { annule_le: new Date().toISOString(), annule_par: moi() });
      Object.assign(p, { controle_le: null, controle_par: null });
      return this.entreesOrgaBillet(billetterie, participant);
    },
    // Comme billet_entrees_orga_scanner : { jeton, benevole, billetterie } ou { erreur }
    async entreesOrgaScanner(billetterie) {
      log("entreesOrgaScanner", billetterie); adminEvenement(billetterie);
      const b = S.billetteries.find(x => x.id === billetterie);
      if (!S.controles.some(k => k.billetterie_id === b.id && !k.ferme_le)) return { erreur: "Ouvrez d'abord le contrôle des entrées." };
      if (!dansLesDates(b)) return { erreur: "On ne peut scanner que de la veille de l'événement au lendemain de sa fin." };
      const l = moi().split("@")[0].split(".")[0], prenom = (l.charAt(0).toUpperCase() + l.slice(1).toLowerCase()).slice(0, 40) || "Organisateur";
      const v = { id: "v" + (S.benevoles.length + 1), billetterie_id: b.id, prenom, jeton: hex(48), rejoint_le: new Date().toISOString(), vu_le: new Date().toISOString(), retire_le: null };
      S.benevoles.push(v);
      return { jeton: v.jeton, benevole: { id: v.id, prenom: v.prenom }, billetterie: evtBenevole(b) };
    },
    // ——— Clôture et bilan, comme billet/sql/22_billet_entrees_cloture.sql ———
    async entreesFermer(billetterie) {
      log("entreesFermer", billetterie); adminEvenement(billetterie);
      const k = S.controles.find(x => x.billetterie_id === billetterie && !x.ferme_le);
      if (!k) throw new Error("Le contrôle des entrées n'est pas ouvert.");
      Object.assign(k, { ferme_le: new Date().toISOString(), ferme_par: moi() });
      return equipe(billetterie);
    },
    async entreesAbsents(billetterie) {
      log("entreesAbsents", billetterie); adminEvenement(billetterie);
      return S.participants.filter(p => ["valide", "hors_ligne"].includes(p.etat) && !p.controle_le && S.commandes.find(c => c.id === p.commande_id)?.billetterie_id === billetterie)
        .sort((a, b) => (a.nom + " " + a.prenom).localeCompare(b.nom + " " + b.prenom)).map(p => billetVu(p.id));
    },
    // Comme billet_admin_participants
    async adminParticipants(billetterie) {
      log("adminParticipants", billetterie);
      if (!billetterie || !peutGerer(billetterie)) refuse();
      const k = S.controles.find(x => x.billetterie_id === billetterie), ferme = !!k?.ferme_le;
      return JSON.parse(JSON.stringify({ controle: k ? { ouvert: !k.ferme_le, ferme_le: k.ferme_le || null } : null,
        participants: S.participants.filter(p => ["valide", "hors_ligne", "annule", "rembourse"].includes(p.etat) && S.commandes.find(c => c.id === p.commande_id)?.billetterie_id === billetterie)
          .sort((a, b) => (a.nom + " " + a.prenom).localeCompare(b.nom + " " + b.prenom)).map(p => {
            const c = S.commandes.find(x => x.id === p.commande_id), tt = S.tarifs.find(x => x.id === p.tarif_id);
            return { id: p.id, prenom: p.prenom, nom: p.nom, tarif: tt?.nom, formule: S.formules.find(f => f.id === tt?.formule_id)?.nom || null, numero: c.numero,
              payeur: c.payeur_prenom + " " + c.payeur_nom, etat: p.etat, entre_le: p.controle_le || null, entre_par: p.controle_par || null,
              absent: ferme && ["valide", "hors_ligne"].includes(p.etat) && !p.controle_le };
          }) }));
    },
    // Comme billet_admin_billet
    async adminBillet(id) {
      log("adminBillet", id);
      const p = S.participants.find(x => x.id === id);
      if (!p) throw new Error("Billet introuvable.");
      const c = S.commandes.find(x => x.id === p.commande_id), b = S.billetteries.find(x => x.id === c.billetterie_id);
      if (!peutGerer(b.id)) refuse();
      if (!["valide", "hors_ligne"].includes(p.etat)) throw new Error("Ce billet n'est pas valable (annulé ou non payé).");
      const tarif = x => S.tarifs.find(t => t.id === x.tarif_id), formule = t => S.formules.find(f => f.id === t?.formule_id);
      const valables = S.participants.filter(x => x.commande_id === c.id && ["valide", "hors_ligne"].includes(x.etat))
        .sort((a, z) => ((formule(tarif(a))?.ordre ?? -1) - (formule(tarif(z))?.ordre ?? -1)) || ((tarif(a)?.ordre || 0) - (tarif(z)?.ordre || 0)) || (a.nom || "").localeCompare(z.nom || "") || (a.prenom || "").localeCompare(z.prenom || ""));
      const t = tarif(p), f = formule(t);
      return JSON.parse(JSON.stringify({
        billetterie: { nom: b.nom, presentation: b.presentation || null, sous_theme: b.sous_theme || null, duree: b.duree || null, debut: b.debut || null, fin: b.fin || null,
          lieu_nom: b.lieu_nom || null, lieu_adresse: b.lieu_adresse || null, lieu_code_postal: b.lieu_code_postal || null, lieu_ville: b.lieu_ville || null,
          contact_email: b.contact_email || null, contact_telephone: b.contact_telephone || null, infos_pratiques: b.infos_pratiques || null },
        participant: { prenom: p.prenom, nom: p.nom, tarif: t?.nom, formule: f?.nom || null, code_qr: p.code_qr, code_court: p.code_court,
          options: S.options_choisies.filter(oc => oc.participant_id === p.id).map(oc => ({ o: S.options.find(o => o.id === oc.option_id), m: oc.montant_centimes }))
            .filter(x => x.o).sort((a, z) => (a.o.ordre || 0) - (z.o.ordre || 0) || a.o.nom.localeCompare(z.o.nom)).map(x => ({ nom: x.o.nom, icone: x.o.icone || null, montant_centimes: x.m })),
          dates: f ? S.dates.filter(dt => (f.date_ids || []).includes(dt.id)).sort((a, z) => String(a.debut).localeCompare(String(z.debut))).map(dt => ({ debut: dt.debut, fin: dt.fin || null })) : [] },
        commande: { numero: c.numero, cree_le: c.cree_le },
        rang: valables.indexOf(p) + 1, total: valables.length,
      }));
    },
  };
  // Comme billet.est_alerte et billet.passage_fil
  function estAlerte(x) { return !x.annule_le && (!!x.doublon || x.resultat === "laisse" || ["autre_jour", "inconnu", "autre_evenement"].includes(x.raison)); }
  function passageFil(x) {
    const p = S.participants.find(y => y.id === x.participant_id);
    return JSON.parse(JSON.stringify({ id: x.id, le: x.le, resultat: x.resultat, raison: x.raison || null, mode: x.mode, hors_ligne: !!x.hors_ligne, doublon: !!x.doublon,
      annule: !!x.annule_le, par: x.par, participant: x.participant_id || null, prenom: p?.prenom || null, nom: p?.nom || null, tarif: p ? S.tarifs.find(e => e.id === p.tarif_id)?.nom : null,
      options: p ? S.options_choisies.filter(oc => oc.participant_id === p.id).map(oc => S.options.find(o => o.id === oc.option_id)?.nom).filter(Boolean) : [] }));
  }
  // Paris quarter hour of a date, as YYYY-MM-DDTHH:MM
  function quartParis(d) {
    const f = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(d)).map(x => [x.type, x.value]));
    return f.year + "-" + f.month + "-" + f.day + "T" + f.hour + ":" + String(Math.floor(f.minute / 15) * 15).padStart(2, "0");
  }
  // Network cut (tests of the offline mode: S.horsReseau = true): like fetch without network
  function reseau() { if (S.horsReseau) throw new TypeError("Failed to fetch"); }
  async function sha256(texte) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)))].map(b => b.toString(16).padStart(2, "0")).join(""); }
  // Comme billet.benevole_actif, billet.valable_aujourdhui, billet.billet_vu, billet.reponse_passage, billet.plat
  function benevoleActif(jeton) {
    const v = jeton && String(jeton).length >= 32 ? S.benevoles.find(x => x.jeton === jeton && !x.retire_le) : null;
    const b = v && S.billetteries.find(x => x.id === v.billetterie_id);
    if (!b || !S.controles.some(k => k.billetterie_id === b.id && !k.ferme_le) || !dansLesDates(b)) throw new Error("Vous ne faites plus partie de l'équipe.");
    return v;
  }
  function datesDuTarif(tarif) { const f = S.tarifs.find(x => x.id === tarif)?.formule_id; return f ? S.dates.filter(d => (S.formules.find(x => x.id === f)?.date_ids || []).includes(d.id)) : []; }
  function valableAujourdhui(tarif) {
    const ds = datesDuTarif(tarif), a = jourParis(now());
    return !ds.length || ds.some(d => a >= jourParis(d.debut) && a <= jourParis(d.fin || d.debut));
  }
  function billetVu(id) {
    const p = S.participants.find(x => x.id === id), c = S.commandes.find(x => x.id === p.commande_id), tt = S.tarifs.find(x => x.id === p.tarif_id);
    return JSON.parse(JSON.stringify({ id: p.id, prenom: p.prenom, nom: p.nom, tarif: tt?.nom, formule: S.formules.find(f => f.id === tt?.formule_id)?.nom || null, etat: p.etat,
      numero: c.numero, payeur: c.payeur_prenom + " " + c.payeur_nom, entre_le: p.controle_le || null, entre_par: p.controle_par || null,
      options: S.options_choisies.filter(oc => oc.participant_id === p.id).map(oc => S.options.find(o => o.id === oc.option_id)).filter(Boolean).map(o => ({ nom: o.nom, icone: o.icone || null })),
      jours: datesDuTarif(p.tarif_id).sort((a, b) => t(a.debut) - t(b.debut)).map(d => d.nom) }));
  }
  function reponsePassage(x) { return { id: x.id, resultat: x.resultat, raison: x.raison, le: x.le, annule: !!x.annule_le, billet: x.participant_id ? billetVu(x.participant_id) : null }; }
  function plat(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "o").replace(/æ/g, "a"); }
  // Helpers of the check-in functions (declared after the object: only called later)
  function estAdminEvenement(b) { return peutGerer(b) || (!!moi() && S.administrateurs.some(a => a.billetterie_id === b && a.email === moi())); }
  function adminEvenement(b) { if (!estAdminEvenement(b)) throw new Error("Accès réservé aux administrateurs de l'événement."); }
  function hex(n) { return Array.from({ length: n }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join(""); }
  function codeEquipe() { let c; do c = String(Math.floor(Math.random() * 1e6)).padStart(6, "0"); while (S.controles.some(k => k.code === c)); return c; }
  // Paris calendar day of a date, as YYYY-MM-DD
  function jourParis(d) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(d)); }
  function decaler(j, n) { const d = new Date(j + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dansLesDates(b) { if (!b.debut) return true; const a = jourParis(now()); return a >= decaler(jourParis(b.debut), -1) && a <= decaler(jourParis(b.fin || b.debut), 1); }
  function evtBenevole(b) { return { id: b.id, nom: b.nom, debut: b.debut || null, fin: b.fin || null, duree: b.duree || "journee", couleur: b.couleur || null }; }
  function equipe(b) {
    const k = S.controles.find(x => x.billetterie_id === b);
    return JSON.parse(JSON.stringify({ controle: k ? { code: k.code, ouvert_le: k.ouvert_le, ferme_le: k.ferme_le || null, ouvert: !k.ferme_le } : null,
      benevoles: S.benevoles.filter(v => v.billetterie_id === b).sort((x, y) => (!!x.retire_le - !!y.retire_le) || t(y.vu_le) - t(x.vu_le))
        .map(v => ({ id: v.id, prenom: v.prenom, rejoint_le: v.rejoint_le, vu_le: v.vu_le, retire_le: v.retire_le || null })) }));
  }
};
