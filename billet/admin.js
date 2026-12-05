// [module billet] Back-office, étape 1 : liste des billetteries et fiche d'une billetterie (informations, dates, lieu,
// présentation, personnalisation, paramètres de vente, diffusion). Tarifs, options, questions et codes promo : étape 2.
// Adresses : admin.html (liste), #nouvelle, #b/<id>.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bapi = window.__billetApi || window.makeBilletApi();
  const TZ = "Europe/Paris";
  const dateFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const ETATS = { brouillon: "Brouillon", public: "Publique", prive: "Privée", archive: "Archivée" };
  const TYPES = ["Concert", "Conférence", "Culte, messe", "Formation", "Pèlerinage", "Repas", "Retraite", "Sortie", "Spectacle", "Soirée", "Autre"];
  let droit = null, liste = [];

  function toast(msg) {
    const t = $("ba-toast");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2600);
  }
  // Messages de la base rendus lisibles
  function erreur(e) {
    const m = String(e?.message || e || "");
    const CONTRAINTES = { billetteries_slug_check: "L'adresse web ne doit contenir que des minuscules, des chiffres et des tirets (3 caractères au moins).",
      billetteries_nom_check: "Le nom est obligatoire (80 caractères au plus).", billetteries_presentation_check: "La présentation courte fait 500 caractères au plus.",
      billetteries_jauge_check: "La jauge doit être un nombre positif.", billetteries_couleur_check: "La couleur n'est pas valide.",
      billetteries_don_suggere_centimes_check: "Le don suggéré doit être positif.", '"billetteries_check"': "La fin doit être après le début." };
    for (const [k, v] of Object.entries(CONTRAINTES)) if (m.includes(k)) return v;
    return m || "L'enregistrement a échoué.";
  }
  const slugifier = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
  // datetime-local (heure de l'ordinateur) <-> ISO
  const versLocal = iso => { if (!iso) return ""; const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
  const versIso = v => (v ? new Date(v).toISOString() : null);
  const lienPublic = b => new URL("./?e=" + encodeURIComponent(b.slug) + (b.etat === "prive" ? "&k=" + encodeURIComponent(b.jeton_prive) : ""), location.href).href;

  function message(html) { $("ba-main").innerHTML = '<section class="bt-introuvable">' + html + "</section>"; }

  // Liste
  async function afficherListe() {
    $("ba-sous-titre").textContent = "Événements de la paroisse";
    document.title = "Gérer la billetterie – Église Lyon Centre";
    liste = await bapi.adminListe();
    $("ba-main").innerHTML = '<div class="ba-barre"><h2>Billetteries (' + liste.length + ")</h2>" +
      (droit === "admin" || liste.peutCreer !== false ? '<a class="btn btn-primary" href="#nouvelle" id="ba-nouvelle">Nouvelle billetterie</a>' : "") + "</div>" +
      (liste.length ? '<ul class="ba-liste" id="ba-liste">' + liste.map(b =>
        '<li><span class="ba-titre"><a class="ba-lien" href="#b/' + esc(b.id) + '">' + esc(b.nom) + "</a>" +
        '<span class="ba-meta">' + esc(b.debut ? dateFmt.format(new Date(b.debut)) : "Sans date") + " · " + (b.billets > 1 ? b.billets + " billets" : b.billets + " billet") + "</span></span>" +
        '<span class="ba-etat ' + esc(b.etat) + '">' + esc(ETATS[b.etat] || b.etat) + "</span></li>").join("") + "</ul>"
        : '<p class="bt-etat">Aucune billetterie pour le moment.</p>');
  }

  // Fiche
  const champ = (id, label, val, extra = "", aide = "") => '<div class="field"><label for="f-' + id + '">' + label + "</label>" +
    '<input id="f-' + id + '" name="' + id + '" value="' + esc(val ?? "") + '" ' + extra + ">" + (aide ? '<span class="aide" id="f-' + id + '-aide">' + aide + "</span>" : "") + "</div>";
  const zone = (id, label, val, extra = "") => '<div class="field"><label for="f-' + id + '">' + label + '</label><textarea id="f-' + id + '" name="' + id + '" ' + extra + ">" + esc(val ?? "") + "</textarea></div>";
  const case_ = (id, label, val) => '<div class="field"><label class="check"><input type="checkbox" id="f-' + id + '" name="' + id + '"' + (val ? " checked" : "") + "> " + label + "</label></div>";

  async function afficherFiche(id) {
    const b = id ? await bapi.adminLire(id) : { nom: "", slug: "", etat: "brouillon", duree: "journee", lieu_pays: "France", places_restantes_affichees: false, don_propose: false, commandes: 0 };
    const nouvelle = !id;
    $("ba-sous-titre").textContent = nouvelle ? "Nouvelle billetterie" : b.nom;
    document.title = (nouvelle ? "Nouvelle billetterie" : b.nom) + " – Billetterie";
    $("ba-main").innerHTML =
      '<div class="ba-barre"><a class="btn btn-ghost" href="#">← Toutes les billetteries</a>' + (!nouvelle && b.etat !== "brouillon" ? '<a class="btn btn-ghost" id="ba-voir" target="_blank" rel="noopener" href="' + esc(lienPublic(b)) + '">Voir la page</a>' : "") + "</div>" +
      '<form class="ba-form" id="ba-form" novalidate>' +
      '<fieldset><legend>Informations</legend>' +
        champ("nom", "Nom de l'événement", b.nom, 'required maxlength="80" autocomplete="off"') +
        champ("slug", "Adresse web", b.slug, 'required maxlength="80" pattern="[a-z0-9]+(-[a-z0-9]+)*" autocomplete="off" aria-describedby="f-slug-aide"', "Minuscules, chiffres et tirets : …/billet/?e=<em>adresse</em>") +
        '<div class="field"><label for="f-type_campagne">Type <span class="opt">(facultatif)</span></label><input id="f-type_campagne" name="type_campagne" list="ba-types" value="' + esc(b.type_campagne || "") + '"><datalist id="ba-types">' + TYPES.map(t => '<option value="' + esc(t) + '">').join("") + "</datalist></div>" +
      "</fieldset>" +
      '<fieldset><legend>Dates</legend>' +
        '<fieldset class="ba-choix"><legend class="sr">Durée</legend>' +
        [["sans", "Sans date"], ["journee", "Sur une journée"], ["plusieurs", "Sur plusieurs jours"]].map(([v, l]) => '<label class="check"><input type="radio" name="duree" value="' + v + '"' + (b.duree === v ? " checked" : "") + "> " + l + "</label>").join("") + "</fieldset>" +
        '<div class="ba-duo" id="ba-dates">' + champ("debut", "Début", versLocal(b.debut), 'type="datetime-local"') + champ("fin", "Fin", versLocal(b.fin), 'type="datetime-local"') + "</div>" +
      "</fieldset>" +
      '<fieldset><legend>Lieu</legend>' +
        champ("lieu_nom", 'Nom du lieu <span class="opt">(facultatif)</span>', b.lieu_nom, 'maxlength="80"') +
        champ("lieu_adresse", 'Adresse <span class="opt">(facultatif)</span>', b.lieu_adresse, 'autocomplete="off"') +
        '<div class="ba-duo">' + champ("lieu_code_postal", "Code postal", b.lieu_code_postal, 'inputmode="numeric" autocomplete="off"') + champ("lieu_ville", "Ville", b.lieu_ville, 'autocomplete="off"') + "</div>" +
      "</fieldset>" +
      '<fieldset><legend>Présentation</legend>' +
        zone("presentation", 'Présentation courte <span class="opt">(500 caractères)</span>', b.presentation, 'maxlength="500" rows="3"') +
        zone("description", 'Description détaillée <span class="opt">(facultatif)</span>', b.description, 'rows="6"') +
        zone("message_remerciement", 'Message de remerciement <span class="opt">(après l\'achat)</span>', b.message_remerciement, 'rows="3"') +
      "</fieldset>" +
      '<fieldset><legend>Personnalisation</legend>' +
        '<div class="field"><label for="f-couleur">Couleur principale</label><input type="color" class="ba-couleur" id="f-couleur" name="couleur" value="' + esc(b.couleur || "#0060aa") + '"></div>' +
        champ("banniere_url", 'Bannière <span class="opt">(adresse d\'une image, https)</span>', b.banniere_url, 'type="url" placeholder="https://…"') +
        champ("vignette_url", 'Vignette <span class="opt">(adresse d\'une image, https)</span>', b.vignette_url, 'type="url" placeholder="https://…"') +
      "</fieldset>" +
      '<fieldset><legend>Vente</legend>' +
        '<div class="ba-duo">' + champ("jauge", 'Jauge <span class="opt">(places au total, vide : sans limite)</span>', b.jauge, 'type="number" min="1" step="1" inputmode="numeric"') +
        '<div class="field"><span class="lbl">&nbsp;</span>' + case_("places_restantes_affichees", "Afficher les places restantes", b.places_restantes_affichees).replace('<div class="field">', "").replace(/<\/div>$/, "") + "</div></div>" +
        '<div class="ba-duo">' + champ("vente_debut", 'Ouverture de la vente <span class="opt">(vide : dès la publication)</span>', versLocal(b.vente_debut), 'type="datetime-local"') +
        champ("vente_fin", 'Fermeture de la vente <span class="opt">(vide : à la fin de l\'événement)</span>', versLocal(b.vente_fin), 'type="datetime-local"') + "</div>" +
        case_("don_propose", "Proposer un don en plus à la paroisse", b.don_propose) +
        champ("don_suggere", 'Don suggéré <span class="opt">(€)</span>', b.don_suggere_centimes ? b.don_suggere_centimes / 100 : "", 'type="number" min="1" step="1" inputmode="numeric"') +
      "</fieldset>" +
      '<fieldset><legend>Contact de l\'organisateur</legend>' +
        '<div class="ba-duo">' + champ("contact_email", 'E-mail <span class="opt">(affiché sur la page)</span>', b.contact_email, 'type="email" autocomplete="off"') +
        champ("contact_telephone", 'Téléphone <span class="opt">(affiché sur la page)</span>', b.contact_telephone, 'type="tel" autocomplete="off"') + "</div>" +
      "</fieldset>" +
      '<fieldset><legend>Diffusion</legend>' +
        '<div class="field"><label for="f-etat">État</label><select id="f-etat" name="etat">' + Object.entries(ETATS).map(([v, l]) => '<option value="' + v + '"' + (b.etat === v ? " selected" : "") + ">" + l + (v === "prive" ? " (accessible par le lien seulement)" : v === "brouillon" ? " (invisible)" : "") + "</option>").join("") + "</select></div>" +
        (!nouvelle && b.etat !== "brouillon" && b.etat !== "archive" ? '<div class="field"><label for="ba-lien">Lien ' + (b.etat === "prive" ? "privé" : "public") + '</label><div class="ba-diffusion"><input id="ba-lien" readonly value="' + esc(lienPublic(b)) + '"><button type="button" class="btn btn-ghost" id="ba-copier">Copier</button></div></div>' : "") +
      "</fieldset>" +
      '<p class="ba-erreur" id="ba-erreur" role="alert" hidden></p>' +
      '<div class="ba-actions"><button type="submit" class="btn btn-primary" id="ba-enregistrer">' + (nouvelle ? "Créer la billetterie" : "Enregistrer") + '</button><span class="esp"></span>' +
        (!nouvelle ? '<button type="button" class="btn btn-danger" id="ba-supprimer"' + (b.commandes ? ' disabled title="Cette billetterie a des commandes : archivez-la plutôt."' : "") + ">Supprimer</button>" : "") + "</div>" +
      "</form>";

    const f = $("ba-form");
    // Adresse web proposée d'après le nom, tant qu'on ne l'a pas modifiée à la main
    let slugMain = !nouvelle;
    f.slug.addEventListener("input", () => { slugMain = true; });
    f.nom.addEventListener("input", () => { if (!slugMain) f.slug.value = slugifier(f.nom.value); });
    const dates = () => { const sans = f.querySelector("input[name=duree]:checked")?.value === "sans"; $("ba-dates").hidden = sans; };
    f.querySelectorAll("input[name=duree]").forEach(r => r.addEventListener("change", dates)); dates();
    const don = () => { f.don_suggere.closest(".field").hidden = !f.don_propose.checked; };
    f.don_propose.addEventListener("change", don); don();
    $("ba-copier")?.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText($("ba-lien").value); toast("Lien copié"); } catch { $("ba-lien").select(); }
    });
    $("ba-supprimer")?.addEventListener("click", async () => {
      if (!window.confirm("Supprimer définitivement « " + b.nom + " » ?")) return;
      try { await bapi.adminSupprimer(b.id); toast("Billetterie supprimée"); location.hash = ""; } catch (e) { montrerErreur(erreur(e)); }
    });
    f.addEventListener("submit", async ev => {
      ev.preventDefault();
      $("ba-erreur").hidden = true;
      const duree = f.querySelector("input[name=duree]:checked")?.value || "journee";
      const nombre = v => (String(v).trim() === "" ? null : Number(v));
      if (!f.nom.value.trim()) return montrerErreur("Le nom est obligatoire.", f.nom);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug.value.trim()) || f.slug.value.trim().length < 3) return montrerErreur("L'adresse web ne doit contenir que des minuscules, des chiffres et des tirets (3 caractères au moins).", f.slug);
      if (duree !== "sans" && !f.debut.value) return montrerErreur("Indiquez la date et l'heure de début.", f.debut);
      const champs = {
        nom: f.nom.value, slug: f.slug.value.trim(), type_campagne: f.type_campagne.value, duree,
        debut: duree === "sans" ? null : versIso(f.debut.value), fin: duree === "sans" ? null : versIso(f.fin.value),
        lieu_nom: f.lieu_nom.value, lieu_adresse: f.lieu_adresse.value, lieu_code_postal: f.lieu_code_postal.value, lieu_ville: f.lieu_ville.value,
        presentation: f.presentation.value, description: f.description.value, message_remerciement: f.message_remerciement.value,
        couleur: f.couleur.value, banniere_url: f.banniere_url.value, vignette_url: f.vignette_url.value,
        jauge: nombre(f.jauge.value), places_restantes_affichees: f.places_restantes_affichees.checked,
        vente_debut: versIso(f.vente_debut.value), vente_fin: versIso(f.vente_fin.value),
        don_propose: f.don_propose.checked, don_suggere_centimes: f.don_propose.checked && nombre(f.don_suggere.value) ? Math.round(nombre(f.don_suggere.value) * 100) : null,
        contact_email: f.contact_email.value, contact_telephone: f.contact_telephone.value, etat: f.etat.value,
      };
      for (const k of ["banniere_url", "vignette_url"]) if (champs[k] && !/^https:\/\//.test(champs[k].trim())) return montrerErreur("L'adresse d'une image doit commencer par https://", f[k]);
      $("ba-enregistrer").disabled = true;
      try {
        const r = await bapi.adminEnregistrer(b.id, champs);
        toast(nouvelle ? "Billetterie créée" : "Modifications enregistrées");
        if (nouvelle) location.hash = "b/" + r.id; else afficherFiche(r.id);
      } catch (e) { montrerErreur(erreur(e)); }
      finally { if ($("ba-enregistrer")) $("ba-enregistrer").disabled = false; }
    });
  }
  function montrerErreur(msg, champ) {
    const p = $("ba-erreur"); p.textContent = msg; p.hidden = false;
    if (champ) champ.focus(); else p.scrollIntoView({ block: "center" });
  }

  async function route() {
    const h = location.hash;
    try {
      if (h === "#nouvelle") await afficherFiche(null);
      else if (h.startsWith("#b/")) await afficherFiche(decodeURIComponent(h.slice(3)));
      else await afficherListe();
      window.scrollTo(0, 0);
    } catch (e) {
      message("<h2>Impossible d'ouvrir cette page</h2><p>" + esc(erreur(e)) + '</p><p><a href="#">Revenir à la liste</a></p>');
    }
  }

  async function demarrer() {
    let moi = null;
    try { moi = await bapi.moi(); } catch { /* pas de session */ }
    if (!moi) return message('<h2>Connexion nécessaire</h2><p>Connectez-vous à l\'annuaire, puis revenez sur cette page.</p><p><a class="btn btn-primary" href="../#admin">Se connecter</a></p>');
    try { droit = await bapi.monDroit(); } catch { droit = null; }
    if (!droit) return message("<h2>Accès réservé</h2><p>Le compte " + esc(moi) + " ne gère pas la billetterie. Demandez l'accès à un administrateur de l'annuaire.</p>");
    window.addEventListener("hashchange", route);
    route();
  }
  demarrer();
})();
