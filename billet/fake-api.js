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
