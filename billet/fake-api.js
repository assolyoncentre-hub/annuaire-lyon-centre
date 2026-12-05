// [module billet] Faux serveur de la billetterie, injecté avant les scripts de la page (window.__billetApi).
// Mêmes règles que les fonctions de base billet_* (billet/sql) : à faire évoluer avec elles.
// window.__billetS contient les données (modifiables par les tests), window.__billetCalls la liste des appels.
module.exports = function installBilletFakeApi({ data }) {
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
  window.__billetApi = {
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
