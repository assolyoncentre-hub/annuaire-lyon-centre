// [module billet] Back-office : liste des billetteries, fiche d'une billetterie (étape 1 : informations, dates, lieu,
// présentation, personnalisation, paramètres de vente), son catalogue (étape 2 : tarifs, options,
// questions, codes promo, et dates et formules pour un parcours d'achat en étapes) et ses limites (étape 3 : jauge, places
// des dates, quotas), ses participants et sa diffusion (lien, QR code). Adresses : admin.html (liste), #nouvelle, #b/<id>,
// #b/<id>/catalogue, #b/<id>/limites, #b/<id>/participants, #b/<id>/diffuser.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bapi = window.__billetApi || window.makeBilletApi();
  const TZ = "Europe/Paris";
  const dateFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const ETATS = { brouillon: "Brouillon", public: "Publique", prive: "Privée", archive: "Archivée" };
  let droit = null, liste = [];
  // Barre du haut d'une billetterie : un seul « Enregistrer » (et « Annuler ») pour l'onglet affiché. sauver : ce que fait
  // Enregistrer dans cet onglet ; modifie : des changements attendent (boutons actifs, avertissement si on quitte l'onglet).
  // zoneSuivie : ce que l'onglet permet de modifier (formulaire, grille des prix, tableau des limites) ; initial : son état
  // d'origine. Modifié = différent de l'origine : revenir à la main aux valeurs d'origine redésactive les boutons.
  let sauver = null, modifie = false, hashCourant = location.hash, zoneSuivie = null, initial = "";
  // Leaving the event form without saving (Cancel, another tab): deletes the videos sent but never saved
  let abandonner = null;
  const etatDe = el => JSON.stringify([...el.querySelectorAll("input, select, textarea")].filter(x => x.type !== "file")
    .map(x => (x.type === "checkbox" || x.type === "radio" ? x.checked : x.value)));
  function suivre(el) { zoneSuivie = el; initial = el ? etatDe(el) : ""; marquer(false); }
  function marquer(oui = zoneSuivie ? etatDe(zoneSuivie) !== initial : false) {
    modifie = oui;
    const e = $("ba-enregistrer"), a = $("ba-annuler");
    if (e && !e.dataset.toujours) e.disabled = !oui;
    if (a && !a.dataset.toujours) a.disabled = !oui;
  }
  const QUITTER = "Des modifications ne sont pas enregistrées. Les abandonner ?";
  window.addEventListener("beforeunload", ev => { if (modifie) { ev.preventDefault(); ev.returnValue = ""; } });

  function toast(msg) {
    const t = $("ba-toast");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 2600);
  }
  // Messages de la base rendus lisibles
  function erreur(e) {
    const m = String(e?.message || e || "");
    const CONTRAINTES = { billetteries_slug_check: "L'adresse web ne doit contenir que des minuscules, des chiffres et des tirets (3 caractères au moins).",
      billetteries_nom_check: "Le nom est obligatoire (80 caractères au plus).", billetteries_presentation_check: "Le thème fait 500 caractères au plus.", billetteries_sous_theme_check: "Le sous-thème fait 200 caractères au plus.", billetteries_infos_pratiques_check: "Les informations pratiques font 2 000 caractères au plus.",
      billetteries_jauge_check: "La jauge doit être un nombre positif.", billetteries_jauge_dates: "Avec des dates, la jauge totale n'est plus utilisée : ce sont les places des dates qui limitent.", billetteries_couleur_check: "La couleur n'est pas valide.",
      billetteries_don_suggere_centimes_check: "Le don populaire doit être positif.", '"billetteries_check"': "La fin doit être après le début.",
      tarifs_nom_check: "Le nom est obligatoire (80 caractères au plus).", options_nom_check: "Le nom est obligatoire (80 caractères au plus).",
      tarifs_description_check: "La description fait 250 caractères au plus.", tarifs_sans_nom_texte_check: "Le texte à la place des noms fait 300 caractères au plus.", options_description_check: "La description fait 250 caractères au plus.",
      options_icone_check: "Cette icône n'est pas reconnue.",
      questions_intitule_check: "La question est obligatoire (250 caractères au plus).", _quantite_max_check: "La quantité doit être un nombre positif.",
      tarifs_max_par_commande_check: "Le maximum par commande doit être un nombre positif.", _centimes_check: "Le montant ne peut pas être négatif.",
      codes_promo_code_check: "Le code : de 1 à 10 lettres ou chiffres, sans espace ni accent.", '"codes_promo_check"': "La réduction doit être positive (100 % au plus).",
      codes_promo_utilisations_max_check: "Le nombre d'utilisations doit être positif.",
      formules_nom_check: "Le nom est obligatoire (80 caractères au plus).", formules_description_check: "Le texte explicatif fait 1 000 caractères au plus.",
      dates_nom_check: "Le nom est obligatoire (80 caractères au plus).", dates_places_check: "Le quota doit être un nombre positif.",
      dates_fin_check: "La fin doit être après le début." };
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
    // Tableau de bord des Conférences Lyon Centre (page de l'annuaire) : seulement pour le droit « billetteries » de l'annuaire
    let tdb = false; try { tdb = !!window.parent.tableauDeBordBillet?.(); } catch { /* cadre d'un autre site */ }
    $("ba-main").innerHTML = '<div class="ba-barre"><h2>Billetteries (' + liste.length + ")</h2><div class=\"ba-actions\">" +
      (tdb ? '<a class="btn btn-ghost" href="../#billetteries" target="_top" id="ba-tdb">Tableau de bord</a>' : "") +
      (droit === "toutes" || liste.peutCreer !== false ? '<a class="btn btn-primary" href="#nouvelle" id="ba-nouvelle">Nouvelle billetterie</a>' : "") + "</div></div>" +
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
  // Photo (bannière ou vignette) : aperçu, « Choisir une photo », « Retirer » ; l'adresse est gardée dans un champ caché
  const IMAGES = { banniere_url: { nom: "banniere", largeur: 1800, ratio: 3, label: "Bannière", aide: "en haut de la page, large" },
    vignette_url: { nom: "vignette", largeur: 800, ratio: 4 / 3, label: "Vignette", aide: "petite image de l'événement" } };
  const image = (id, val) => { const im = IMAGES[id];
    return '<div class="field ba-image" data-image="' + id + '"><span class="lbl" id="f-' + id + '-lbl">' + im.label + ' <span class="opt">(' + im.aide + ", facultatif)</span></span>" +
      '<img class="ba-image-apercu ' + im.nom + '" id="f-' + id + '-apercu" alt="Aperçu : ' + im.label.toLowerCase() + '"' + (val ? ' src="' + esc(val) + '"' : " hidden") + ">" +
      '<span class="ba-image-actions"><label class="btn btn-ghost ba-image-choisir">' + (val ? "Changer de photo" : "Choisir une photo") +
      '<input type="file" class="sr" id="f-' + id + '-fichier" accept="image/jpeg,image/png,image/webp" aria-describedby="f-' + id + '-lbl"></label>' +
      '<button type="button" class="btn btn-ghost ba-image-retirer"' + (val ? "" : " hidden") + ">Retirer</button></span>" +
      '<input type="hidden" name="' + id + '" value="' + esc(val ?? "") + '"></div>'; };
  // Banner video (billet_banniere_video): MP4 or WebM, 50 MB at most, previewed at the banner's exact size (3:1, cropped)
  const VIDEO_MAX = 50 * 1024 * 1024;
  const video = val => '<div class="field ba-image ba-video" id="ba-video"><span class="lbl" id="f-banniere_video_url-lbl">Vidéo <span class="opt">(MP4 ou WebM, 50 Mo au plus ; en boucle, sans le son, recadrée au format de la bannière)</span></span>' +
    '<video class="ba-image-apercu banniere" id="f-banniere_video_url-apercu" muted loop autoplay playsinline aria-label="Aperçu : vidéo de la bannière"' + (val ? ' src="' + esc(val) + '"' : " hidden") + "></video>" +
    '<span class="ba-image-actions"><label class="btn btn-ghost ba-image-choisir">' + (val ? "Changer de vidéo" : "Choisir une vidéo") +
    '<input type="file" class="sr" id="f-banniere_video_url-fichier" accept="video/mp4,video/webm" aria-describedby="f-banniere_video_url-lbl"></label>' +
    '<button type="button" class="btn btn-ghost ba-image-retirer"' + (val ? "" : " hidden") + ">Retirer</button></span>" +
    '<input type="hidden" name="banniere_video_url" value="' + esc(val ?? "") + '"></div>';
  // Recadrage d'une photo au format voulu (ratio largeur / hauteur) : on déplace la photo sous le cadre (souris, doigt
  // ou flèches du clavier) et on zoome avec le curseur ; renvoie le JPEG recadré (largeur max), ou null si on annule
  async function recadrer(fichier, ratio, largeur, titre) {
    const url = URL.createObjectURL(fichier);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("Ce fichier n'est pas une image lisible.")); i.src = url; });
      const iw = img.naturalWidth, ih = img.naturalHeight;
      if (!iw || !ih) throw new Error("Ce fichier n'est pas une image lisible.");
      const d = document.createElement("dialog");
      d.className = "ba-dialog ba-recadrage"; d.setAttribute("aria-labelledby", "ba-r-titre");
      d.innerHTML = '<form method="dialog" class="ba-form"><h2 id="ba-r-titre">' + esc(titre) + "</h2>" +
        '<p class="aide" id="ba-r-aide">Faites glisser la photo, ou utilisez les flèches du clavier, pour choisir la partie gardée.</p>' +
        '<div class="ba-r-cadre" id="ba-r-cadre" tabindex="0" role="img" aria-label="Partie gardée de la photo" aria-describedby="ba-r-aide" style="aspect-ratio:' + ratio + '"><img alt="" draggable="false" src="' + url + '"></div>' +
        '<div class="field ba-r-zoom"><label for="ba-r-zoom">Zoom</label><input type="range" id="ba-r-zoom" min="1" max="4" step="0.01" value="1"></div>' +
        '<div class="ba-actions"><span class="esp"></span><button type="button" class="btn btn-ghost" id="ba-r-annuler">Annuler</button><button type="submit" class="btn btn-primary" id="ba-r-ok">Recadrer</button></div></form>';
      document.body.append(d);
      const cadre = d.querySelector("#ba-r-cadre"), photo = cadre.querySelector("img"), zoom = d.querySelector("#ba-r-zoom");
      // Position : x, y (coin haut gauche de la photo dans le cadre, en px du cadre), échelle s ; la photo couvre toujours le cadre
      let W = 0, H = 0, s = 1, x = 0, y = 0;
      const borner = () => { x = Math.min(0, Math.max(W - iw * s, x)); y = Math.min(0, Math.max(H - ih * s, y)); };
      const dessiner = () => { borner(); photo.style.width = iw * s + "px"; photo.style.transform = "translate(" + x + "px," + y + "px)"; };
      const echelle = z => { const avant = s, base = Math.max(W / iw, H / ih); s = base * z;
        // On zoome autour du centre du cadre
        x = W / 2 - (W / 2 - x) * (s / avant); y = H / 2 - (H / 2 - y) * (s / avant); dessiner(); };
      const mesurer = () => { const av = W; W = cadre.clientWidth; H = cadre.clientHeight;
        if (!av) { s = Math.max(W / iw, H / ih); x = (W - iw * s) / 2; y = (H - ih * s) / 2; dessiner(); } else { x *= W / av; y *= W / av; echelle(+zoom.value); } };
      d.showModal(); mesurer();
      const suivi = new ResizeObserver(() => mesurer()); suivi.observe(cadre);
      zoom.addEventListener("input", () => echelle(+zoom.value));
      let glisse = null;
      cadre.addEventListener("pointerdown", e => { glisse = { px: e.clientX, py: e.clientY, x, y }; cadre.setPointerCapture(e.pointerId); });
      cadre.addEventListener("pointermove", e => { if (!glisse) return; x = glisse.x + e.clientX - glisse.px; y = glisse.y + e.clientY - glisse.py; dessiner(); });
      cadre.addEventListener("pointerup", () => { glisse = null; });
      cadre.addEventListener("wheel", e => { e.preventDefault(); zoom.value = Math.min(4, Math.max(1, +zoom.value - e.deltaY / 500)); echelle(+zoom.value); }, { passive: false });
      cadre.addEventListener("keydown", e => {
        const pas = e.shiftKey ? 40 : 10, dx = { ArrowLeft: -pas, ArrowRight: pas }[e.key] || 0, dy = { ArrowUp: -pas, ArrowDown: pas }[e.key] || 0;
        if (!dx && !dy) return;
        e.preventDefault(); x += dx; y += dy; dessiner();
      });
      const choix = await new Promise(ok => {
        d.querySelector("#ba-r-annuler").addEventListener("click", () => ok(false));
        d.addEventListener("cancel", () => ok(false));
        d.querySelector("form").addEventListener("submit", e => { e.preventDefault(); ok(true); });
      });
      suivi.disconnect(); d.close(); d.remove();
      if (!choix) return null;
      // Partie gardée, en pixels de la photo d'origine, puis réduite à la largeur voulue
      const sw = W / s, sh = H / s, sx = -x / s, sy = -y / s;
      const c = document.createElement("canvas");
      c.width = Math.round(Math.min(largeur, sw)); c.height = Math.round(c.width / ratio);
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return await new Promise(ok => c.toBlob(ok, "image/jpeg", .85));
    } finally { URL.revokeObjectURL(url); }
  }
  // Default sentence instead of the names for a tarif « Ne pas demander nom et prénom » (same as billet.js)
  const SANS_NOM_TEXTE = "Nous nous chargeons d'offrir cette place. Merci\u00a0!";
  const case_ = (id, label, val) => '<div class="field"><label class="check"><input type="checkbox" id="f-' + id + '" name="' + id + '"' + (val ? " checked" : "") + "> " + label + "</label></div>";

  async function afficherFiche(id) {
    const b = id ? await bapi.adminLire(id) : { nom: "", slug: "", etat: "brouillon", duree: "journee", lieu_pays: "France", places_restantes_affichees: false, don_propose: false, commandes: 0 };
    // Administrateurs de l'événement dans l'application Entrées (contrôle des entrées)
    const admins = id ? await bapi.adminAdministrateurs(id) : [];
    const nouvelle = !id;
    ficheCourante = b;
    $("ba-sous-titre").textContent = nouvelle ? "Nouvelle billetterie" : b.nom;
    document.title = (nouvelle ? "Nouvelle billetterie" : b.nom) + " – Billetterie";
    // Barre du haut : Supprimer, puis Annuler et Enregistrer (entete)
    // Supprimer : icône poubelle seule (nom accessible et bulle par aria-label et title)
    const actions = !nouvelle ? '<button type="button" class="btn btn-danger ba-btn-icone" id="ba-supprimer" aria-label="Supprimer la billetterie"' +
      (b.commandes ? ' disabled title="Cette billetterie a des commandes : archivez-la plutôt."' : ' title="Supprimer la billetterie"') + ">" + billetIcones.svg("trash-2") + "</button>" : "";
    $("ba-main").innerHTML = entete(b, nouvelle ? null : "fiche", actions) +
      '<form class="ba-form" id="ba-form" novalidate>' +
      '<fieldset><legend>Informations</legend>' +
        '<div class="ba-duo ba-duo-nom">' + champ("nom", "Nom de l'événement", b.nom, 'required maxlength="80" autocomplete="off"') +
        '<div class="field"><label for="f-etat">État</label><select id="f-etat" name="etat">' + Object.entries(ETATS).map(([v, l]) => '<option value="' + v + '"' + (b.etat === v ? " selected" : "") + ">" + l + (v === "prive" ? " (accessible par le lien seulement)" : v === "brouillon" ? " (invisible)" : "") + "</option>").join("") + "</select></div></div>" +
        champ("slug", "Adresse web", b.slug, 'required maxlength="80" pattern="[a-z0-9]+(-[a-z0-9]+)*" autocomplete="off" aria-describedby="f-slug-aide"', "Minuscules, chiffres et tirets : …/billet/?e=<em>adresse</em>") +
      "</fieldset>" +
      '<fieldset><legend>Dates</legend>' +
        '<fieldset class="ba-choix"><legend class="sr">Durée</legend>' +
        [["sans", "Sans date"], ["journee", "Sur une journée"], ["plusieurs", "Sur plusieurs jours"]].map(([v, l]) => '<label class="check"><input type="radio" name="duree" value="' + v + '"' + (b.duree === v ? " checked" : "") + "> " + l + "</label>").join("") + "</fieldset>" +
        '<div class="ba-duo ba-duo-dates" id="ba-dates">' + champ("debut", "Début", versLocal(b.debut), 'type="datetime-local"') + champ("fin", "Fin", versLocal(b.fin), 'type="datetime-local"') + "</div>" +
      "</fieldset>" +
      '<fieldset><legend>Lieu</legend>' +
        champ("lieu_nom", 'Nom du lieu <span class="opt">(facultatif)</span>', b.lieu_nom, 'maxlength="80"') +
        champ("lieu_adresse", 'Adresse <span class="opt">(facultatif)</span>', b.lieu_adresse, 'autocomplete="off"') +
        '<div class="ba-duo ba-duo-cp">' + champ("lieu_code_postal", "Code postal", b.lieu_code_postal, 'inputmode="numeric" autocomplete="off"') + champ("lieu_ville", "Ville", b.lieu_ville, 'autocomplete="off"') + "</div>" +
      "</fieldset>" +
      '<fieldset><legend>Présentation</legend>' +
        zone("presentation", 'Thème <span class="opt">(500 caractères)</span>', b.presentation, 'maxlength="500" rows="3"') +
        champ("sous_theme", 'Sous-thème <span class="opt">(facultatif, sous le thème, plus petit)</span>', b.sous_theme, 'maxlength="200" autocomplete="off"') +
        zone("description", 'Description détaillée <span class="opt">(facultatif)</span>', b.description, 'rows="6"') +
        zone("message_remerciement", 'Message de remerciement <span class="opt">(après l\'achat)</span>', b.message_remerciement, 'rows="3"') +
        zone("infos_pratiques", 'Informations pratiques <span class="opt">(facultatif, imprimées sur le billet PDF)</span>', b.infos_pratiques, 'rows="5" maxlength="2000" aria-describedby="f-infos-aide"')
          .replace(/<\/div>$/, '<span class="aide" id="f-infos-aide">Un bloc par sujet, séparés par une ligne vide ; la première ligne d\'un bloc est son titre (par exemple « Accès », puis les lignes de métro et de tram).</span></div>') +
      "</fieldset>" +
      '<fieldset><legend>Personnalisation</legend>' +
        '<div class="field"><label for="f-couleur">Couleur principale</label><input type="color" class="ba-couleur" id="f-couleur" name="couleur" value="' + esc(b.couleur || "#0060aa") + '"></div>' +
        // Bannière : une photo, ou une vidéo qui la remplace sur la page d'achat
        '<fieldset class="ba-choix" id="ba-banniere-type"><legend class="lbl">Bannière</legend>' +
        [["image", "Image"], ["video", "Vidéo"]].map(([v, l]) => '<label class="check"><input type="radio" name="banniere_type" value="' + v + '"' + ((b.banniere_video_url ? "video" : "image") === v ? " checked" : "") + "> " + l + "</label>").join("") + "</fieldset>" +
        image("banniere_url", b.banniere_url) + video(b.banniere_video_url) + image("vignette_url", b.vignette_url) +
      "</fieldset>" +
      '<fieldset><legend>Vente</legend>' +
        // Jauge et places restantes : onglet « 3. Jauges et limites »
        '<div class="ba-duo ba-duo-dates">' + champ("vente_debut", 'Ouverture de la vente <span class="opt">(vide : dès la publication)</span>', versLocal(b.vente_debut), 'type="datetime-local"') +
        champ("vente_fin", 'Fermeture de la vente <span class="opt">(vide : à la fin de l\'événement)</span>', versLocal(b.vente_fin), 'type="datetime-local"') + "</div>" +
        case_("don_propose", "Proposer un don en plus à la paroisse", b.don_propose) +
        champ("don_suggere", 'Don populaire <span class="opt">(€, mis en avant sur la page)</span>', b.don_suggere_centimes ? b.don_suggere_centimes / 100 : "", 'type="number" min="1" step="1" inputmode="numeric"') +
      "</fieldset>" +
      '<fieldset><legend>Contact de l\'organisateur</legend>' +
        '<div class="ba-duo ba-duo-contact">' + champ("contact_email", 'E-mail <span class="opt">(affiché sur la page)</span>', b.contact_email, 'type="email" autocomplete="off"') +
        champ("contact_telephone", 'Téléphone <span class="opt">(affiché sur la page)</span>', b.contact_telephone, 'type="tel" autocomplete="off"') + "</div>" +
      "</fieldset>" +
      '<fieldset><legend>Contrôle des entrées</legend>' +
        zone("administrateurs", 'Administrateurs de l\'événement <span class="opt">(une adresse Google par ligne)</span>', admins.join("\n"), 'rows="3" autocomplete="off" spellcheck="false" aria-describedby="f-administrateurs-aide"')
          .replace(/<\/div>$/, '<span class="aide" id="f-administrateurs-aide">Avec ce compte Google, ils ouvrent l\'application <a href="../entrees/" target="_blank" rel="noopener">Entrées</a> pour cet événement : équipe des bénévoles, entrées en direct et bilan. Les gestionnaires de la billetterie y ont toujours accès.</span></div>') +
      "</fieldset>" +
      '<p class="ba-erreur" id="ba-erreur" role="alert" hidden></p>' +
      "</form>";

    const f = $("ba-form");
    // Photo and video files leave the storage: one sent but not saved as soon as it is removed or replaced, or the form
    // left; the saved one once its removal (or replacement) is saved, so Cancel still finds it
    const FICHIERS = ["banniere_url", "vignette_url", "banniere_video_url"];
    const enregistres = Object.fromEntries(FICHIERS.map(k => [k, b[k] || ""])), envoyes = new Set();
    const effacer = adresse => { if (adresse) bapi.adminFichierSupprimer(b.id, adresse).catch(() => { /* fichier laissé dans le stockage */ }); };
    const oublier = adresse => { if (envoyes.delete(adresse)) effacer(adresse); };
    abandonner = () => { envoyes.forEach(effacer); envoyes.clear(); };
    // Photos : déposées tout de suite pour une billetterie existante, après la création sinon (en attente)
    const enAttente = {};
    f.querySelectorAll(".ba-image[data-image]").forEach(zoneImg => {
      const id = zoneImg.dataset.image, cache = f.elements[id], apercu = zoneImg.querySelector("img"), choisir = zoneImg.querySelector(".ba-image-choisir");
      const montrer = src => { apercu.hidden = !src; if (src) apercu.src = src; else apercu.removeAttribute("src");
        zoneImg.querySelector(".ba-image-retirer").hidden = !src; choisir.firstChild.textContent = src ? "Changer de photo" : "Choisir une photo"; };
      zoneImg.querySelector("input[type=file]").addEventListener("change", async ev => {
        const fichier = ev.target.files[0]; ev.target.value = "";
        if (!fichier) return;
        $("ba-erreur").hidden = true;
        try {
          const blob = await recadrer(fichier, IMAGES[id].ratio, IMAGES[id].largeur, "Recadrer la " + IMAGES[id].label.toLowerCase());
          if (!blob) return choisir.querySelector("input").focus();
          if (nouvelle) { enAttente[id] = blob; montrer(URL.createObjectURL(blob)); return; }
          choisir.classList.add("occupe");
          const avant = cache.value;
          cache.value = await bapi.adminImage(b.id, IMAGES[id].nom, blob);
          envoyes.add(cache.value); if (avant !== cache.value) oublier(avant);
          montrer(cache.value); marquer();
          toast("Photo prête : enregistrez pour la publier");
        } catch (e) { montrerErreur("La photo n'a pas pu être envoyée : " + erreur(e)); }
        finally { choisir.classList.remove("occupe"); }
      });
      zoneImg.querySelector(".ba-image-retirer").addEventListener("click", () => { oublier(cache.value); cache.value = ""; delete enAttente[id]; montrer(null); marquer(); choisir.querySelector("input").focus(); });
    });
    // Banner type (image or video) and video upload: right away for an existing event, after creation otherwise
    let videoEnAttente = null;
    const zoneVideo = $("ba-video"), cacheVideo = f.elements.banniere_video_url, apercuVideo = $("f-banniere_video_url-apercu"), choisirVideo = zoneVideo.querySelector(".ba-image-choisir");
    const typeBanniere = () => f.querySelector("input[name=banniere_type]:checked").value;
    const montrerType = () => { const v = typeBanniere() === "video"; zoneVideo.hidden = !v; f.querySelector('[data-image="banniere_url"]').hidden = v; };
    f.querySelectorAll("input[name=banniere_type]").forEach(r => r.addEventListener("change", montrerType)); montrerType();
    const montrerVideo = src => { apercuVideo.hidden = !src; if (src) apercuVideo.src = src; else apercuVideo.removeAttribute("src");
      zoneVideo.querySelector(".ba-image-retirer").hidden = !src; choisirVideo.firstChild.textContent = src ? "Changer de vidéo" : "Choisir une vidéo"; };
    $("f-banniere_video_url-fichier").addEventListener("change", async ev => {
      const fichier = ev.target.files[0]; ev.target.value = "";
      if (!fichier) return;
      $("ba-erreur").hidden = true;
      if (!["video/mp4", "video/webm"].includes(fichier.type)) return montrerErreur("La vidéo doit être au format MP4 ou WebM.");
      if (fichier.size > VIDEO_MAX) return montrerErreur("La vidéo fait " + Math.ceil(fichier.size / 1048576) + " Mo : 50 Mo au plus. Raccourcissez-la ou compressez-la.");
      if (nouvelle) { videoEnAttente = fichier; montrerVideo(URL.createObjectURL(fichier)); return; }
      choisirVideo.classList.add("occupe"); choisirVideo.firstChild.textContent = "Envoi de la vidéo…";
      try {
        const avant = cacheVideo.value;
        cacheVideo.value = await bapi.adminVideo(b.id, fichier);
        envoyes.add(cacheVideo.value); if (avant !== cacheVideo.value) oublier(avant);
        montrerVideo(cacheVideo.value); marquer();
        toast("Vidéo prête : enregistrez pour la publier");
      } catch (e) { montrerVideo(cacheVideo.value); montrerErreur("La vidéo n'a pas pu être envoyée : " + erreur(e)); }
      finally { choisirVideo.classList.remove("occupe"); }
    });
    zoneVideo.querySelector(".ba-image-retirer").addEventListener("click", () => { oublier(cacheVideo.value); cacheVideo.value = ""; videoEnAttente = null; montrerVideo(null); marquer(); choisirVideo.querySelector("input").focus(); });
    // Adresse web proposée d'après le nom, tant qu'on ne l'a pas modifiée à la main
    let slugMain = !nouvelle;
    f.slug.addEventListener("input", () => { slugMain = true; });
    f.nom.addEventListener("input", () => { if (!slugMain) f.slug.value = slugifier(f.nom.value); });
    const dates = () => { const sans = f.querySelector("input[name=duree]:checked")?.value === "sans"; $("ba-dates").hidden = sans; };
    f.querySelectorAll("input[name=duree]").forEach(r => r.addEventListener("change", dates)); dates();
    const don = () => { f.don_suggere.closest(".field").hidden = !f.don_propose.checked; };
    f.don_propose.addEventListener("change", don); don();
    $("ba-supprimer")?.addEventListener("click", async () => {
      if (!window.confirm("Supprimer définitivement « " + b.nom + " » ?")) return;
      try { await bapi.adminSupprimer(b.id); toast("Billetterie supprimée"); marquer(false); location.hash = ""; } catch (e) { montrerErreur(erreur(e)); }
    });
    suivre(f);
    ["input", "change"].forEach(t => f.addEventListener(t, () => marquer()));
    sauver = () => f.requestSubmit();
    f.addEventListener("submit", async ev => {
      ev.preventDefault();
      $("ba-erreur").hidden = true;
      const duree = f.querySelector("input[name=duree]:checked")?.value || "journee";
      const nombre = v => (String(v).trim() === "" ? null : Number(v));
      if (!f.nom.value.trim()) return montrerErreur("Le nom est obligatoire.", f.nom);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.slug.value.trim()) || f.slug.value.trim().length < 3) return montrerErreur("L'adresse web ne doit contenir que des minuscules, des chiffres et des tirets (3 caractères au moins).", f.slug);
      if (duree !== "sans" && !f.debut.value) return montrerErreur("Indiquez la date et l'heure de début.", f.debut);
      const champs = {
        nom: f.nom.value, slug: f.slug.value.trim(), duree,
        debut: duree === "sans" ? null : versIso(f.debut.value), fin: duree === "sans" ? null : versIso(f.fin.value),
        lieu_nom: f.lieu_nom.value, lieu_adresse: f.lieu_adresse.value, lieu_code_postal: f.lieu_code_postal.value, lieu_ville: f.lieu_ville.value,
        presentation: f.presentation.value, sous_theme: f.sous_theme.value, description: f.description.value, message_remerciement: f.message_remerciement.value, infos_pratiques: f.infos_pratiques.value,
        couleur: f.couleur.value, banniere_url: f.banniere_url.value, vignette_url: f.vignette_url.value,
        // « Image » chosen: the video is removed
        banniere_video_url: typeBanniere() === "video" ? cacheVideo.value : "",
        vente_debut: versIso(f.vente_debut.value), vente_fin: versIso(f.vente_fin.value),
        don_propose: f.don_propose.checked, don_suggere_centimes: f.don_propose.checked && nombre(f.don_suggere.value) ? Math.round(nombre(f.don_suggere.value) * 100) : null,
        contact_email: f.contact_email.value, contact_telephone: f.contact_telephone.value, etat: f.etat.value,
      };
      const administrateurs = [...new Set(f.administrateurs.value.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))];
      const fausse = administrateurs.find(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
      if (fausse) return montrerErreur("Adresse d'administrateur invalide : " + fausse, f.administrateurs);
      for (const k of ["banniere_url", "vignette_url"]) if (champs[k] && !/^(https:\/\/|data:image\/)/.test(champs[k].trim())) return montrerErreur("L'adresse d'une image doit commencer par https://");
      if (typeBanniere() === "video" && !champs.banniere_video_url && !videoEnAttente) return montrerErreur("Choisissez une vidéo, ou revenez à une image pour la bannière.", $("f-banniere_video_url-fichier"));
      if (champs.banniere_video_url && !/^(https:\/\/|blob:)/.test(champs.banniere_video_url)) return montrerErreur("L'adresse de la vidéo doit commencer par https://");
      $("ba-enregistrer").disabled = true;
      try {
        let r = await bapi.adminEnregistrer(b.id, champs);
        // Création : les photos choisies sont déposées dans le dossier de la nouvelle billetterie, puis enregistrées
        if (Object.keys(enAttente).length) {
          const photos = {};
          for (const [k, blob] of Object.entries(enAttente)) photos[k] = await bapi.adminImage(r.id, IMAGES[k].nom, blob);
          r = await bapi.adminEnregistrer(r.id, photos);
        }
        if (videoEnAttente && typeBanniere() === "video") r = await bapi.adminEnregistrer(r.id, { banniere_video_url: await bapi.adminVideo(r.id, videoEnAttente) });
        if (nouvelle ? administrateurs.length : administrateurs.join() !== admins.join()) await bapi.adminAdministrateurs(r.id, administrateurs);
        // Saved: the previous video, and those sent then dropped, are no longer used
        if (!nouvelle) { for (const k of FICHIERS) { envoyes.delete(r[k] || ""); if (enregistres[k] !== (r[k] || "")) effacer(enregistres[k]); } abandonner(); }
        abandonner = null;
        toast(nouvelle ? "Billetterie créée : ajoutez maintenant ses tarifs" : "Modifications enregistrées");
        marquer(false);
        if (nouvelle) location.hash = "b/" + r.id + "/catalogue"; else { await afficherFiche(r.id); adresseSite(); }
      } catch (e) { montrerErreur(erreur(e)); }
      finally { if ($("ba-enregistrer") && (modifie || nouvelle)) $("ba-enregistrer").disabled = false; }
    });
  }
  // Menu de gauche, puis barre d'une billetterie, fixe au défilement, juste au-dessus des onglets de Réglages (étapes 1, 2
  // et 3) : retour, nom (dans l'annuaire). À droite, dans les onglets qui modifient : Annuler puis Enregistrer (bouton
  // principal, le plus à droite), actifs dès qu'une modification attend ; avant eux, actions (fiche : Supprimer).
  // Création : « Créer la billetterie », toujours actif, et Annuler revient à la liste.
  // Settings tabs stick right under the bar, whose height changes (phone: two rows): kept in --ba-barre-h
  const hauteurBarre = new ResizeObserver(([e]) => document.documentElement.style.setProperty("--ba-barre-h", e.target.offsetHeight + "px"));
  function suivreBarre() { hauteurBarre.disconnect(); const x = document.querySelector(".ba-barre-haut"); if (x) hauteurBarre.observe(x); }
  function entete(b, onglet, actions = "") {
    sauver = null; zoneSuivie = null; marquer(false);
    requestAnimationFrame(suivreBarre);
    const nouvelle = !b.id;
    // Participants and Diffuser (read only): no Cancel / Save
    if (!["participants", "diffuser"].includes(onglet)) actions += '<button type="button" class="btn btn-ghost" id="ba-annuler"' + (nouvelle ? ' data-toujours="1"' : " disabled") + ">Annuler</button>" +
      '<button type="button" class="btn btn-primary" id="ba-enregistrer"' + (nouvelle ? ' data-toujours="1"' : " disabled") + ">" + (nouvelle ? "Créer la billetterie" : "Enregistrer") + "</button>";
    const reglages = ["fiche", "catalogue", "limites"].includes(onglet), id = esc(b.id);
    return (onglet ? menu(b, onglet) : "") +
      '<div class="ba-barre ba-barre-haut"><a class="btn btn-ghost ba-btn-icone" href="#" aria-label="Toutes les billetteries" title="Toutes les billetteries">' + billetIcones.svg("arrow-left") + "</a>" +
      // Event name, shown only inside the annuaire's Billetterie tab (the back-office banner, which carries it, is hidden there)
      '<span class="ba-barre-nom">' + esc(nouvelle ? "Nouvelle billetterie" : b.nom) + "</span>" +
      '<span class="ba-barre-actions">' + actions + "</span>" + "</div>" +
      (reglages ? '<nav class="ba-onglets" aria-label="Réglages de la billetterie"><a href="#b/' + id + '"' + (onglet === "fiche" ? ' aria-current="page"' : "") + ">1. La billetterie</a>" +
        '<a href="#b/' + id + '/catalogue"' + (onglet === "catalogue" ? ' aria-current="page"' : "") + ">2. Dates, tarifs et options</a>" +
        '<a href="#b/' + id + '/limites"' + (onglet === "limites" ? ' aria-current="page"' : "") + ">3. Jauges et limites</a></nav>" : "");
  }
  // Menu de gauche (comme l'Administration de l'annuaire) : Réglages (étapes 1, 2 et 3, en onglets soulignés au-dessus du contenu),
  // Participants, Check-in (l'application Entrées, dans le même onglet (hors du cadre de l'annuaire), déjà sur cet événement)
  // et Diffuser (lien, page publique, QR code). Sur ordinateur, en colonne à gauche ; en dessous de 861 px, boutons accolés
  // au-dessus de la barre et du contenu.
  function menu(b, onglet) {
    const reglages = ["fiche", "catalogue", "limites"].includes(onglet), id = esc(b.id);
    return '<nav class="ba-menu" aria-label="Billetterie">' +
        '<a href="#b/' + id + '"' + (reglages ? ' aria-current="true"' : "") + ">" + billetIcones.svg("settings") + "Réglages</a>" +
        '<a href="#b/' + id + '/participants"' + (onglet === "participants" ? ' aria-current="page"' : "") + ">" + billetIcones.svg("users") + "Participants</a>" +
        '<a href="../entrees/#e/' + id + '" target="_top" id="ba-checkin">' + billetIcones.svg("scan-line") + "Check-in</a>" +
        '<a href="#b/' + id + '/diffuser"' + (onglet === "diffuser" ? ' aria-current="page"' : "") + ">" + billetIcones.svg("share-2") + "Diffuser</a>" +
      "</nav>";
  }
  function montrerErreur(msg, champ) {
    const p = $("ba-erreur"); p.textContent = msg; p.hidden = false;
    if (champ) champ.focus(); else p.scrollIntoView({ block: "center" });
  }

  // Étape 2 : tarifs, options, questions et codes promo d'une billetterie
  const euros = c => (c / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: c % 100 ? 2 : 0 });
  const versCentimes = v => (String(v ?? "").trim() === "" ? null : Math.round(Number(String(v).replace(",", ".")) * 100));
  const entierOuVide = v => (String(v ?? "").trim() === "" ? null : Number(v));
  const QUESTIONS = { texte_court: "Texte court", texte_long: "Texte long", liste: "Liste de choix", oui_non: "Oui / non", nombre: "Nombre",
    date: "Date", telephone: "Téléphone", code_postal: "Code postal", fichier: "Fichier" };
  const SECTIONS = [
    { type: "date", cle: "dates", titre: "Dates", ajout: "Ajouter une date", vide: "Aucune date : ajoutez-en (« Vendredi », « Samedi + Dimanche »…) pour les rattacher aux formules, chacune avec son quota de places." },
    { type: "formule", cle: "formules", titre: "Formules", ajout: "Ajouter une formule", vide: "Aucune formule : les tarifs sont proposés en une seule liste. Une formule (« Samedi + Dimanche »…) regroupe des tarifs : l'acheteur la choisit d'abord, puis son tarif.", ordre: true },
    { type: "tarif", cle: "tarifs", titre: "Tarifs", ajout: "Ajouter un tarif", vide: "Aucun tarif : ajoutez-en au moins un pour ouvrir la vente.", ordre: true },
    { type: "option", cle: "options", titre: "Options", ajout: "Ajouter une option", vide: "Aucune option (repas, hébergement, t-shirt…).", ordre: true },
    { type: "question", cle: "questions", titre: "Questions complémentaires", ajout: "Ajouter une question", vide: "Seuls le prénom et le nom sont demandés.", ordre: true },
    { type: "code", cle: "codes", titre: "Codes promo", ajout: "Ajouter un code", vide: "Aucun code promo." },
  ];
  let cat = null, billetterie = null, ficheCourante = null;

  // Nom d'un tarif précédé de sa formule : « Samedi + Dimanche · Tarif normal »
  const nomTarif = t => { const f = t.formule_id && cat.formules.find(e => e.id === t.formule_id); return (f ? f.nom + " · " : "") + t.nom; };
  const tarifsNommes = () => cat.tarifs.map(t => ({ id: t.id, nom: nomTarif(t) }));
  const nomsTarifs = ids => ids.map(i => cat.tarifs.find(t => t.id === i)).filter(Boolean).map(nomTarif);
  const nomsFormules = ids => ids.map(i => cat.formules.find(f => f.id === i)?.nom).filter(Boolean);
  // « ven. 15 janv. 2027, 19:00 – 23:00 » ou « sam. 16 janv. 2027, 09:00 – dim. 17 janv. 2027, 17:00 »
  const jourCourt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: TZ });
  const heureCourte = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  const plage = d => { const a = new Date(d.debut), b = d.fin && new Date(d.fin);
    return jourCourt.format(a) + ", " + heureCourte.format(a) + (!b ? "" : jourCourt.format(a) === jourCourt.format(b) ? " – " + heureCourte.format(b) : " – " + jourCourt.format(b) + ", " + heureCourte.format(b)); };
  function resume(type, x) {
    if (type === "formule") return [x.date_ids.length ? "Dates : " + cat.dates.filter(d => x.date_ids.includes(d.id)).map(d => d.nom).join(", ") : "Aucune date", x.tarifs + (x.tarifs > 1 ? " tarifs" : " tarif"), x.actif ? "" : "Désactivée"];
    if (type === "date") return [plage(x), x.places ? x.prises + " / " + x.places + " places prises" : x.prises + (x.prises > 1 ? " places prises" : " place prise") + ", sans limite",
      x.formule_ids.length ? "Formules : " + nomsFormules(x.formule_ids).join(", ") : "Aucune formule"];
    if (type === "tarif") return [x.formule_id ? "Formule : " + (cat.formules.find(f => f.id === x.formule_id)?.nom || "") : "", x.type === "gratuit" ? "Gratuit" : x.type === "libre" ? "Prix libre" + (x.minimum_centimes ? ", " + euros(x.minimum_centimes) + " minimum" : "") : euros(x.montant_centimes),
      x.quantite_max ? x.vendus + " / " + x.quantite_max + " vendus" : x.vendus + (x.vendus > 1 ? " vendus" : " vendu"), x.sans_nom ? "Sans nom ni prénom" : "", x.actif ? "" : "Désactivé"];
    if (type === "option") return [x.type === "gratuit" ? "Gratuite" : euros(x.prix_centimes), x.obligatoire ? "Obligatoire" : "",
      x.tarif_ids.length ? "Tarifs : " + nomsTarifs(x.tarif_ids).join(", ") : "Proposée à aucun tarif"];
    if (type === "question") {
      const sur = [...nomsTarifs(x.tarif_ids), ...x.option_ids.map(i => cat.options.find(o => o.id === i)?.nom).filter(Boolean)];
      const cible = x.cible || "participants", aux = sur.length ? "aux participants : " + sur.join(", ") : "";
      return [QUESTIONS[x.type] + (x.type === "liste" && x.valeurs ? " (" + x.valeurs.join(", ") + ")" : ""), x.obligatoire ? "Obligatoire" : "Facultative",
        cible === "payeur" ? "Posée au payeur" : cible === "tous" ? "Posée au payeur" + (aux ? " et " + aux : " (aucun participant)")
        : aux ? "Posée " + aux : "Posée à personne"];
    }
    const fin = x.fin && Date.parse(x.fin) < Date.now();
    return [x.reduction_type === "pourcent" ? "−" + x.valeur + " %" : "−" + euros(x.valeur), x.tarif_ids.length ? "Tarifs : " + nomsTarifs(x.tarif_ids).join(", ") : "Tous les tarifs",
      x.utilisations + (x.utilisations_max ? " / " + x.utilisations_max : "") + (x.utilisations > 1 ? " utilisations" : " utilisation"), fin ? "Terminé" : ""];
  }
  const nomDe = (type, x) => (type === "question" ? x.intitule : type === "code" ? x.code : x.nom);

  async function afficherCatalogue(id) {
    billetterie = await bapi.adminLire(id);
    cat = await bapi.adminCatalogue(id);
    $("ba-sous-titre").textContent = billetterie.nom;
    document.title = "Dates, tarifs et options – " + billetterie.nom;
    dessinerCatalogue();
  }
  function dessinerCatalogue() {
    cat.formules ||= []; cat.dates ||= []; // base sans les migrations 07 et 08
    // Prix saisis mais pas encore enregistrés : gardés quand une boîte de dialogue enregistre un élément et redessine
    const saisis = modifie ? [...document.querySelectorAll("#ba-tarifs .ba-grille input")].map(el => [el.id || el.dataset.nom + "|" + el.dataset.formule + "|" + el.classList.contains("ba-g-prix-nouveau"), el.value]) : null;
    $("ba-main").innerHTML = entete(billetterie, "catalogue") + SECTIONS.map(sec => {
      if (sec.type === "tarif" && cat.formules.length) return grille();
      const liste = cat[sec.cle];
      return '<section class="ba-section" id="ba-' + sec.cle + '" aria-labelledby="ba-' + sec.cle + '-titre"><div class="ba-barre"><h2 id="ba-' + sec.cle + '-titre">' + sec.titre + " (" + liste.length + ")</h2>" +
        '<button type="button" class="btn btn-ghost" data-ajout="' + sec.type + '">' + sec.ajout + "</button></div>" +
        (liste.length ? '<ul class="ba-liste">' + liste.map((x, i) => '<li class="ba-element' + ((sec.type === "tarif" || sec.type === "formule") && !x.actif ? " inactif" : "") + '"><span class="ba-titre">' +
          '<button type="button" class="ba-lien" data-modifier="' + sec.type + '" data-id="' + esc(x.id) + '">' + (x.icone ? billetIcones.svg(x.icone, "ic-or") : "") + esc(nomDe(sec.type, x)) + "</button>" +
          // Promo code: copied in one click, without opening it
          (sec.type === "code" ? '<button type="button" class="ba-copier-code" data-copier="' + esc(x.code) + '" aria-label="Copier le code « ' + esc(x.code) + ' »" title="Copier le code">' + billetIcones.svg("copy") + "</button>" : "") +
          '<span class="ba-meta">' + resume(sec.type, x).filter(Boolean).map(esc).join(" · ") + "</span></span>" +
          (sec.ordre && liste.length > 1 ? '<span class="ba-ordre">' +
            '<button type="button" class="btn btn-ghost" data-monter="' + sec.type + '" data-i="' + i + '" aria-label="Monter « ' + esc(nomDe(sec.type, x)) + ' »"' + (i ? "" : " disabled") + ">↑</button>" +
            '<button type="button" class="btn btn-ghost" data-descendre="' + sec.type + '" data-i="' + i + '" aria-label="Descendre « ' + esc(nomDe(sec.type, x)) + ' »"' + (i < liste.length - 1 ? "" : " disabled") + ">↓</button></span>" : "") +
          "</li>").join("") + "</ul>" : '<p class="bt-etat ba-vide">' + sec.vide + "</p>") + "</section>";
    }).join("") + '<dialog class="ba-dialog" id="ba-dialog" aria-labelledby="ba-d-titre"></dialog>';
    const main = $("ba-main");
    brancherGrille();
    if (saisis) {
      const par = Object.fromEntries(saisis);
      document.querySelectorAll("#ba-tarifs .ba-grille input").forEach(el => { const k = el.id || el.dataset.nom + "|" + el.dataset.formule + "|" + el.classList.contains("ba-g-prix-nouveau"); if (k in par) el.value = par[k]; });
      marquer();
    }
    main.querySelectorAll("[data-ajout]").forEach(b => b.addEventListener("click", () => ouvrirElement(b.dataset.ajout, null)));
    main.querySelectorAll("[data-modifier]").forEach(b => b.addEventListener("click", () => ouvrirElement(b.dataset.modifier, b.dataset.id)));
    main.querySelectorAll("[data-copier]").forEach(b => b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(b.dataset.copier); toast("Code " + b.dataset.copier + " copié"); } catch { toast("Copie impossible : sélectionnez le code à la main"); }
    }));
    const deplacer = async (type, i, d) => {
      const cle = SECTIONS.find(x => x.type === type).cle, ids = cat[cle].map(x => x.id);
      [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
      try { cat = await bapi.adminOrdonner(type, billetterie.id, ids); dessinerCatalogue(); main.querySelector("[data-" + (d < 0 ? "monter" : "descendre") + '="' + type + '"][data-i="' + (i + d) + '"]:not(:disabled)')?.focus(); }
      catch (e) { toast(erreur(e)); }
    };
    main.querySelectorAll("[data-monter]").forEach(b => b.addEventListener("click", () => deplacer(b.dataset.monter, +b.dataset.i, -1)));
    main.querySelectorAll("[data-descendre]").forEach(b => b.addEventListener("click", () => deplacer(b.dataset.descendre, +b.dataset.i, 1)));
  }

  // Grille des prix (billetterie avec formules) : un tarif par ligne (« Tarif normal »), une formule par colonne, le prix
  // dans chaque case ; une case vide n'est pas proposée. Chaque case remplie est un tarif en base (nom de la ligne, formule
  // de la colonne) : quota, description, prix libre… se règlent en ouvrant la case (bouton « … »).
  const lignesGrille = () => [...new Set(cat.tarifs.filter(t => t.formule_id).map(t => t.nom))];
  const caseGrille = (nom, f) => cat.tarifs.find(t => t.nom === nom && t.formule_id === f.id && t.actif) || cat.tarifs.find(t => t.nom === nom && t.formule_id === f.id);
  function grille() {
    const lignes = lignesGrille(), sans = cat.tarifs.filter(t => !t.formule_id);
    const cellule = (nom, f) => {
      const t = caseGrille(nom, f), lib = "« " + nom + " », « " + f.nom + " »";
      const val = t && t.actif && t.type !== "libre" ? enEuros(t.montant_centimes) : "";
      return "<td>" + (t?.type === "libre" && t.actif ? '<span class="ba-g-libre">Prix libre</span>'
        : '<input class="ba-g-prix" type="number" min="0" step="0.01" inputmode="decimal" data-nom="' + esc(nom) + '" data-formule="' + esc(f.id) + '" value="' + esc(val) + '" aria-label="Prix ' + esc(lib) + ' (€)">') +
        (t && t.actif ? '<button type="button" class="btn btn-ghost ba-g-plus" data-modifier="tarif" data-id="' + esc(t.id) + '" aria-label="Réglages de ' + esc(lib) + '">…</button>' +
          '<span class="ba-g-meta">' + (t.quantite_max ? t.vendus + " / " + t.quantite_max : t.vendus + (t.vendus > 1 ? " vendus" : " vendu")) + "</span>" : "") + "</td>";
    };
    return '<section class="ba-section" id="ba-tarifs" aria-labelledby="ba-tarifs-titre"><div class="ba-barre"><h2 id="ba-tarifs-titre">Tarifs (' + cat.tarifs.filter(t => t.actif).length + ")</h2></div>" +
      '<p class="aide ba-g-aide">Un tarif par ligne, une formule par colonne : indiquez le prix de chaque case (0 = gratuit), ou laissez-la vide si ce tarif n\'est pas proposé dans cette formule. « … » règle une case : description, prix libre. Les quotas : onglet « 3. Jauges et limites ».</p>' +
      '<div class="ba-g-cadre"><table class="ba-grille"><thead><tr><th scope="col">Tarif</th>' + cat.formules.map(f => '<th scope="col">' + esc(f.nom) + "</th>").join("") + "</tr></thead><tbody>" +
      lignes.map(nom => '<tr><th scope="row">' + esc(nom) + "</th>" + cat.formules.map(f => cellule(nom, f)).join("") + "</tr>").join("") +
      '<tr class="ba-g-nouveau"><th scope="row"><input id="ba-g-nom" maxlength="80" autocomplete="off" placeholder="Nouveau tarif" aria-label="Nom d\'un nouveau tarif"></th>' +
      cat.formules.map(f => '<td><input class="ba-g-prix ba-g-prix-nouveau" type="number" min="0" step="0.01" inputmode="decimal" data-formule="' + esc(f.id) + '" aria-label="Prix du nouveau tarif, « ' + esc(f.nom) + ' » (€)"></td>').join("") + "</tr>" +
      "</tbody></table></div>" +
      '<p class="ba-erreur" id="ba-g-erreur" role="alert" hidden></p>' +
      (sans.length ? '<h3 class="ba-g-sans">Tarifs sans formule</h3><ul class="ba-liste">' + sans.map(t => '<li class="ba-element' + (t.actif ? "" : " inactif") + '"><span class="ba-titre"><button type="button" class="ba-lien" data-modifier="tarif" data-id="' + esc(t.id) + '">' + esc(t.nom) + "</button>" +
        '<span class="ba-meta">' + resume("tarif", t).filter(Boolean).map(esc).join(" · ") + "</span></span></li>").join("") + "</ul>" : "") + "</section>";
  }
  function brancherGrille() {
    const g = $("ba-tarifs")?.querySelector(".ba-grille");
    if (!g) return;
    suivre(g);
    g.addEventListener("input", () => marquer());
    sauver = async () => {
      const b = $("ba-enregistrer");
      const err = $("ba-g-erreur"); err.hidden = true;
      const echec = (msg, el) => { err.textContent = msg; err.hidden = false; el?.focus(); };
      // Ce qu'il faut écrire : [champs du tarif, id ou null] ; une case vidée désactive (ou supprime, s'il n'a rien vendu)
      const ecrire = [], supprimer = [];
      for (const el of document.querySelectorAll(".ba-g-prix:not(.ba-g-prix-nouveau)")) {
        const f = cat.formules.find(x => x.id === el.dataset.formule), t = caseGrille(el.dataset.nom, f), c = versCentimes(el.value);
        if (c != null && !(c >= 0)) return echec("Le prix doit être un nombre positif.", el);
        if (c == null) { if (t?.actif) (t.vendus ? ecrire.push([{ actif: false }, t.id]) : supprimer.push(t.id)); continue; }
        const champs = { type: c ? "fixe" : "gratuit", montant_centimes: c, actif: true };
        if (!t) ecrire.push([{ nom: el.dataset.nom, formule_id: f.id, ...champs }, null]);
        else if (!t.actif || t.montant_centimes !== c || t.type !== champs.type) ecrire.push([champs, t.id]);
      }
      const nom = $("ba-g-nom").value.trim();
      const nouveaux = [...document.querySelectorAll(".ba-g-prix-nouveau")].filter(el => el.value.trim() !== "");
      if (nouveaux.length && !nom) return echec("Donnez un nom au nouveau tarif.", $("ba-g-nom"));
      if (nom && !nouveaux.length) return echec("Indiquez le prix du nouveau tarif dans au moins une formule.", document.querySelector(".ba-g-prix-nouveau"));
      if (nom && lignesGrille().includes(nom)) return echec("Ce tarif existe déjà : remplissez sa ligne.", $("ba-g-nom"));
      for (const el of nouveaux) {
        const c = versCentimes(el.value);
        if (!(c >= 0)) return echec("Le prix doit être un nombre positif.", el);
        ecrire.push([{ nom, formule_id: el.dataset.formule, type: c ? "fixe" : "gratuit", montant_centimes: c }, null]);
      }
      if (!ecrire.length && !supprimer.length) { marquer(false); return toast("Aucun changement"); }
      b.disabled = true;
      try {
        for (const [champs, id] of ecrire) cat = await bapi.adminElementEnregistrer("tarif", billetterie.id, id, champs);
        for (const id of supprimer) cat = await bapi.adminElementSupprimer("tarif", billetterie.id, id);
        marquer(false); dessinerCatalogue(); toast("Prix enregistrés");
      } catch (e) {
        cat = await bapi.adminCatalogue(billetterie.id).catch(() => cat);
        marquer(false); dessinerCatalogue(); const p = $("ba-g-erreur"); p.textContent = erreur(e); p.hidden = false;
      }
    };
  }

  // Étape 3 : jauges et limites. Toutes les quantités dans un seul tableau : la jauge totale (seulement pour une billetterie
  // sans dates : avec des dates, ce sont elles qui limitent, et une jauge restée en base est remise à vide à l'enregistrement),
  // les places de chaque date, le quota de chaque tarif (par nom, commun à toutes les formules), le quota de chaque option. « Restantes » tient
  // compte des limites du dessus (jauge, dates de la formule). Contrôles en direct : erreurs (enregistrement refusé) et
  // avertissements (limite sans effet, places jamais vendables, formule complète à cause d'une date).
  async function afficherLimites(id) {
    billetterie = await bapi.adminLire(id);
    cat = await bapi.adminCatalogue(id);
    cat.formules ||= []; cat.dates ||= [];
    $("ba-sous-titre").textContent = billetterie.nom;
    document.title = "Jauges et limites – " + billetterie.nom;
    dessinerLimites();
  }
  // Un quota par nom de tarif, commun à toutes les formules (comme une ligne de la grille des prix) : « PMR : 10 » vaut
  // pour PMR en Vendredi seul, en Samedi + Dimanche, etc. La base le garde sur chacun de ces tarifs (déclencheur
  // quota_par_nom) et compte les billets de tous (billet.places_prises).
  function quotasTarifs() {
    const noms = [...new Set(cat.tarifs.filter(t => t.actif).map(t => t.nom))];
    return noms.map(nom => {
      const tous = cat.tarifs.filter(t => t.nom === nom), ts = tous.filter(t => t.actif);
      return { nom, ts, rep: ts[0], cle: "t:" + ts[0].id, vendues: tous.reduce((a, t) => a + (t.vendus || 0), 0) };
    });
  }
  function dessinerLimites() {
    const b = billetterie;
    const champ = (cle, val, label) => '<input type="number" min="1" step="1" inputmode="numeric" class="ba-l-champ" data-cle="' + cle + '" value="' + esc(val ?? "") + '" max="9999" placeholder="—" aria-label="' + esc(label) + '">';
    const ligne = (cle, nom, vendues, limite, extra = {}) => '<tr data-ligne="' + cle + '"><th scope="row"><span class="ba-l-nom">' + extra.icone + esc(nom) + '</span><span class="ba-l-msg" id="ba-l-msg-' + cle + '"></span></th>' +
      '<td data-l="Maximum">' + champ(cle, limite, "Limite : " + (extra.libelle || nom)) + (extra.affichee !== undefined ? '<label class="check ba-l-affiche"><input type="checkbox" data-affiche="' + cle + '"' + (extra.affichee ? " checked" : "") + ' aria-label="' + esc(extra.libelleAffiche + " : " + (extra.libelle || nom)) + '"> ' + extra.libelleAffiche + "</label>" : "") + "</td>" +
      '<td class="num" data-l="Vendues">' + vendues + "</td>" +
      '<td class="ba-l-reste" data-l="Restantes"><span class="ba-l-n" id="ba-l-n-' + cle + '"></span><span class="ba-l-barre" aria-hidden="true"><span id="ba-l-b-' + cle + '"></span></span><span class="ba-l-par" id="ba-l-par-' + cle + '"></span></td>' +
      "</tr>";
    const groupe = (titre, lignes) => '<tbody><tr class="ba-l-groupe"><th scope="rowgroup" colspan="4">' + esc(titre) + "</th></tr>" + lignes + "</tbody>";
    $("ba-main").innerHTML = entete(b, "limites") +
      '<p class="aide ba-g-aide">Toutes les limites de la billetterie. Vide : sans limite. « Restantes » tient compte des limites du dessus : ' + (cat.dates.length ? "places des dates de ses formules." : "jauge totale de l\'événement.") + "</p>" +
      '<div class="ba-g-cadre"><table class="ba-grille ba-limites"><thead><tr><th scope="col">Limite</th><th scope="col">Maximum</th><th scope="col" class="num">Vendues</th><th scope="col">Restantes</th></tr></thead>' +
      (cat.dates.length
        ? groupe("Dates", '<tr class="ba-l-reglage"><td colspan="4"><label class="check ba-l-affiche"><input type="checkbox" data-affiche="jauge"' + (b.places_restantes_affichees ? " checked" : "") + "> Afficher les places restantes des formules</label></td></tr>" +
          cat.dates.map(d => ligne("d:" + d.id, d.nom, d.prises || 0, d.places, { icone: "" })).join(""))
        : groupe("Événement", ligne("jauge", "Jauge totale", b.billets || 0, b.jauge, { icone: "", affichee: !!b.places_restantes_affichees, libelleAffiche: "Afficher les places restantes" }))) +
      (quotasTarifs().length ? groupe("Tarifs", quotasTarifs().map(g => ligne(g.cle, g.nom, g.vendues, g.rep.quantite_max,
        { icone: "", affichee: !!g.rep.quantite_restante_affichee, libelleAffiche: "Afficher le reste" })).join("")) : "") +
      (cat.options.length ? groupe("Options", cat.options.map(o => ligne("o:" + o.id, o.nom, o.choisies || 0, o.quantite_max, { icone: o.icone ? billetIcones.svg(o.icone, "ic-or") : "" })).join("")) : "") +
      "</table></div>" +
      '<ul class="ba-l-bilan" id="ba-l-bilan" aria-live="polite"></ul>' +
      '<p class="ba-erreur" id="ba-l-erreur" role="alert" hidden></p>';
    const main = $("ba-main");
    suivre(main.querySelector(".ba-limites"));
    main.querySelectorAll(".ba-l-champ, [data-affiche]").forEach(el => el.addEventListener("input", () => { marquer(); controlerLimites(); }));
    sauver = enregistrerLimites;
    controlerLimites();
  }
  // Valeurs saisies : { cle: nombre | null | NaN }
  const valeurLimite = cle => { const el = document.querySelector('.ba-l-champ[data-cle="' + cle + '"]'); if (!el) return null; const v = el.value.trim(); return v === "" ? null : Number(v); };
  // Calcule les restantes et les messages de chaque ligne ; renvoie le nombre d'erreurs
  function controlerLimites() {
    const b = billetterie, msgs = {}, dire = (cle, niveau, texte) => (msgs[cle] ||= []).push({ niveau, texte });
    const entier = v => v == null || (Number.isInteger(v) && v > 0);
    const reste = (lim, vendues) => (lim == null || !(lim > 0) ? null : Math.max(lim - vendues, 0));
    const jauge = valeurLimite("jauge"), resteJauge = reste(jauge, b.billets || 0);
    const lignes = cat.dates.length ? [] : [{ cle: "jauge", vendues: b.billets || 0, lim: jauge, rest: resteJauge, par: "" }];
    const dates = cat.dates.map(d => {
      const lim = valeurLimite("d:" + d.id), propre = reste(lim, d.prises || 0);
      lignes.push({ cle: "d:" + d.id, vendues: d.prises || 0, lim, rest: propre, par: "" });
      return { d, lim, propre };
    });
    // Un tarif se vend dans chacune de ses formules : il lui reste au plus les places de la formule la moins remplie ;
    // ses billets ne dépassent jamais les places de toutes les dates qu'il couvre (une date sans quota : pas de borne)
    const restFormule = f => {
      const ds = dates.filter(x => (f.date_ids || []).includes(x.d.id));
      if (!ds.length || ds.some(x => x.propre == null)) return null;
      const x = ds.reduce((a, y) => (y.propre < a.propre ? y : a));
      return { r: x.propre, nom: x.d.nom };
    };
    const quotas = quotasTarifs();
    for (const g of quotas) {
      const lim = valeurLimite(g.cle);
      let rest = reste(lim, g.vendues), par = "";
      const fs = g.ts.map(t => cat.formules.find(f => f.id === t.formule_id)).filter(Boolean);
      if (fs.length === g.ts.length && fs.length) {
        const rf = fs.map(restFormule);
        if (rf.every(Boolean)) {
          const x = rf.reduce((a, y) => (y.r > a.r ? y : a)), memes = new Set(rf.map(y => y.nom));
          if (rest == null || x.r < rest) { rest = x.r; par = memes.size === 1 ? "limité par « " + x.nom + " »" : "limité par les dates"; }
        }
        const couvertes = dates.filter(x => fs.some(f => (f.date_ids || []).includes(x.d.id)));
        const borne = couvertes.length && couvertes.every(x => x.lim != null) ? couvertes.reduce((a, x) => a + x.lim, 0) : null;
        if (lim != null && borne != null && lim > borne) dire(g.cle, "attention", "Quota supérieur aux places de ses dates (" + borne + ") : sans effet.");
      }
      if (resteJauge != null && (rest == null || resteJauge < rest)) { rest = resteJauge; par = "limité par la jauge"; }
      if (lim != null && jauge != null && lim > jauge) dire(g.cle, "attention", "Quota supérieur à la jauge totale (" + jauge + ") : sans effet.");
      lignes.push({ cle: g.cle, vendues: g.vendues, lim, rest, par });
    }
    for (const x of dates) {
      // Date pleine : les formules qui la couvrent sont complètes
      const fs = cat.formules.filter(f => (f.date_ids || []).includes(x.d.id));
      if (x.propre === 0 && fs.length) dire("d:" + x.d.id, "attention", "Plus de place : " + (fs.length > 1 ? "formules " : "formule ") + fs.map(f => "« " + f.nom + " »").join(", ") + (fs.length > 1 ? " complètes." : " complète."));
      // Places jamais vendables : tous les tarifs qui la prennent ont un quota, et leur somme est plus petite
      if (x.lim == null) continue;
      const qs = quotas.filter(g => g.ts.some(t => fs.some(f => f.id === t.formule_id))).map(g => valeurLimite(g.cle));
      if (qs.length && qs.every(q => q > 0)) { const somme = qs.reduce((a, q) => a + q, 0); if (somme < x.lim) dire("d:" + x.d.id, "attention", (x.lim - somme) + " place(s) jamais vendable(s) : les quotas de ses tarifs ne font que " + somme + "."); }
    }
    for (const o of cat.options) { const cle = "o:" + o.id; lignes.push({ cle, vendues: o.choisies || 0, lim: valeurLimite(cle), rest: reste(valeurLimite(cle), o.choisies || 0), par: "" }); }
    let erreurs = 0;
    for (const l of lignes) {
      if (!entier(l.lim)) dire(l.cle, "erreur", "La limite doit être un nombre entier positif, ou vide.");
      else if (l.lim != null && l.lim < l.vendues) dire(l.cle, "erreur", "Déjà " + l.vendues + " vendu(e)s : la limite ne peut pas être plus basse.");
      const ms = msgs[l.cle] || [];
      erreurs += ms.filter(m => m.niveau === "erreur").length;
      $("ba-l-msg-" + l.cle).innerHTML = ms.map(m => '<span class="' + m.niveau + '">' + esc(m.texte) + "</span>").join("");
      const champ = document.querySelector('.ba-l-champ[data-cle="' + l.cle + '"]');
      champ.setAttribute("aria-invalid", String(ms.some(m => m.niveau === "erreur")));
      if (ms.length) champ.setAttribute("aria-describedby", "ba-l-msg-" + l.cle); else champ.removeAttribute("aria-describedby");
      // Restantes et barre de remplissage (vert, orange au-delà de 80 %, rouge complet)
      const lim = entier(l.lim) ? l.lim : null;
      $("ba-l-n-" + l.cle).textContent = l.rest == null ? "Sans limite" : String(l.rest);
      $("ba-l-par-" + l.cle).textContent = l.par;
      const taux = lim ? Math.min(l.vendues / lim, 1) : 0, barre = $("ba-l-b-" + l.cle);
      barre.parentNode.hidden = !lim;
      barre.style.width = (taux * 100).toFixed(1) + "%";
      barre.className = l.rest === 0 || taux >= 1 ? "plein" : taux > .8 ? "haut" : "";
    }
    const nbAtt = Object.values(msgs).flat().filter(m => m.niveau === "attention").length;
    $("ba-l-bilan").innerHTML = (erreurs ? '<li class="erreur">' + (erreurs > 1 ? erreurs + " erreurs à corriger" : "1 erreur à corriger") + " avant d'enregistrer.</li>" : "") +
      (nbAtt ? '<li class="attention">' + (nbAtt > 1 ? nbAtt + " avertissements" : "1 avertissement") + " : enregistrable, mais à vérifier.</li>" : "");
    return erreurs;
  }
  async function enregistrerLimites() {
    const err = $("ba-l-erreur"); err.hidden = true;
    if (controlerLimites()) { err.textContent = "Corrigez les limites en rouge avant d'enregistrer."; err.hidden = false; document.querySelector('.ba-l-champ[aria-invalid="true"]')?.focus(); return; }
    const affiche = cle => document.querySelector('[data-affiche="' + cle + '"]')?.checked;
    const b = billetterie, ecrire = [];
    const pb = {};
    if (valeurLimite("jauge") !== (b.jauge ?? null)) pb.jauge = valeurLimite("jauge");
    if (affiche("jauge") !== !!b.places_restantes_affichees) pb.places_restantes_affichees = affiche("jauge");
    for (const d of cat.dates) if (valeurLimite("d:" + d.id) !== (d.places ?? null)) ecrire.push(["date", d.id, { places: valeurLimite("d:" + d.id) }]);
    // Un seul tarif de chaque nom : la base recopie son quota sur les autres (déclencheur quota_par_nom)
    for (const g of quotasTarifs()) {
      const p = {}, c = g.cle, t = g.rep;
      if (g.ts.some(x => valeurLimite(c) !== (x.quantite_max ?? null))) p.quantite_max = valeurLimite(c);
      if (g.ts.some(x => affiche(c) !== !!x.quantite_restante_affichee)) p.quantite_restante_affichee = affiche(c);
      if (Object.keys(p).length) ecrire.push(["tarif", t.id, p]);
    }
    for (const o of cat.options) if (valeurLimite("o:" + o.id) !== (o.quantite_max ?? null)) ecrire.push(["option", o.id, { quantite_max: valeurLimite("o:" + o.id) }]);
    if (!ecrire.length && !Object.keys(pb).length) { marquer(false); return toast("Aucun changement"); }
    const bouton = $("ba-enregistrer"); bouton.disabled = true;
    try {
      if (Object.keys(pb).length) billetterie = { ...billetterie, ...await bapi.adminEnregistrer(b.id, pb) };
      for (const [type, id, p] of ecrire) cat = await bapi.adminElementEnregistrer(type, b.id, id, p);
      billetterie = await bapi.adminLire(b.id);
      dessinerLimites(); toast("Limites enregistrées");
    } catch (e) {
      cat = await bapi.adminCatalogue(b.id).catch(() => cat);
      dessinerLimites(); const p = $("ba-l-erreur"); p.textContent = erreur(e); p.hidden = false;
    }
  }

  // Cases à cocher des tarifs ou des options d'un élément
  const cases = (nom, legende, elements, coches, aide = "") => elements.length ? '<fieldset class="ba-cases"><legend>' + legende + "</legend>" + (aide ? '<span class="aide">' + aide + "</span>" : "") +
    elements.map(e => '<label class="check"><input type="checkbox" name="' + nom + '" value="' + esc(e.id) + '"' + (coches.includes(e.id) ? " checked" : "") + "> " + esc(e.nom) + "</label>").join("") + "</fieldset>" : "";
  const radios = (nom, legende, choix, val) => '<fieldset class="ba-choix"><legend class="lbl">' + legende + "</legend>" +
    choix.map(([v, l]) => '<label class="check"><input type="radio" name="' + nom + '" value="' + v + '"' + (val === v ? " checked" : "") + "> " + l + "</label>").join("") + "</fieldset>";
  // Icône d'une option : une grille de boutons radio (icônes Lucide de icones.js, affichées en or), plus « Aucune »
  const choixIcone = val => '<fieldset class="ba-icones"><legend class="lbl">Icône <span class="opt">(facultatif, affichée en or devant le nom)</span></legend><div class="ba-icones-grille">' +
    '<label class="ba-icone ba-icone-aucune" title="Aucune"><input type="radio" name="icone" value=""' + (val ? "" : " checked") + '><span>Aucune</span></label>' +
    billetIcones.liste.map(i => '<label class="ba-icone" title="' + esc(i.libelle) + '"><input type="radio" name="icone" value="' + esc(i.nom) + '"' + (val === i.nom ? " checked" : "") +
      ' aria-label="' + esc(i.libelle) + '">' + billetIcones.svg(i.nom, "ic-or") + "</label>").join("") + "</div></fieldset>";
  // Valeur d'un champ number (point décimal : une virgule rendrait le champ vide)
  const enEuros = c => (c == null ? "" : String(c / 100));
  const coches = (f, nom) => [...f.querySelectorAll("input[name=" + nom + "]:checked")].map(c => c.value);

  function ouvrirElement(type, id) {
    const sec = SECTIONS.find(x => x.type === type);
    const x = id ? cat[sec.cle].find(e => e.id === id) : null;
    const d = $("ba-dialog");
    const titres = { formule: ["Nouvelle formule", "Modifier la formule"], date: ["Nouvelle date", "Modifier la date"], tarif: ["Nouveau tarif", "Modifier le tarif"], option: ["Nouvelle option", "Modifier l'option"], question: ["Nouvelle question", "Modifier la question"], code: ["Nouveau code promo", "Modifier le code promo"] };
    let corps = "";
    if (type === "formule") {
      const fo = x || { actif: true };
      corps = champ("nom", "Nom de la formule", fo.nom, 'required maxlength="80" autocomplete="off"') +
        zone("description", 'Texte explicatif <span class="opt">(1 000 caractères)</span>', fo.description, 'maxlength="1000" rows="4"') +
        (cat.dates.length ? cases("date", "Dates couvertes", cat.dates.map(d => ({ id: d.id, nom: d.nom })), fo.date_ids || [],
          "Un billet de cette formule prend une place sur chaque date cochée.") : '<p class="aide">Ajoutez d\'abord les dates de l\'événement pour les rattacher à cette formule.</p>') +
        case_("actif", "Proposée à la vente", fo.actif);
    } else if (type === "date") {
      const da = x || {};
      corps = champ("nom", "Nom de la date", da.nom, 'required maxlength="80" autocomplete="off" aria-describedby="f-nom-aide"', "Par exemple « Vendredi », ou « Samedi + Dimanche ».") +
        '<div class="ba-duo">' + champ("ddebut", "Début (jour et heure)", versLocal(da.debut), 'type="datetime-local" required') +
        champ("dfin", 'Fin <span class="opt">(facultatif)</span>', versLocal(da.fin), 'type="datetime-local"') + "</div>" +
        '<p class="aide">Les places de la date se règlent dans l\'onglet « 3. Jauges et limites ».</p>';
    } else if (type === "tarif") {
      const t = x || { type: "fixe", actif: true, montant_centimes: null, formule_id: cat.formules.length === 1 ? cat.formules[0].id : null };
      corps = champ("nom", "Nom du tarif", t.nom, 'required maxlength="80" autocomplete="off"') +
        (cat.formules.length ? '<div class="field"><label for="f-formule">Formule</label><select id="f-formule" name="formule"><option value="">Aucune</option>' +
          cat.formules.map(fo => '<option value="' + esc(fo.id) + '"' + (t.formule_id === fo.id ? " selected" : "") + ">" + esc(fo.nom) + "</option>").join("") + "</select></div>" : "") +
        zone("description", 'Description <span class="opt">(250 caractères)</span>', t.description, 'maxlength="250" rows="2"') +
        radios("type", "Type de tarif", [["fixe", "Prix fixe"], ["libre", "Prix libre"], ["gratuit", "Gratuit"]], t.type) +
        '<div class="ba-duo">' + champ("montant", "Prix (€)", t.type === "fixe" ? enEuros(t.montant_centimes) : "", 'type="number" min="0" step="0.01" inputmode="decimal"') +
        champ("minimum", 'Minimum (€) <span class="opt">(facultatif)</span>', enEuros(t.minimum_centimes), 'type="number" min="0" step="0.01" inputmode="decimal"') + "</div>" +
        '<p class="aide">Quota et maximum par commande : onglet « 3. Jauges et limites ».</p>' +
        // Places suspendues: nobody knows yet who will get the ticket
        case_("sans_nom", "Ne pas demander nom et prénom", t.sans_nom) +
        '<p class="aide">À l\'achat, ni nom, ni prénom, ni question complémentaire pour ces billets (places suspendues, par exemple).</p>' +
        // Shown instead of the names on the purchase page; empty: the default sentence
        zone("sans_nom_texte", 'Texte à la place des noms <span class="opt">(300 caractères)</span>', t.sans_nom_texte || SANS_NOM_TEXTE, 'maxlength="300" rows="2"') +
        case_("actif", "Proposé à la vente", t.actif);
    } else if (type === "option") {
      const o = x || { type: "fixe", prix_centimes: null, tarif_ids: cat.tarifs.filter(t => t.actif).map(t => t.id) };
      corps = champ("nom", "Nom de l'option", o.nom, 'required maxlength="80" autocomplete="off"') +
        zone("description", 'Description <span class="opt">(250 caractères)</span>', o.description, 'maxlength="250" rows="2"') +
        radios("type", "Type d'option", [["fixe", "Payante"], ["gratuit", "Gratuite"]], o.type) +
        champ("prix", "Prix (€)", o.type === "fixe" ? enEuros(o.prix_centimes) : "", 'type="number" min="0" step="0.01" inputmode="decimal"') +
        case_("obligatoire", "Obligatoire (ajoutée à chaque billet des tarifs cochés)", o.obligatoire) +
        choixIcone(o.icone) +
        cases("tarif", "Proposée avec les tarifs", tarifsNommes(), o.tarif_ids);
    } else if (type === "question") {
      const q = x || { type: "texte_court", obligatoire: true, cible: "participants", tarif_ids: cat.tarifs.filter(t => t.actif).map(t => t.id), option_ids: [] };
      corps = champ("intitule", "Question", q.intitule, 'required maxlength="250" autocomplete="off"') +
        '<div class="field"><label for="f-qtype">Type de réponse</label><select id="f-qtype" name="qtype">' + Object.entries(QUESTIONS).map(([v, l]) => '<option value="' + v + '"' + (q.type === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select></div>" +
        zone("valeurs", 'Choix proposés <span class="opt">(un par ligne)</span>', (q.valeurs || []).join("\n"), 'rows="4"') +
        case_("obligatoire", "Réponse obligatoire", q.obligatoire) +
        // À qui : le payeur (une fois, avec ses coordonnées), les participants (chaque billet, selon tarif et options), ou les deux
        radios("cible", "Posée à", [["payeur", "Au payeur"], ["participants", "Aux participants"], ["tous", "Au payeur et aux participants"]], q.cible || "participants") +
        cases("tarif", "Posée aux participants des tarifs", tarifsNommes(), q.tarif_ids) +
        cases("option", "… et à ceux qui choisissent les options", cat.options, q.option_ids);
    } else {
      const c = x || { reduction_type: "pourcent", tarif_ids: [] };
      corps = champ("code", "Code", c.code, 'required maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="f-code-aide"', "De 1 à 10 lettres ou chiffres, sans espace.") +
        radios("reduction_type", "Réduction", [["pourcent", "En pourcentage"], ["euros", "En euros"]], c.reduction_type) +
        champ("valeur", c.reduction_type === "euros" ? "Montant (€)" : "Pourcentage", c.valeur == null ? "" : c.reduction_type === "euros" ? enEuros(c.valeur) : c.valeur, 'type="number" min="0.01" step="0.01" inputmode="decimal"') +
        '<div class="ba-duo">' + champ("cdebut", 'Valable à partir du <span class="opt">(facultatif)</span>', versLocal(c.debut), 'type="datetime-local"') +
        champ("cfin", 'Jusqu\'au <span class="opt">(facultatif)</span>', versLocal(c.fin), 'type="datetime-local"') + "</div>" +
        champ("utilisations_max", 'Nombre d\'utilisations <span class="opt">(vide : sans limite)</span>', c.utilisations_max, 'type="number" min="1" step="1" inputmode="numeric"') +
        cases("tarif", "Tarifs concernés", tarifsNommes(), c.tarif_ids, "Aucun coché : tous les tarifs.");
    }
    const utilise = x && ((type === "tarif" && x.vendus) || (type === "option" && x.choisies) || (type === "code" && x.utilisations) || (type === "formule" && x.tarifs));
    d.innerHTML = '<form method="dialog" class="ba-form" id="ba-d-form" novalidate><h2 id="ba-d-titre">' + titres[type][x ? 1 : 0] + "</h2>" + corps +
      '<p class="ba-erreur" id="ba-d-erreur" role="alert" hidden></p>' +
      // Boutons : Supprimer à gauche, Annuler puis Enregistrer (bouton principal) en bas à droite
      '<div class="ba-actions">' + (x ? '<button type="button" class="btn btn-danger" id="ba-d-supprimer">Supprimer</button>' : "") +
      '<span class="esp"></span><button type="button" class="btn btn-ghost" id="ba-d-annuler">Annuler</button><button type="submit" class="btn btn-primary">Enregistrer</button></div></form>';
    const f = $("ba-d-form");
    // Champs qui dépendent du type choisi
    const ajuster = () => {
      if (type === "tarif") { f.sans_nom_texte.closest(".field").hidden = !f.sans_nom.checked; const t = f.querySelector("input[name=type]:checked").value; f.montant.closest(".field").hidden = t !== "fixe"; f.minimum.closest(".field").hidden = t !== "libre"; }
      if (type === "option") f.prix.closest(".field").hidden = f.querySelector("input[name=type]:checked").value !== "fixe";
      if (type === "question") {
        f.valeurs.closest(".field").hidden = f.qtype.value !== "liste";
        // Au payeur seulement : ni tarifs ni options
        const payeurSeul = f.querySelector("input[name=cible]:checked").value === "payeur";
        f.querySelectorAll("input[name=tarif], input[name=option]").forEach(c => { c.closest("fieldset").hidden = payeurSeul; });
      }
      if (type === "code") f.querySelector("label[for=f-valeur]").textContent = f.querySelector("input[name=reduction_type]:checked").value === "euros" ? "Montant (€)" : "Pourcentage";
    };
    f.addEventListener("change", ajuster); ajuster();
    $("ba-d-annuler").addEventListener("click", () => d.close());
    const echec = (e, champ) => { const p = $("ba-d-erreur"); p.textContent = typeof e === "string" ? e : erreur(e); p.hidden = false; if (champ) champ.focus(); };
    $("ba-d-supprimer")?.addEventListener("click", async () => {
      if (!window.confirm("Supprimer « " + nomDe(type, x) + " » ?")) return;
      try { cat = await bapi.adminElementSupprimer(type, billetterie.id, x.id); d.close(); dessinerCatalogue(); toast("Supprimé"); } catch (e) { echec(e); }
    });
    if (utilise) $("ba-d-supprimer").title = "Déjà utilisé : la suppression sera refusée.";
    f.addEventListener("submit", async ev => {
      ev.preventDefault();
      $("ba-d-erreur").hidden = true;
      let p;
      if (type === "formule") {
        if (!f.nom.value.trim()) return echec("Le nom est obligatoire.", f.nom);
        p = { nom: f.nom.value, description: f.description.value, actif: f.actif.checked, ...(cat.dates.length ? { date_ids: coches(f, "date") } : {}) };
      } else if (type === "date") {
        if (!f.nom.value.trim()) return echec("Le nom est obligatoire.", f.nom);
        if (!f.ddebut.value) return echec("Indiquez le jour et l'heure de début.", f.ddebut);
        if (f.dfin.value && new Date(f.dfin.value) < new Date(f.ddebut.value)) return echec("La fin doit être après le début.", f.dfin);
        p = { nom: f.nom.value, debut: versIso(f.ddebut.value), fin: versIso(f.dfin.value) };
      } else if (type === "tarif") {
        const t = f.querySelector("input[name=type]:checked").value;
        if (!f.nom.value.trim()) return echec("Le nom est obligatoire.", f.nom);
        if (t === "fixe" && !(versCentimes(f.montant.value) > 0)) return echec("Indiquez le prix (ou choisissez « Gratuit »).", f.montant);
        p = { nom: f.nom.value, description: f.description.value, type: t, montant_centimes: t === "fixe" ? versCentimes(f.montant.value) : 0,
          minimum_centimes: t === "libre" ? versCentimes(f.minimum.value) : null, sans_nom: f.sans_nom.checked,
          sans_nom_texte: f.sans_nom.checked && f.sans_nom_texte.value.trim() !== SANS_NOM_TEXTE ? f.sans_nom_texte.value : null, actif: f.actif.checked, ...(f.formule ? { formule_id: f.formule.value || null } : {}) };
      } else if (type === "option") {
        const t = f.querySelector("input[name=type]:checked").value;
        if (!f.nom.value.trim()) return echec("Le nom est obligatoire.", f.nom);
        if (t === "fixe" && !(versCentimes(f.prix.value) > 0)) return echec("Indiquez le prix (ou choisissez « Gratuite »).", f.prix);
        p = { nom: f.nom.value, description: f.description.value, type: t, prix_centimes: t === "fixe" ? versCentimes(f.prix.value) : 0,
          obligatoire: f.obligatoire.checked, tarif_ids: coches(f, "tarif"),
          icone: f.querySelector("input[name=icone]:checked")?.value || "" };
      } else if (type === "question") {
        if (!f.intitule.value.trim()) return echec("Écrivez la question.", f.intitule);
        const valeurs = f.valeurs.value.split("\n").map(v => v.trim()).filter(Boolean);
        if (f.qtype.value === "liste" && !valeurs.length) return echec("Indiquez au moins un choix.", f.valeurs);
        const cible = f.querySelector("input[name=cible]:checked").value;
        p = { intitule: f.intitule.value, type: f.qtype.value, valeurs: f.qtype.value === "liste" ? valeurs : null, obligatoire: f.obligatoire.checked, cible,
          tarif_ids: cible === "payeur" ? [] : coches(f, "tarif"), option_ids: cible === "payeur" ? [] : coches(f, "option") };
      } else {
        const rt = f.querySelector("input[name=reduction_type]:checked").value;
        const code = f.code.value.trim().toUpperCase();
        if (!/^[A-Z0-9]{1,10}$/.test(code)) return echec("Le code : de 1 à 10 lettres ou chiffres, sans espace ni accent.", f.code);
        const valeur = rt === "euros" ? versCentimes(f.valeur.value) : entierOuVide(f.valeur.value);
        if (!(valeur > 0) || (rt === "pourcent" && (valeur > 100 || !Number.isInteger(valeur)))) return echec(rt === "euros" ? "Indiquez le montant de la réduction." : "Le pourcentage va de 1 à 100.", f.valeur);
        p = { code, reduction_type: rt, valeur, debut: versIso(f.cdebut.value), fin: versIso(f.cfin.value), utilisations_max: entierOuVide(f.utilisations_max.value), tarif_ids: coches(f, "tarif") };
      }
      try { cat = await bapi.adminElementEnregistrer(type, billetterie.id, x?.id, p); d.close(); dessinerCatalogue(); toast("Enregistré"); }
      catch (e) { echec(e); }
    });
    d.showModal();
    f.querySelector("input:not([type=hidden]), select, textarea")?.focus();
  }

  // Participants and their entry (application Entrées): « Entré » column, « Absent » once the control is closed; no export
  async function afficherParticipants(id) {
    const b = billetterie = await bapi.adminLire(id);
    const r = await bapi.adminParticipants(id);
    $("ba-sous-titre").textContent = b.nom;
    document.title = "Participants – " + b.nom;
    const k = r.controle, ferme = k && !k.ouvert;
    const FILTRES = [["tous", "Tous"], ["entres", "Entrés"], ferme ? ["absents", "Absents"] : ["attendus", "Pas encore entrés"], ["annules", "Annulés"]];
    const garde = { tous: () => true, entres: p => !!p.entre_le, absents: p => p.absent, attendus: p => !p.entre_le && !["annule", "rembourse"].includes(p.etat), annules: p => ["annule", "rembourse"].includes(p.etat) };
    const n = f => r.participants.filter(garde[f]).length;
    $("ba-main").innerHTML = entete(b, "participants") +
      (!k ? '<p class="aide ba-g-aide">Le contrôle des entrées n\'a pas encore été ouvert (application Entrées).</p>'
        : ferme ? '<p class="aide ba-g-aide">Contrôle des entrées fermé le ' + esc(dateFmt.format(new Date(k.ferme_le))) + " : les participants qui ne sont pas venus sont marqués « Absent ».</p>"
        : "") +
      '<div class="ba-barre ba-p-barre"><div class="field ba-p-cherche"><label for="ba-p-q">Rechercher</label><input type="search" id="ba-p-q" autocomplete="off" placeholder="Nom, payeur ou n° de commande"></div>' +
      '<div class="field"><label for="ba-p-filtre">Afficher</label><select id="ba-p-filtre">' + FILTRES.map(([v, l]) => '<option value="' + v + '">' + l + " (" + n(v) + ")</option>").join("") + "</select></div></div>" +
      '<p class="ba-p-compte" id="ba-p-compte" role="status"></p>' +
      '<div class="ba-g-cadre" tabindex="0" role="region" aria-label="Participants"><table class="ba-grille ba-participants"><thead><tr><th scope="col">Participant</th><th scope="col">Entré</th><th scope="col">Tarif</th><th scope="col">Commande</th><th scope="col">Billet</th></tr></thead><tbody id="ba-p-corps"></tbody></table></div>';
    const plat = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
    const entree = p => (["annule", "rembourse"].includes(p.etat) ? '<span class="ba-etat archive">Annulé</span>'
      : p.entre_le ? esc(dateFmt.format(new Date(p.entre_le))) + (p.entre_par ? '<span class="ba-meta">par ' + esc(p.entre_par) + "</span>" : "")
      : p.absent ? '<span class="ba-etat ba-absent">Absent</span>' : '<span class="ba-meta">—</span>');
    const dessiner = () => {
      const q = plat($("ba-p-q").value.trim()), f = $("ba-p-filtre").value;
      const l = r.participants.filter(garde[f]).filter(p => !q || [p.prenom + " " + p.nom, p.nom + " " + p.prenom, p.payeur].some(x => plat(x).includes(q)) || String(p.numero) === q);
      $("ba-p-compte").textContent = l.length > 1 ? l.length + " participants" : l.length + " participant";
      $("ba-p-corps").innerHTML = l.length ? l.map(p => '<tr><th scope="row">' + esc(p.prenom + " " + p.nom) + "</th><td>" + entree(p) + "</td><td>" + esc([p.formule, p.tarif].filter(Boolean).join(" · ")) + "</td>" +
        "<td>" + esc(p.numero) + '<span class="ba-meta">' + esc(p.payeur) + "</span></td>" +
        "<td>" + (["valide", "hors_ligne"].includes(p.etat) ? '<button type="button" class="btn btn-ghost ba-pdf" data-pdf="' + esc(p.id) + '" aria-label="' + esc("Billet PDF de " + p.prenom + " " + p.nom) + '">PDF</button>' : '<span class="ba-meta">—</span>') + "</td></tr>").join("")
        : '<tr><td colspan="5">Aucun participant.</td></tr>';
    };
    // Billet PDF A4 du participant, généré à la volée (billet-pdf.js)
    $("ba-p-corps").addEventListener("click", async e => {
      const bt = e.target.closest("[data-pdf]");
      if (!bt || bt.disabled) return;
      bt.disabled = true; bt.textContent = "…";
      try { await window.billetPdf.telecharger(await bapi.adminBillet(bt.dataset.pdf)); }
      catch (err) { toast(erreur(err)); }
      finally { bt.disabled = false; bt.textContent = "PDF"; }
    });
    $("ba-p-q").addEventListener("input", dessiner);
    $("ba-p-filtre").addEventListener("change", dessiner);
    dessiner();
  }

  // Diffuser : lien de la page publique (privé : avec sa clé) à copier, la page dans un nouvel onglet, et son QR code
  // (qrcode-generator.js, chargé à la première demande), téléchargeable en PNG. Seulement une billetterie publique ou privée.
  const chargerQr = () => window.qrcode ? Promise.resolve() : new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = new URL("qrcode-generator.js", location.href).href; s.onload = ok; s.onerror = () => ko(new Error("Impossible de charger le QR code."));
    document.head.appendChild(s);
  });
  async function afficherDiffuser(id) {
    const b = billetterie = await bapi.adminLire(id);
    $("ba-sous-titre").textContent = b.nom;
    document.title = "Diffuser – " + b.nom;
    if (b.etat === "brouillon" || b.etat === "archive") {
      $("ba-main").innerHTML = entete(b, "diffuser") + '<p class="aide ba-g-aide" id="ba-non-diffusee">' + (b.etat === "brouillon" ? "Cette billetterie est un brouillon" : "Cette billetterie est archivée") +
        ' : passez son état à «\u00a0Publique\u00a0» ou «\u00a0Privée\u00a0» (<a href="#b/' + esc(b.id) + '">1. La billetterie</a>) pour la diffuser.</p>';
      return;
    }
    await chargerQr();
    const lien = lienPublic(b), prive = b.etat === "prive";
    const qr = window.qrcode(0, "M"); qr.addData(lien); qr.make();
    const n = qr.getModuleCount(), m = 4, cote = n + 2 * m;
    let d = "";
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) d += "M" + (k + m) + " " + (r + m) + "h1v1h-1z";
    $("ba-main").innerHTML = entete(b, "diffuser") +
      '<div class="ba-form ba-diffuser">' +
      '<fieldset><legend>Lien</legend><div class="field"><label for="ba-lien">Lien ' + (prive ? "privé" : "public") + "</label>" +
        '<div class="ba-diffusion"><input id="ba-lien" readonly value="' + esc(lien) + '"' + (prive ? ' aria-describedby="ba-lien-aide"' : "") + ">" +
        '<button type="button" class="btn btn-ghost" id="ba-copier">' + billetIcones.svg("copy") + "Copier</button>" +
        '<a class="btn btn-ghost" id="ba-voir" target="_blank" rel="noopener" href="' + esc(lien) + '">' + billetIcones.svg("globe") + "Voir la page</a></div>" +
        (prive ? '<span class="aide" id="ba-lien-aide">Billetterie privée : seules les personnes qui ont ce lien la voient.</span>' : "") + "</div></fieldset>" +
      '<fieldset><legend>QR code</legend><div class="ba-qr-zone">' +
        '<svg class="ba-qr" id="ba-qr" viewBox="0 0 ' + cote + " " + cote + '" role="img" aria-label="QR code de la page de l\'événement" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>' +
        '<div><p class="aide">À imprimer sur une affiche ou un flyer, ou à projeter : on le scanne avec l\'appareil photo du téléphone pour ouvrir la page de l\'événement.</p>' +
        '<button type="button" class="btn btn-ghost" id="ba-qr-png">' + billetIcones.svg("download") + "Télécharger le QR code</button></div></div></fieldset>" +
      "</div>";
    $("ba-copier").addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(lien); toast("Lien copié"); } catch { $("ba-lien").select(); }
    });
    // PNG of 1 200 px or more, white margin included, every module the same whole number of pixels
    $("ba-qr-png").addEventListener("click", () => {
      const t = Math.ceil(1200 / cote), c = document.createElement("canvas");
      c.width = c.height = cote * t;
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.fillStyle = "#000";
      for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect((k + m) * t, (r + m) * t, t, t);
      const a = document.createElement("a");
      a.href = c.toDataURL("image/png"); a.download = "qr-code-" + b.slug + ".png";
      document.body.appendChild(a); a.click(); a.remove();
    });
  }

  // The site's address follows the page shown in the frame: #billet, #billet/nouvelle, #billet/<slug>[/catalogue|/limites|/participants|/diffuser]
  function adresseSite() {
    const m = location.hash.match(/^#b\/([^/]+)(\/.*)?$/);
    const b = m && [billetterie, ficheCourante].find(x => x?.id === decodeURIComponent(m[1]));
    const chemin = location.hash === "#nouvelle" ? "nouvelle" : b?.slug ? b.slug + (m[2] || "") : "";
    try { window.parent.billetAdresse?.(chemin); } catch { /* cadre d'un autre site */ }
  }

  async function route() {
    const h = location.hash;
    // Quitter un onglet avec des modifications : confirmation, sinon retour à l'onglet (sans le redessiner)
    if (modifie && h !== hashCourant) {
      if (!window.confirm(QUITTER)) { history.replaceState(null, "", hashCourant || location.pathname + location.search); adresseSite(); return; }
      marquer(false);
    }
    hashCourant = h;
    if (abandonner) { abandonner(); abandonner = null; }
    try {
      // Readable address from the site (#billet/<slug>[/tab]): the event is found by its slug, then shown by its id
      const s = h.match(/^#s\/([^/]+)(\/(?:catalogue|limites|participants|diffuser))?$/);
      if (s) {
        const b = (await bapi.adminListe()).find(x => x.slug === decodeURIComponent(s[1]));
        history.replaceState(null, "", b ? "#b/" + b.id + (s[2] || "") : location.pathname + location.search);
        return route();
      }
      if (h === "#nouvelle") await afficherFiche(null);
      else if (/^#b\/[^/]+\/catalogue$/.test(h)) await afficherCatalogue(decodeURIComponent(h.slice(3, -10)));
      else if (/^#b\/[^/]+\/limites$/.test(h)) await afficherLimites(decodeURIComponent(h.slice(3, -8)));
      else if (/^#b\/[^/]+\/participants$/.test(h)) await afficherParticipants(decodeURIComponent(h.slice(3, -13)));
      else if (/^#b\/[^/]+\/diffuser$/.test(h)) await afficherDiffuser(decodeURIComponent(h.slice(3, -9)));
      else if (h.startsWith("#b/")) await afficherFiche(decodeURIComponent(h.slice(3)));
      else await afficherListe();
      adresseSite();
      window.scrollTo(0, 0);
    } catch (e) {
      message("<h2>Impossible d'ouvrir cette page</h2><p>" + esc(erreur(e)) + '</p><p><a href="#">Revenir à la liste</a></p>');
    }
  }

  async function demarrer() {
    let moi = null;
    try { moi = await bapi.moi(); } catch { /* pas de session */ }
    if (!moi) return message('<h2>Connexion nécessaire</h2><p>Connectez-vous à l\'annuaire, puis revenez sur cette page.</p><p class="ba-actions"><a class="btn btn-primary" href="../#billet" target="_top">Se connecter</a></p>');
    try { droit = await bapi.monDroit(); } catch { droit = null; }
    if (!droit) return message("<h2>Accès réservé</h2><p>Le compte " + esc(moi) + " ne gère pas la billetterie : ce droit est réservé à ses responsables.</p>");
    window.addEventListener("hashchange", route);
    // Boutons de la barre du haut, redessinée à chaque onglet : écoute déléguée
    $("ba-main").addEventListener("click", ev => {
      if (ev.target.closest("#ba-enregistrer")) { if (sauver) sauver(); }
      else if (ev.target.closest("#ba-annuler")) {
        if (location.hash === "#nouvelle") { location.hash = ""; return; }
        marquer(false); route().then(() => toast("Modifications annulées"));
      }
    });
    route();
  }
  demarrer();
})();
