// [module billet] Accès aux données de la billetterie : seul point de contact avec Supabase pour ce module.
// Réutilise les clés publiques de l'annuaire (../config.js) et sa session (même site, même stockage : une personne
// connectée à l'annuaire l'est aussi ici). Les tests et la version de test remplacent cet objet par un faux
// (window.__billetApi, billet/fake-api.js).
window.makeBilletApi = function () {
  const { supabaseUrl, supabaseKey } = window.ANNUAIRE_CONFIG;
  const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";
  const headers = { apikey: supabaseKey, "Content-Type": "application/json" };
  async function rpc(name, args = {}) {
    const r = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, { method: "POST", headers, body: JSON.stringify(args) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(data?.message || "HTTP " + r.status), { status: r.status, body: data });
    return data;
  }
  async function edge(name, body) {
    const r = await fetch(supabaseUrl + "/functions/v1/" + name, { method: "POST", headers: { ...headers, Authorization: "Bearer " + supabaseKey }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(data?.error || "HTTP " + r.status), { status: r.status, body: data });
    return data;
  }
  // Bibliothèque Supabase (session), chargée seulement pour le back-office, avec les mêmes réglages que l'annuaire
  let sbPromise = null;
  const getSb = () => sbPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SUPABASE_JS;
    s.onload = () => resolve(window.supabase.createClient(supabaseUrl, supabaseKey, { auth: { flowType: "pkce" } }));
    s.onerror = () => reject(new Error("Chargement de Supabase impossible."));
    document.head.append(s);
  });
  const charger = src => new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.async = true; s.onload = resolve; s.onerror = () => reject(new Error("Chargement de " + src + " impossible."));
    document.head.append(s);
  });
  const sha256 = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
  const sbRpc = async (name, args) => { const { data, error } = await (await getSb()).rpc(name, args); if (error) throw error; return data; };
  return {
    // Page publique d'un événement (billetterie publique, ou privée avec son jeton) ; null si introuvable
    evenement: (slug, jeton) => rpc("billet_evenement", { p_slug: slug, p_jeton: jeton || null }),
    // Achat (sans connexion) : le prix est recalculé par la base
    codeVerifier: (slug, jeton, code) => rpc("billet_code_verifier", { p_slug: slug, p_jeton: jeton || null, p_code: code }),
    commander: (slug, jeton, commande) => rpc("billet_commander", { p_slug: slug, p_jeton: jeton || null, p: commande }),
    commande: jeton => rpc("billet_commande", { p_jeton: jeton }),
    // Paiement par carte (fonction Edge billet-paiement, Stripe Checkout) : { url } de la page de paiement Stripe
    payer: jeton => edge("billet-paiement", { action: "ouvrir", jeton, retour: location.href }),
    // Au retour de la page Stripe : confirme la commande si Stripe dit qu'elle est payée
    verifierPaiement: jeton => edge("billet-paiement", { action: "verifier", jeton }),
    // « Vider la commande » (non payée) : pages Stripe ouvertes fermées, puis commande annulée ; { resultat: { etat } }
    viderCommande: jeton => edge("billet-paiement", { action: "annuler", jeton }),
    // Commande gratuite confirmée : e-mail avec les billets (fonction Edge billet-email ; une seule fois par commande,
    // à l'adresse de test hors production) ; une commande payée l'envoie d'elle-même à la confirmation du paiement
    envoyerBillets: jeton => edge("billet-email", { jeton, page: location.href }),
    // Back-office
    async moi() { const s = (await (await getSb()).auth.getSession()).data.session; return s ? s.user.email : null; },
    monDroit: () => sbRpc("billet_mon_droit"),
    adminListe: () => sbRpc("billet_admin_liste"),
    adminLire: id => sbRpc("billet_admin_lire", { p_id: id }),
    // champs : colonnes de la billetterie à enregistrer (absente = inchangée) ; id vide : création
    adminEnregistrer: (id, champs) => sbRpc("billet_admin_enregistrer", { p_id: id || null, p: champs }),
    adminSupprimer: id => sbRpc("billet_admin_supprimer", { p_id: id }),
    // Photo (bannière ou vignette) déposée dans l'espace « billet-images », dossier de la billetterie : renvoie son adresse publique
    async adminImage(billetterie, nom, blob) {
      const sb = await getSb(), chemin = billetterie + "/" + nom + "-" + Date.now() + ".jpg";
      const { error } = await sb.storage.from("billet-images").upload(chemin, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
      if (error) throw error;
      return sb.storage.from("billet-images").getPublicUrl(chemin).data.publicUrl;
    },
    // Vidéo de bannière (MP4 ou WebM, 50 Mo au plus) déposée dans l'espace « billet-videos », dossier de la billetterie :
    // renvoie son adresse publique
    async adminVideo(billetterie, fichier) {
      const sb = await getSb(), chemin = billetterie + "/banniere-" + Date.now() + (fichier.type === "video/webm" ? ".webm" : ".mp4");
      const { error } = await sb.storage.from("billet-videos").upload(chemin, fichier, { contentType: fichier.type, cacheControl: "31536000" });
      if (error) throw error;
      return sb.storage.from("billet-videos").getPublicUrl(chemin).data.publicUrl;
    },
    // Fichier d'une photo ou d'une vidéo retirée ou remplacée : effacé de son espace (« billet-images » ou
    // « billet-videos »), seulement dans le dossier de la billetterie ; une adresse d'ailleurs est ignorée
    async adminFichierSupprimer(billetterie, adresse) {
      const m = String(adresse || "").match(/\/object\/public\/(billet-images|billet-videos)\/(.+)$/);
      const chemin = m ? decodeURIComponent(m[2]) : "";
      if (!chemin.startsWith(billetterie + "/")) return;
      const { error } = await (await getSb()).storage.from(m[1]).remove([chemin]);
      if (error) throw error;
    },
    // Étape 2 : tarifs, options, questions et codes promo d'une billetterie. Chaque écriture renvoie le catalogue.
    // type : "date" | "formule" | "tarif" | "option" | "question" | "code" ; id vide : création ; champs absents : inchangés
    adminCatalogue: billetterie => sbRpc("billet_admin_catalogue", { p_billetterie: billetterie }),
    adminElementEnregistrer: (type, billetterie, id, champs) => sbRpc("billet_admin_" + type + "_enregistrer", { p_billetterie: billetterie, p_id: id || null, p: champs }),
    adminElementSupprimer: (type, billetterie, id) => sbRpc("billet_admin_element_supprimer", { p_billetterie: billetterie, p_type: type, p_id: id }),
    adminOrdonner: (type, billetterie, ids) => sbRpc("billet_admin_ordonner", { p_billetterie: billetterie, p_type: type, p_ids: ids }),
    // Administrateurs de l'événement (application Entrées) : lecture (emails vide) ou remplacement de la liste
    adminAdministrateurs: (billetterie, emails = null) => sbRpc("billet_admin_administrateurs", { p_billetterie: billetterie, p_emails: emails }),
    adminParticipants: billetterie => sbRpc("billet_admin_participants", { p_billetterie: billetterie }),
    // Billet PDF d'un participant : données pour le dessiner (billet payé ou ajouté à la main)
    adminBillet: participant => sbRpc("billet_admin_billet", { p_participant: participant }),

    // ——— Application Entrées (contrôle des entrées, …/entrees/) ———
    // Organisateur : connexion Google (même session que l'annuaire, même site)
    async entreesSession() { return (await (await getSb()).auth.getSession()).data.session?.user?.email || null; },
    async googleButton(el, onError) {
      const { googleClientId } = window.ANNUAIRE_CONFIG;
      if (!googleClientId) throw new Error("Identifiant Google absent.");
      const [sb] = await Promise.all([getSb(), window.google?.accounts?.id || charger("https://accounts.google.com/gsi/client")]);
      const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
      window.google.accounts.id.initialize({
        client_id: googleClientId, nonce: await sha256(nonce), auto_select: false, cancel_on_tap_outside: true,
        callback: async ({ credential }) => {
          const { error } = await sb.auth.signInWithIdToken({ provider: "google", token: credential, nonce });
          if (error) onError(error.message);
        },
      });
      window.google.accounts.id.renderButton(el, { theme: "outline", size: "large", shape: "rectangular", text: "continue_with", logo_alignment: "left", locale: "fr", width: 280 });
    },
    async onAuth(cb) { (await getSb()).auth.onAuthStateChange((_e, s) => cb(s?.user?.email || null)); },
    async deconnecter() { await (await getSb()).auth.signOut(); },
    entreesMoi: () => sbRpc("billet_entrees_moi"),
    entreesEquipe: billetterie => sbRpc("billet_entrees_equipe", { p_billetterie: billetterie }),
    entreesOuvrir: billetterie => sbRpc("billet_entrees_ouvrir", { p_billetterie: billetterie }),
    entreesNouveauCode: billetterie => sbRpc("billet_entrees_nouveau_code", { p_billetterie: billetterie }),
    entreesRetirer: (billetterie, benevole) => sbRpc("billet_entrees_retirer", { p_billetterie: billetterie, p_benevole: benevole }),
    // Bénévole (sans compte, sans la bibliothèque Supabase) : rejoindre avec le code d'équipe, puis son jeton
    entreesRejoindre: (code, prenom) => rpc("billet_entrees_rejoindre", { p_code: code, p_prenom: prenom }),
    entreesBenevole: jeton => rpc("billet_entrees_benevole", { p_jeton: jeton }),
    // Scan : p = { id (uuid du téléphone), qr | code | participant, laisser } ; la base décide (vert, orange, rouge)
    entreesPasser: (jeton, p) => rpc("billet_entrees_passer", { p_jeton: jeton, p }),
    entreesAnnuler: (jeton, passage) => rpc("billet_entrees_annuler", { p_jeton: jeton, p_passage: passage }),
    entreesMesEntrees: jeton => rpc("billet_entrees_mes_entrees", { p_jeton: jeton }),
    entreesChercher: (jeton, texte) => rpc("billet_entrees_chercher", { p_jeton: jeton, p_texte: texte }),
    // Mode déconnecté : liste des billets (empreintes des QR et des codes), puis envoi des passages décidés sans réseau
    entreesListe: jeton => rpc("billet_entrees_liste", { p_jeton: jeton }),
    entreesEnvoyer: (jeton, p) => rpc("billet_entrees_envoyer", { p_jeton: jeton, p }),
    // Organiser live view (lot 5)
    entreesDirect: billetterie => sbRpc("billet_entrees_direct", { p_billetterie: billetterie }),
    entreesFil: billetterie => sbRpc("billet_entrees_fil", { p_billetterie: billetterie }),
    entreesOrgaChercher: (billetterie, texte) => sbRpc("billet_entrees_orga_chercher", { p_billetterie: billetterie, p_texte: texte }),
    entreesOrgaBillet: (billetterie, participant) => sbRpc("billet_entrees_orga_billet", { p_billetterie: billetterie, p_participant: participant }),
    entreesOrgaAnnuler: (billetterie, participant) => sbRpc("billet_entrees_orga_annuler", { p_billetterie: billetterie, p_participant: participant }),
    entreesOrgaScanner: billetterie => sbRpc("billet_entrees_orga_scanner", { p_billetterie: billetterie }),
    // Closing and report (lot 6)
    entreesFermer: billetterie => sbRpc("billet_entrees_fermer", { p_billetterie: billetterie }),
    entreesAbsents: billetterie => sbRpc("billet_entrees_absents", { p_billetterie: billetterie }),
  };
};
