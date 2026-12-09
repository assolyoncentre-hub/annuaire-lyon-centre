// [module billet] Application « Entrées » : contrôle des entrées (…/entrees/).
// Two doors: the organiser signs in with Google (admins of an event, chosen in the back-office) and prepares the team;
// volunteers join with the team code and their first name, without an account (their token stays in the phone).
// Addresses: # (home), #rejoindre (?code=… prefills the code), #pret (volunteer), #evenements, #e/<id> (team of an event).
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bapi = window.__billetApi || window.makeBilletApi();
  const TZ = "Europe/Paris";
  const jourFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
  const courtFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: TZ });
  const heureFmt = new Intl.DateTimeFormat("fr-FR", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  const CLE_BENEVOLE = "entrees:benevole";
  const q = new URLSearchParams(location.search);
  let moi = null, evenements = null, minuterie = null;

  // ——— Messages ———
  function info(msg) {
    const t = $("en-info");
    t.textContent = msg; t.classList.add("on");
    clearTimeout(info.t); info.t = setTimeout(() => t.classList.remove("on"), 2600);
  }
  // Error toast (top of the screen): closes with its × button or by itself after 6 s, paused while hovered or focused
  function erreur(e) {
    const msg = typeof e === "string" ? e : String(e?.message || e || "Une erreur est survenue.");
    let t = $("bt-toast");
    if (!t) {
      document.body.insertAdjacentHTML("beforeend", '<div class="bt-toast" id="bt-toast" role="alert" hidden><p id="bt-erreur"></p>' +
        '<button type="button" class="bt-toast-fermer" aria-label="Fermer">×</button></div>');
      t = $("bt-toast");
      const partir = () => { clearTimeout(erreur.t); erreur.t = setTimeout(() => { t.hidden = true; }, 6000); };
      const pause = () => clearTimeout(erreur.t);
      t.querySelector("button").addEventListener("click", () => { pause(); t.hidden = true; });
      t.addEventListener("mouseenter", pause); t.addEventListener("focusin", pause);
      t.addEventListener("mouseleave", () => { if (!t.hidden && !t.contains(document.activeElement)) partir(); });
      t.addEventListener("focusout", ev => { if (!t.hidden && !t.contains(ev.relatedTarget)) partir(); });
      erreur.partir = partir;
    }
    $("bt-erreur").textContent = msg;
    t.hidden = false;
    erreur.partir();
  }
  document.addEventListener("input", e => e.target.removeAttribute?.("aria-invalid"));

  // ——— Mise en page ———
  function ecran(html, { sous = "", retour = null } = {}) {
    clearInterval(minuterie); minuterie = null;
    $("en-sous").textContent = sous;
    $("en-retour").hidden = !retour;
    if (retour) $("en-retour").href = retour;
    $("en-compte").innerHTML = moi && location.hash.startsWith("#e") ? '<button type="button" class="en-deconnexion" id="en-deconnexion">Se déconnecter</button>' : "";
    $("en-deconnexion")?.addEventListener("click", async () => { await bapi.deconnecter(); moi = null; evenements = null; location.hash = ""; });
    $("en-main").innerHTML = html;
    window.scrollTo(0, 0);
  }
  const dates = b => {
    if (!b.debut) return "";
    const d = new Date(b.debut), f = b.fin ? new Date(b.fin) : null;
    if (!f || courtFmt.format(d) === courtFmt.format(f)) return jourFmt.format(d) + " à " + heureFmt.format(d);
    return "du " + courtFmt.format(d) + " au " + courtFmt.format(f);
  };
  // Where the event stands today: "en_cours", "a_venir" or "passe" (whole days, Paris time)
  const jourParis = d => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(d));
  function moment(b) {
    if (!b.debut) return "en_cours";
    const a = jourParis(Date.now());
    return a < jourParis(b.debut) ? "a_venir" : a > jourParis(b.fin || b.debut) ? "passe" : "en_cours";
  }
  const ETIQUETTE = { en_cours: ["En cours", "g"], a_venir: ["À venir", "n"], passe: ["Terminé", "n"] };
  const depuis = d => {
    const m = Math.round((Date.now() - Date.parse(d)) / 6e4);
    return m < 1 ? "à l'instant" : m < 60 ? "il y a " + m + " min" : "à " + heureFmt.format(new Date(d));
  };
  function qrSvg(texte, titre) {
    const qr = window.qrcode(0, "M");
    qr.addData(texte); qr.make();
    const n = qr.getModuleCount(), m = 4;
    let d = "";
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) d += "M" + (k + m) + " " + (r + m) + "h1v1h-1z";
    return '<svg class="en-qr" viewBox="0 0 ' + (n + 2 * m) + " " + (n + 2 * m) + '" role="img" aria-label="' + esc(titre) + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }
  const lienEquipe = code => location.origin + location.pathname + "?code=" + code + "#rejoindre";

  // ——— Accueil ———
  function accueil() {
    ecran('<section class="en-accueil"><p class="en-lab">Contrôle des entrées</p><h1 class="en-h1">Espace organisateur</h1>' +
      "<p>Suivez les entrées en direct et préparez l'équipe des bénévoles.</p>" +
      '<div id="en-google" class="en-google"></div>' +
      '<p class="en-aide">Réservé aux administrateurs des événements, choisis dans les paramètres de la billetterie.</p></section>' +
      '<p class="en-benevole"><a href="#rejoindre">Je suis bénévole, j\'ai un code</a></p>');
    bapi.googleButton($("en-google"), msg => erreur("Connexion impossible : " + msg)).catch(e => erreur(e));
  }

  // ——— Bénévole ———
  const benevole = () => { try { return JSON.parse(localStorage.getItem(CLE_BENEVOLE) || "null"); } catch { return null; } };
  function rejoindre() {
    ecran('<form class="en-carte en-form" id="en-rejoindre" novalidate><p class="en-lab">Contrôle des entrées</p><h1 class="en-h1">Rejoindre l\'équipe</h1>' +
      '<div class="field"><label for="en-code">Code d\'équipe</label><input id="en-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required value="' + esc(q.get("code") || "") + '"></div>' +
      '<div class="field"><label for="en-prenom">Votre prénom</label><input id="en-prenom" name="prenom" autocomplete="given-name" maxlength="40" required aria-describedby="en-prenom-aide">' +
      '<span class="aide" id="en-prenom-aide">Votre prénom est noté à chaque entrée que vous validez.</span></div>' +
      '<p class="ba-actions"><button type="submit" class="btn btn-primary" id="en-commencer">Commencer</button></p></form>', { retour: "#" });
    const f = $("en-rejoindre");
    (q.get("code") ? f.prenom : f.code).focus();
    f.addEventListener("submit", async ev => {
      ev.preventDefault();
      const code = f.code.value.replace(/\s/g, ""), prenom = f.prenom.value.trim();
      if (!/^\d{6}$/.test(code)) { f.code.setAttribute("aria-invalid", "true"); f.code.focus(); return erreur("Le code d'équipe a 6 chiffres."); }
      if (!prenom) { f.prenom.setAttribute("aria-invalid", "true"); f.prenom.focus(); return erreur("Indiquez votre prénom."); }
      $("en-commencer").disabled = true;
      try {
        const r = await bapi.entreesRejoindre(code, prenom);
        if (r?.erreur) { f.code.setAttribute("aria-invalid", "true"); return erreur(r.erreur); }
        localStorage.setItem(CLE_BENEVOLE, JSON.stringify(r));
        history.replaceState(null, "", location.pathname + "#pret");
        route();
      } catch (e) { erreur("Le serveur ne répond pas : vérifiez le réseau et réessayez."); }
      finally { if ($("en-commencer")) $("en-commencer").disabled = false; }
    });
  }
  async function pret() {
    let s = benevole();
    if (!s) { location.hash = "rejoindre"; return; }
    try {
      const r = await bapi.entreesBenevole(s.jeton);
      if (!r) {
        localStorage.removeItem(CLE_BENEVOLE);
        ecran('<section class="en-carte"><h1 class="en-h1">Vous ne faites plus partie de l\'équipe</h1><p>Le contrôle des entrées est fermé, ou l\'organisateur vous a retiré de l\'équipe.</p>' +
          '<p class="ba-actions"><a class="btn btn-primary" href="#rejoindre">Rejoindre avec un code</a></p></section>', { retour: "#" });
        return;
      }
      s = { ...s, ...r }; localStorage.setItem(CLE_BENEVOLE, JSON.stringify(s));
    } catch { /* offline: we keep what the phone knows */ }
    const b = s.billetterie;
    ecran('<section class="en-pret"><p class="en-lab">Bonjour ' + esc(s.benevole.prenom) + '</p><h1 class="en-h1">Prêt à scanner</h1>' +
      '<div class="en-ligne en-on"><div><b>' + esc(b.nom) + "</b><small>" + esc(dates(b)) + "</small></div></div>" +
      '<p class="en-aide">Le scanner arrive dans la prochaine version de l\'application.</p>' +
      '<p class="ba-actions"><button type="button" class="btn btn-ghost" id="en-quitter">Quitter l\'équipe</button></p></section>', { sous: b.nom });
    $("en-quitter").addEventListener("click", () => {
      if (!confirm("Quitter l'équipe sur ce téléphone ? Il faudra le code pour revenir.")) return;
      localStorage.removeItem(CLE_BENEVOLE); location.hash = "";
    });
  }

  // ——— Organisateur ———
  async function mesEvenements() {
    evenements = (await bapi.entreesMoi())?.evenements || [];
    if (!evenements.length) {
      ecran('<section class="en-carte"><h1 class="en-h1">Accès réservé</h1><p>L\'adresse <b>' + esc(moi) + "</b> n'est administrateur d'aucun événement. " +
        "Demandez au gestionnaire de la billetterie de l'ajouter dans les paramètres de l'événement.</p></section>");
      $("en-compte").innerHTML = '<button type="button" class="en-deconnexion" id="en-deconnexion">Se déconnecter</button>';
      $("en-deconnexion").addEventListener("click", async () => { await bapi.deconnecter(); moi = null; location.hash = ""; });
      return;
    }
    const rang = { en_cours: 0, a_venir: 1, passe: 2 };
    const liste = [...evenements].sort((a, b) => rang[moment(a)] - rang[moment(b)] || (moment(a) === "passe" ? -1 : 1) * ((Date.parse(a.debut) || 0) - (Date.parse(b.debut) || 0)));
    ecran('<h1 class="en-h1">Mes événements</h1><ul class="en-liste" id="en-evenements">' + liste.map(b => {
      const [lib, c] = ETIQUETTE[moment(b)];
      return '<li><a class="en-ligne' + (moment(b) === "en_cours" ? " en-on" : "") + '" href="#e/' + esc(b.id) + '"><div><b>' + esc(b.nom) + "</b><small>" +
        esc([dates(b), b.billets + (b.billets > 1 ? " billets" : " billet")].filter(Boolean).join(" · ")) + '</small></div><span class="en-tag ' + c + '">' + lib + "</span></a></li>";
    }).join("") + '</ul><p class="en-aide">Connecté avec ' + esc(moi) + ". Les événements dont vous êtes administrateur.</p>");
    $("en-compte").innerHTML = '<button type="button" class="en-deconnexion" id="en-deconnexion">Se déconnecter</button>';
    $("en-deconnexion").addEventListener("click", async () => { await bapi.deconnecter(); moi = null; location.hash = ""; });
  }

  async function evenement(id) {
    if (!evenements) evenements = (await bapi.entreesMoi())?.evenements || [];
    const b = evenements.find(x => x.id === id);
    if (!b) { ecran('<section class="en-carte"><h1 class="en-h1">Événement introuvable</h1><p>Vous n\'êtes pas administrateur de cet événement.</p></section>', { retour: "#evenements" }); return; }
    let eq = await bapi.entreesEquipe(id);
    const dessiner = () => {
      const k = eq.controle;
      const actifs = eq.benevoles.filter(v => !v.retire_le), retires = eq.benevoles.filter(v => v.retire_le);
      ecran('<h1 class="en-h1">Équipe d\'accueil</h1>' +
        (!k?.ouvert ? '<section class="en-carte"><p>' + (k ? "Le contrôle des entrées est fermé." : "Le contrôle des entrées n'est pas encore ouvert.") +
          " En l'ouvrant, vous obtenez un code d'équipe, un lien et un QR à partager avec les bénévoles. Le code marche de la veille du premier jour au lendemain du dernier.</p>" +
          '<p class="ba-actions"><button type="button" class="btn btn-primary" id="en-ouvrir">Ouvrir le contrôle des entrées</button></p></section>'
        : '<section class="en-carte en-code-carte">' + qrSvg(lienEquipe(k.code), "QR code pour rejoindre l'équipe") +
          '<p class="en-lab">Code d\'équipe</p><p class="en-code" id="en-code-equipe">' + esc(k.code.slice(0, 3) + " " + k.code.slice(3)) + "</p>" +
          '<p class="en-aide">Les bénévoles scannent ce QR, ou ouvrent le lien, puis donnent leur prénom.' +
          (moment(b) === "a_venir" ? " Le code marchera à partir de la veille de l'événement." : "") + "</p>" +
          '<p class="ba-actions"><button type="button" class="btn btn-ghost" id="en-changer">Changer le code</button><button type="button" class="btn btn-primary" id="en-copier">Copier le lien</button></p></section>') +
        '<h2 id="en-benevoles-titre">Bénévoles' + (actifs.length ? " (" + actifs.length + ")" : "") + "</h2>" +
        (eq.benevoles.length ? '<ul class="en-liste" aria-labelledby="en-benevoles-titre">' + actifs.concat(retires).map(v => '<li class="en-ligne' + (v.retire_le ? " en-retire" : "") + '"><div><b>' + esc(v.prenom) + "</b><small>" +
          (v.retire_le ? "Retiré de l'équipe" : "Vu " + depuis(v.vu_le)) + "</small></div>" +
          (v.retire_le ? "" : '<button type="button" class="btn btn-danger en-retirer" data-id="' + esc(v.id) + '" aria-label="' + esc("Retirer " + v.prenom + " de l'équipe") + '">Retirer</button>') + "</li>").join("") + "</ul>"
          : '<p class="en-aide">Personne n\'a encore rejoint l\'équipe.</p>'), { sous: b.nom, retour: "#evenements" });
      const faire = (bouton, action) => bouton?.addEventListener("click", async () => {
        bouton.disabled = true;
        try { eq = await action(); dessiner(); } catch (e) { erreur(e); bouton.disabled = false; }
      });
      faire($("en-ouvrir"), () => bapi.entreesOuvrir(id));
      $("en-changer") && $("en-changer").addEventListener("click", async () => {
        if (!confirm("Changer le code ? Les bénévoles déjà dans l'équipe continuent ; l'ancien code et l'ancien lien ne permettront plus de la rejoindre.")) return;
        try { eq = await bapi.entreesNouveauCode(id); dessiner(); info("Nouveau code : " + eq.controle.code); } catch (e) { erreur(e); }
      });
      $("en-copier")?.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(lienEquipe(k.code)); info("Lien copié"); } catch { erreur("Copie impossible : " + lienEquipe(k.code)); }
      });
      document.querySelectorAll(".en-retirer").forEach(bt => bt.addEventListener("click", async () => {
        const v = eq.benevoles.find(x => x.id === bt.dataset.id);
        if (!confirm("Retirer " + v.prenom + " de l'équipe ? Son téléphone ne pourra plus faire entrer personne.")) return;
        try { eq = await bapi.entreesRetirer(id, v.id); dessiner(); info(v.prenom + " a été retiré de l'équipe"); } catch (e) { erreur(e); }
      }));
      // The team list refreshes by itself (new volunteers, last seen)
      minuterie = setInterval(async () => {
        if (document.hidden || document.activeElement?.closest?.("#en-main button")) return;
        try { const n = await bapi.entreesEquipe(id); if (JSON.stringify(n) !== JSON.stringify(eq)) { eq = n; dessiner(); } } catch { /* next time */ }
      }, 20000);
    };
    dessiner();
  }

  // ——— Navigation ———
  async function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    try {
      if (h === "rejoindre") return rejoindre();
      if (h === "pret") return await pret();
      if (!h && q.get("code") && !benevole()) return rejoindre();
      if (!h && benevole()) return await pret();
      if (h === "evenements" || h.startsWith("e/")) {
        if (!moi) moi = await bapi.entreesSession();
        if (!moi) { location.hash = ""; return; }
        return h === "evenements" ? await mesEvenements() : await evenement(h.slice(2));
      }
      if (!moi) moi = await bapi.entreesSession();
      if (moi) { location.hash = "evenements"; return; }
      accueil();
    } catch (e) {
      ecran('<p class="bt-etat">Le serveur ne répond pas. Vérifiez le réseau et réessayez.</p>');
      erreur(e);
    }
  }
  addEventListener("hashchange", route);
  bapi.onAuth(email => {
    if (email === moi) return;
    moi = email; evenements = null;
    if (email && !location.hash.startsWith("#e")) location.hash = "evenements";
  });
  route();
})();
