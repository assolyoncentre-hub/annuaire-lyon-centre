// [module billet] Accès aux données de la billetterie : seul point de contact avec Supabase pour ce module.
// Réutilise les clés publiques de l'annuaire (../config.js). Les tests et la version de test remplacent cet objet
// par un faux (window.__billetApi, billet/fake-api.js).
window.makeBilletApi = function () {
  const { supabaseUrl, supabaseKey } = window.ANNUAIRE_CONFIG;
  const headers = { apikey: supabaseKey, "Content-Type": "application/json" };
  async function rpc(name, args = {}) {
    const r = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, { method: "POST", headers, body: JSON.stringify(args) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(data?.message || "HTTP " + r.status), { status: r.status, body: data });
    return data;
  }
  return {
    // Page publique d'un événement (billetterie publique, ou privée avec son jeton) ; null si introuvable
    evenement: (slug, jeton) => rpc("billet_evenement", { p_slug: slug, p_jeton: jeton || null }),
  };
};
