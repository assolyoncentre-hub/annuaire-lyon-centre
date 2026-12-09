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
    Scanner.arreter(); document.body.classList.remove("en-noir");
    document.getElementById("en-res")?.remove(); setPageInerte(false);
    $("en-sous").textContent = sous;
    $("en-retour").hidden = !retour;
    if (retour) $("en-retour").href = retour;
    $("en-compte").innerHTML = moi && location.hash.startsWith("#e") ? '<button type="button" class="en-deconnexion" id="en-deconnexion">Se déconnecter</button>' : "";
    $("en-deconnexion")?.addEventListener("click", async () => { await bapi.deconnecter(); moi = null; evenements = null; location.hash = ""; });
    $("en-main").innerHTML = html;
    window.scrollTo(0, 0);
    majBandeau();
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
  // The volunteer session kept in the phone, checked with the server (null: left the team)
  async function session() {
    let s = benevole();
    if (!s) return null;
    try {
      const r = await delai(bapi.entreesBenevole(s.jeton));
      if (!r) { HL.effacer(); localStorage.removeItem(CLE_BENEVOLE); return false; }
      s = { ...s, ...r }; localStorage.setItem(CLE_BENEVOLE, JSON.stringify(s));
    } catch { /* offline: we keep what the phone knows */ }
    return s;
  }
  function horsEquipe() {
    HL.effacer();
    localStorage.removeItem(CLE_BENEVOLE);
    Scanner.arreter();
    ecran('<section class="en-carte"><h1 class="en-h1">Vous ne faites plus partie de l\'équipe</h1><p>Le contrôle des entrées est fermé, ou l\'organisateur vous a retiré de l\'équipe.</p>' +
      '<p class="ba-actions"><a class="btn btn-primary" href="#rejoindre">Rejoindre avec un code</a></p></section>', { retour: "#" });
  }
  // Errors of a volunteer call: out of the team, or no network
  function erreurBenevole(e) {
    if (/plus partie de l.équipe/.test(String(e?.message))) return horsEquipe();
    erreur("Pas de réseau : rien n'a été noté. Réessayez dans un instant.");
  }
  const aujourdhui = () => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", timeZone: TZ }).format(new Date());
  const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);

  // ——— Offline mode: the ticket list stays in the phone, passages wait there to be sent ———
  // Automatic when a call fails (no network, or no answer within 4 s), or forced with a button when the network is slow.
  const estReseau = e => e instanceof TypeError || !!e?.reseau;
  const delai = (promesse, ms = 4000) => Promise.race([promesse, new Promise((_, ko) => setTimeout(() => ko({ reseau: true }), ms))]);
  const sha256 = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join("");
  const plat = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "o").replace(/æ/g, "a");
  const HL = {
    coupe: false, // the last call found no network
    envoi: false,
    cle: k => "entrees:" + k + ":" + (benevole()?.billetterie?.id || ""),
    lire(k, defaut) { try { return JSON.parse(localStorage.getItem(this.cle(k))) ?? defaut; } catch { return defaut; } },
    ecrire(k, v) { try { localStorage.setItem(this.cle(k), JSON.stringify(v)); } catch { /* storage full */ } },
    liste() { return this.lire("liste", null); },
    file() { return this.lire("file", { passages: [], annulations: [] }); },
    force() { return this.lire("force", false); },
    deconnecte() { return this.force() || this.coupe; },
    aEnvoyer() { const f = this.file(); return f.passages.length + f.annulations.length; },
    // Leaving the team: the phone forgets the list
    effacer() { for (const k of ["liste", "file", "force", "mes"]) localStorage.removeItem(this.cle(k)); },
    billet(id) { return this.liste()?.billets.find(b => b.id === id) || null; },
    // A ticket entered or cancelled: the local list follows
    marquer(id, entre, par = null) {
      const L = this.liste(), b = L?.billets.find(x => x.id === id);
      if (!b) return;
      Object.assign(b, entre ? { entre_le: entre, entre_par: par } : { entre_le: null, entre_par: null });
      this.ecrire("liste", L);
    },
    // Decides like billet_entrees_passer, from the list in the phone, and keeps the passage to send it later
    async decider(p, s) {
      const L = this.liste();
      if (!L) return null;
      const mode = "qr" in p ? "scan" : "code" in p ? "code" : "recherche";
      const cle = mode === "scan" ? await sha256(String(p.qr).trim()) : mode === "code" ? await sha256(String(p.code).replace(/[^0-9A-Za-z]/g, "").toUpperCase()) : null;
      const b = L.billets.find(x => (mode === "scan" ? x.h === cle : mode === "code" ? x.c === cle : x.id === p.participant));
      const jour = jourParis(Date.now()), le = new Date().toISOString();
      let res, rai = null, deja = null;
      if (!b) [res, rai] = ["rouge", "inconnu"];
      else if (["annule", "rembourse"].includes(b.etat)) [res, rai] = ["rouge", "annule"];
      else if (b.etat === "en_attente") [res, rai] = ["rouge", "non_paye"];
      else if (b.entre_le) { [res, rai] = [p.laisser ? "laisse" : "orange", "deja_entre"]; deja = { le: b.entre_le, par: b.entre_par }; }
      else if (b.periodes?.length && !b.periodes.some(([a, z]) => jour >= a && jour <= z)) [res, rai] = ["rouge", "autre_jour"];
      else { res = "vert"; Object.assign(b, { entre_le: le, entre_par: s.benevole.prenom }); }
      this.ecrire("liste", L);
      const f = this.file();
      f.passages.push({ id: p.id, participant: b?.id || null, mode, le, resultat: res, raison: rai, prenom: b?.prenom || null, nom: b?.nom || null, options: (b?.options || []).map(o => o.nom) });
      this.ecrire("file", f);
      return { id: p.id, resultat: res, raison: rai, le, billet: b, deja, hors_ligne: true };
    },
    // Sends what waits, then refreshes the list (every minute, or when asked)
    async synchroniser({ liste = false } = {}) {
      const s = benevole();
      if (!s || this.force() || this.envoi) return;
      this.envoi = true;
      try {
        const f = this.file();
        if (f.passages.length || f.annulations.length) {
          await delai(bapi.entreesEnvoyer(s.jeton, { passages: f.passages.map(({ id, participant, mode, le, resultat, raison }) => ({ id, participant, mode, le, resultat, raison })), annulations: f.annulations }), 15000);
          const reste = this.file(), envoyes = new Set(f.passages.map(x => x.id)), annules = new Set(f.annulations);
          this.ecrire("file", { passages: reste.passages.filter(x => !envoyes.has(x.id)), annulations: reste.annulations.filter(x => !annules.has(x)) });
          mesEntrees = null;
        }
        const L = this.liste();
        if (liste || !L || Date.now() - Date.parse(L.maj) > 60000) {
          const n = await delai(bapi.entreesListe(s.jeton), 15000);
          // What is still waiting stays applied to the new list
          for (const x of this.file().passages) { const b = n.billets.find(y => y.id === x.participant); if (b && ["vert", "laisse"].includes(x.resultat) && !b.entre_le) Object.assign(b, { entre_le: x.le, entre_par: s.benevole.prenom }); }
          this.ecrire("liste", n);
        }
        if (!mesEntrees) { mesEntrees = await delai(bapi.entreesMesEntrees(s.jeton)); this.ecrire("mes", mesEntrees); }
        this.coupe = false;
      } catch (e) {
        if (estReseau(e)) this.coupe = true;
        else if (/plus partie de l.équipe/.test(String(e?.message))) { this.effacer(); if (/^#(pret|scanner|chercher|mes-entrees)/.test(location.hash)) horsEquipe(); }
      } finally { this.envoi = false; majBandeau(); }
    },
  };
  // Banner under the top bar: offline, entries waiting to be sent
  function majBandeau() {
    const el = $("en-bandeau");
    if (!el) return;
    const n = benevole() ? HL.aEnvoyer() : 0, off = benevole() && /^#(pret|scanner|chercher|mes-entrees)/.test(location.hash) && HL.deconnecte();
    el.hidden = !off && !n;
    el.textContent = (HL.force() ? "Mode déconnecté" : off ? "Déconnecté" : "Envoi en cours") + (n ? " · " + n + (n > 1 ? " entrées à envoyer" : " entrée à envoyer") : "");
    const c = $("en-compteur"); if (c) c.outerHTML = pastille();
  }
  setInterval(() => HL.synchroniser(), 15000);
  addEventListener("online", () => HL.synchroniser());

  async function pret() {
    const s = await session();
    if (s === null) { location.hash = "rejoindre"; return; }
    if (s === false) return horsEquipe();
    const b = s.billetterie;
    ecran('<section class="en-pret"><p class="en-lab">Bonjour ' + esc(s.benevole.prenom) + '</p><h1 class="en-h1">Prêt à scanner</h1>' +
      '<div class="en-ligne en-on"><div><b>' + esc(b.nom) + "</b><small>" + esc(dates(b)) + "</small></div></div>" +
      '<div class="en-ligne" id="en-liste-etat"></div>' +
      '<div class="en-ligne"><div><b>Aujourd\'hui : ' + esc(aujourdhui()) + "</b><small>Un billet d'un autre jour sera refusé.</small></div></div>" +
      '<p class="ba-actions"><button type="button" class="btn btn-ghost" id="en-mode"></button></p>' +
      '<p class="ba-actions"><button type="button" class="btn btn-ghost" id="en-quitter">Quitter l\'équipe</button><a class="btn btn-primary" href="#scanner" id="en-ouvrir-scanner">Ouvrir le scanner</a></p></section>', { sous: b.nom });
    const etatListe = () => {
      const L = HL.liste(), el = $("en-liste-etat");
      if (!el) return;
      el.innerHTML = L ? '<div><b>Liste des billets téléchargée</b><small>à ' + esc(heureFmt.format(new Date(L.maj)).replace(":", " h ")) + " · " + L.billets.length + (L.billets.length > 1 ? " billets" : " billet") +
        (HL.force() ? " · pas de mise à jour en mode déconnecté" : " · mise à jour chaque minute") + '</small></div><span class="en-tag g">Prêt déconnecté</span>'
        : "<div><b>Téléchargement de la liste des billets…</b><small>Il faut du réseau une première fois.</small></div>";
      $("en-mode").textContent = HL.force() ? "Repasser en ligne" : "Passer en mode déconnecté";
    };
    etatListe();
    HL.synchroniser({ liste: true }).then(etatListe);
    $("en-mode").addEventListener("click", async () => {
      const off = !HL.force();
      HL.ecrire("force", off);
      if (off) info("Mode déconnecté : les entrées partiront quand vous repasserez en ligne");
      else { HL.coupe = false; await HL.synchroniser({ liste: true }); info(HL.coupe ? "Toujours pas de réseau" : "De nouveau en ligne"); }
      etatListe(); majBandeau();
    });
    $("en-ouvrir-scanner").addEventListener("click", () => Retour.preparer());
    $("en-quitter").addEventListener("click", () => {
      if (!confirm("Quitter l'équipe sur ce téléphone ? Il faudra le code pour revenir.")) return;
      HL.effacer(); localStorage.removeItem(CLE_BENEVOLE); location.hash = "";
    });
  }

  // ——— Camera: BarcodeDetector where the browser has it, jsQR otherwise (Safari on iPhone) ———
  const Scanner = {
    flux: null, piste: null, actif: false, dernier: { texte: "", t: 0 }, verrou: null,
    async demarrer(video, onLu) {
      this.arreter();
      this.actif = true;
      this.flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
      if (!this.actif) { this.arreter(); return; }
      this.piste = this.flux.getVideoTracks()[0];
      video.srcObject = this.flux;
      await video.play().catch(() => {});
      try { this.verrou = await navigator.wakeLock?.request("screen"); } catch { /* not allowed */ }
      let lire;
      if ("BarcodeDetector" in window && (await window.BarcodeDetector.getSupportedFormats().catch(() => [])).includes("qr_code")) {
        const d = new window.BarcodeDetector({ formats: ["qr_code"] });
        lire = async () => (await d.detect(video))[0]?.rawValue;
      } else {
        await chargerJsqr();
        const toile = document.createElement("canvas"), ctx = toile.getContext("2d", { willReadFrequently: true });
        lire = async () => {
          const w = video.videoWidth, h = video.videoHeight;
          if (!w) return null;
          const k = Math.min(1, 720 / Math.max(w, h));
          toile.width = Math.round(w * k); toile.height = Math.round(h * k);
          ctx.drawImage(video, 0, 0, toile.width, toile.height);
          return window.jsQR(ctx.getImageData(0, 0, toile.width, toile.height).data, toile.width, toile.height, { inversionAttempts: "dontInvert" })?.data;
        };
      }
      const tour = async () => {
        if (!this.actif) return;
        if (!this.pause && video.readyState >= 2) {
          try {
            const texte = await lire();
            // The same QR stays in front of the camera: read once
            if (texte && (texte !== this.dernier.texte || Date.now() - this.dernier.t > 3000)) { this.dernier = { texte, t: Date.now() }; onLu(texte); }
            else if (texte) this.dernier.t = Date.now();
          } catch { /* frame not ready */ }
        }
        setTimeout(tour, 120);
      };
      tour();
    },
    lampe() { return !!this.piste?.getCapabilities?.().torch; },
    async allumer(on) { await this.piste.applyConstraints({ advanced: [{ torch: on }] }); },
    arreter() {
      this.actif = false; this.pause = false;
      this.flux?.getTracks().forEach(t => t.stop());
      this.flux = null; this.piste = null;
      this.verrou?.release?.().catch(() => {}); this.verrou = null;
    },
  };
  let jsqrPromesse = null;
  const chargerJsqr = () => jsqrPromesse ||= new Promise((ok, ko) => {
    const sc = document.createElement("script");
    sc.src = document.querySelector("script[data-jsqr]").dataset.jsqr;
    sc.onload = ok; sc.onerror = () => { jsqrPromesse = null; ko(new Error("Lecteur de QR indisponible.")); };
    document.head.append(sc);
  });

  // Sound and vibration of a result (sound prepared on the click that opens the scanner)
  const Retour = {
    audio: null,
    preparer() { try { this.audio ||= new (window.AudioContext || window.webkitAudioContext)(); this.audio.resume?.(); } catch { /* no sound */ } },
    jouer(type) {
      navigator.vibrate?.(type === "vert" ? 80 : type === "rouge" ? [250, 80, 250] : [60, 60, 60]);
      if (!this.audio) return;
      const o = this.audio.createOscillator(), g = this.audio.createGain(), t0 = this.audio.currentTime;
      o.frequency.value = type === "vert" ? 880 : type === "rouge" ? 220 : 520;
      g.gain.setValueAtTime(0.15, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + (type === "rouge" ? 0.45 : 0.18));
      o.connect(g).connect(this.audio.destination); o.start(t0); o.stop(t0 + 0.5);
    },
  };

  let mesEntrees = null; // { entrees, passages } of this phone, refreshed after each scan
  const nouvelId = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
  // Entries of this phone: those the server knows, plus those still waiting in the phone
  function compte() {
    const base = mesEntrees || HL.lire("mes", null), f = HL.file();
    if (!base && !f.passages.length) return null;
    return (base?.entrees || 0) + f.passages.filter(x => x.resultat === "vert").length - f.annulations.filter(id => base?.passages.some(x => x.id === id && x.resultat === "vert")).length;
  }
  const pastille = () => { const n = compte(); return n == null ? "" : '<span class="pill" id="en-compteur">Vous : ' + n + (n > 1 ? " entrées" : " entrée") + "</span>"; };

  async function scanner() {
    const s = await session();
    if (s === null) { location.hash = "rejoindre"; return; }
    if (s === false) return horsEquipe();
    ecran('<section class="en-scan" aria-label="Scanner">' +
      '<div class="en-scan-tete"><span>' + esc(majuscule(aujourdhui())) + "</span>" + pastille() + "</div>" +
      '<div class="en-camera"><video id="en-video" playsinline muted aria-label="Image de la caméra"></video><div class="en-cadre" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
      '<p class="en-camera-msg" id="en-camera-msg">Ouverture de la caméra…</p></div>' +
      '<nav class="en-scan-bas" aria-label="Actions"><a href="#chercher">Rechercher un nom</a><button type="button" id="en-lampe" hidden aria-pressed="false">Lampe</button><a href="#mes-entrees">Mes entrées</a></nav></section>',
      { sous: s.billetterie.nom, retour: "#pret" });
    document.body.classList.add("en-noir");
    window.__entreesLu = texte => passer({ qr: texte }); // also used by the tests (no camera there)
    try {
      await Scanner.demarrer($("en-video"), texte => passer({ qr: texte }));
      $("en-camera-msg").textContent = "Placez le QR du billet dans le cadre.";
      if (Scanner.lampe()) {
        const l = $("en-lampe"); l.hidden = false;
        l.addEventListener("click", async () => { const on = l.getAttribute("aria-pressed") !== "true"; try { await Scanner.allumer(on); l.setAttribute("aria-pressed", String(on)); } catch { /* ignored */ } });
      }
    } catch (e) {
      const m = $("en-camera-msg");
      if (m) m.textContent = e?.name === "NotAllowedError" ? "La caméra n'est pas autorisée : autorisez-la dans les réglages du navigateur, ou recherchez le nom du participant."
        : "Caméra indisponible : recherchez le nom du participant, ou tapez le code du billet.";
    }
    majBandeau();
    if (!mesEntrees && !HL.deconnecte()) bapi.entreesMesEntrees(s.jeton).then(r => { mesEntrees = r; const c = $("en-compteur"); if (c) c.outerHTML = pastille(); else document.querySelector(".en-scan-tete")?.insertAdjacentHTML("beforeend", pastille()); }).catch(() => {});
  }

  // A scan (qr), a typed short code (code) or a ticket chosen in the search (participant): the server decides
  let enCours = false;
  async function passer(p) {
    const s = benevole();
    if (!s || enCours) return;
    enCours = true; Scanner.pause = true;
    const id = nouvelId();
    try {
      let r = null;
      if (!HL.deconnecte()) {
        try {
          r = await delai(bapi.entreesPasser(s.jeton, { id, ...p }));
          HL.coupe = false;
          if (r.billet && r.resultat === "vert") HL.marquer(r.billet.id, r.le, s.benevole.prenom);
        } catch (e) { if (!estReseau(e)) throw e; HL.coupe = true; }
      }
      if (!r) r = await HL.decider({ id, ...p }, s);
      if (!r) { Scanner.pause = false; majBandeau(); return erreur("Pas de réseau, et la liste des billets n'est pas encore dans ce téléphone : cherchez le nom plus tard."); }
      resultat(r, p);
      if (r.hors_ligne) majBandeau();
      else bapi.entreesMesEntrees(s.jeton).then(m => { mesEntrees = m; HL.ecrire("mes", m); const c = $("en-compteur"); if (c) c.outerHTML = pastille(); }).catch(() => {});
    } catch (e) { Scanner.pause = false; erreurBenevole(e); }
    finally { enCours = false; }
  }
  // Cancels an entry of mine: still waiting in the phone, sent at once, or kept to be sent
  async function annulerEntree(id, participant) {
    const s = benevole(), f = HL.file(), i = f.passages.findIndex(x => x.id === id);
    if (i >= 0) {
      const [x] = f.passages.splice(i, 1);
      HL.ecrire("file", f);
      if (x.resultat === "vert") HL.marquer(x.participant, null);
      majBandeau();
      return;
    }
    if (!HL.deconnecte()) {
      try { await delai(bapi.entreesAnnuler(s.jeton, id)); if (participant) HL.marquer(participant, null); mesEntrees = null; return; }
      catch (e) { if (!estReseau(e)) throw e; HL.coupe = true; }
    }
    f.annulations.push(id); HL.ecrire("file", f);
    if (participant) HL.marquer(participant, null);
    majBandeau();
  }

  const RAISONS = {
    inconnu: ["Billet inconnu", "Ce QR n'est pas un billet de la paroisse. Cherchez le nom du participant."],
    autre_evenement: ["Autre événement", ""],
    annule: ["Billet annulé", "Ce billet a été annulé ou remboursé. Orientez la personne vers l'accueil."],
    non_paye: ["Paiement non terminé", "La commande n'a pas été payée. Orientez la personne vers l'accueil."],
    autre_jour: ["Pas pour aujourd'hui", ""],
  };
  const jourHeure = d => { const x = new Date(d); return (jourParis(x) === jourParis(Date.now()) ? "aujourd'hui" : new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: TZ }).format(x)) + " à " + heureFmt.format(x).replace(":", " h "); };
  const options = b => b.options.length ? '<div class="en-or">' + b.options.map(o => (o.icone && window.billetIcones ? billetIcones.svg(o.icone) : "") + "<span>" + esc(o.nom) + "</span>").join("") + "</div>" : "";

  function resultat(r, p) {
    const b = r.billet, type = r.resultat === "laisse" ? "vert" : r.resultat;
    const cls = { vert: "ok", orange: "warn", rouge: "ko" }[type];
    const icone = { vert: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', orange: '<path d="M12 6v8"/><circle cx="12" cy="18.5" r=".6" fill="#fff"/>', rouge: '<path d="M6 6l12 12M18 6L6 18"/>' }[type];
    let titre, texte = "", boutons;
    const formule = b ? [b.formule, b.tarif].filter(Boolean).join(" · ") : "";
    if (r.resultat === "vert" || r.resultat === "laisse") {
      titre = r.resultat === "vert" ? "Valide" : "Entrée notée";
      texte = (r.resultat === "vert" ? "Entrée notée à " : "Laissé entrer à ") + heureFmt.format(new Date(r.le)).replace(":", " h ") + (r.resultat === "vert" ? " · remettre le badge" : "");
      boutons = '<button type="button" class="btn en-annuler" id="en-annuler">Annuler cette entrée</button><button type="button" class="btn en-suivant" id="en-suivant">Scanner le suivant</button>';
    } else if (r.resultat === "orange") {
      titre = "Déjà entré";
      texte = r.deja?.le ? "<b>Entré " + esc(jourHeure(r.deja.le)) + "</b>" + (r.deja.par ? "<br>validé par " + esc(r.deja.par) : "") : "";
      boutons = '<button type="button" class="btn en-annuler" id="en-laisser">Laisser entrer quand même</button><button type="button" class="btn en-suivant" id="en-suivant">Refuser et scanner le suivant</button>';
    } else {
      const [t, x] = RAISONS[r.raison] || RAISONS.inconnu;
      titre = t;
      texte = r.raison === "autre_evenement" ? "Billet pour « " + esc(r.autre_evenement || "un autre événement") + " », pas pour cet événement."
        : r.raison === "autre_jour" ? "Billet <b>" + esc(b?.formule || b?.tarif || "") + "</b>" + (b?.jours?.length ? "<br>Valable : " + esc(b.jours.join(", ")) : "") : esc(x);
      boutons = '<button type="button" class="btn en-suivant" id="en-suivant">Scanner le suivant</button>';
    }
    const html = '<div class="en-res ' + cls + '" id="en-res" role="alertdialog" aria-modal="true" aria-labelledby="en-res-titre" aria-describedby="en-res-texte">' +
      '<div class="en-res-ic"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icone + "</svg></div>" +
      '<p class="en-res-titre" id="en-res-titre">' + esc(titre) + "</p>" +
      (b ? '<p class="en-res-nom">' + esc(b.prenom + " " + b.nom) + "</p>" + (formule ? '<p class="en-res-meta">' + esc(formule) + "</p>" : "") : "") +
      (type === "vert" && b ? options(b) : "") +
      '<p class="en-res-meta" id="en-res-texte">' + texte + "</p>" +
      '<div class="en-res-boutons">' + boutons + "</div></div>";
    document.getElementById("en-res")?.remove();
    document.body.insertAdjacentHTML("beforeend", html);
    setPageInerte(true);
    Retour.jouer(type);
    const fermer = () => {
      document.getElementById("en-res")?.remove(); setPageInerte(false);
      if (location.hash !== "#scanner") location.hash = "scanner"; else Scanner.pause = false;
    };
    $("en-suivant").addEventListener("click", fermer);
    $("en-suivant").focus();
    $("en-laisser")?.addEventListener("click", async () => {
      document.getElementById("en-res")?.remove(); setPageInerte(false);
      await passer({ participant: b.id, laisser: true });
    });
    // « Annuler cette entrée » stays a few seconds, then « Mes entrées » takes over
    const annuler = $("en-annuler");
    if (annuler) {
      setTimeout(() => { if (annuler.isConnected) annuler.hidden = true; }, 10000);
      annuler.addEventListener("click", async () => {
        try { await annulerEntree(r.id, b?.id); info("Entrée annulée"); fermer(); }
        catch (e) { erreurBenevole(e); }
      });
    }
  }
  function setPageInerte(on) { for (const el of [document.querySelector(".en-barre"), $("en-main")]) el.inert = on; }

  // Forgotten ticket: search by name, payer, order number or short code, then let in by hand
  async function chercher() {
    const s = await session();
    if (s === null) { location.hash = "rejoindre"; return; }
    if (s === false) return horsEquipe();
    ecran('<h1 class="en-h1">Rechercher</h1><div class="field"><label for="en-q">Nom, n° de commande ou code du billet</label><input id="en-q" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></div>' +
      '<ul class="en-liste" id="en-resultats" aria-live="polite"></ul><p class="en-aide" id="en-q-aide">Recherche aussi par nom du payeur.</p>' +
      '<div class="en-bas" id="en-bas" hidden><button type="button" class="btn btn-primary" id="en-faire-entrer"></button></div>', { sous: s.billetterie.nom, retour: "#scanner" });
    let choisi = null, n = 0;
    const q = $("en-q"), liste = $("en-resultats");
    q.focus();
    const dessiner = billets => {
      choisi = null; $("en-bas").hidden = true;
      liste.innerHTML = billets.map(b => {
        const etat = ["annule", "rembourse"].includes(b.etat) ? '<span class="en-tag k">Annulé</span>' : b.entre_le ? '<span class="en-tag n">Entré ' + esc(heureFmt.format(new Date(b.entre_le)).replace(":", " h ")) + "</span>" : '<span class="en-tag g">Faire entrer</span>';
        return '<li><button type="button" class="en-ligne en-choix" data-id="' + esc(b.id) + '"' + (["annule", "rembourse"].includes(b.etat) ? " disabled" : "") + '><div><b>' + esc(b.prenom + " " + b.nom) + "</b><small>" +
          esc([[b.formule, b.tarif].filter(Boolean).join(" · "), "cde " + b.numero, b.payeur !== b.prenom + " " + b.nom ? "payée par " + b.payeur : ""].filter(Boolean).join(" · ")) + "</small></div>" + etat + "</button></li>";
      }).join("");
      $("en-q-aide").textContent = q.value.trim().length < 2 ? "Recherche aussi par nom du payeur." : billets.length ? "" : "Aucun billet ne correspond.";
      liste.querySelectorAll(".en-choix").forEach(bt => bt.addEventListener("click", () => {
        liste.querySelectorAll(".en-choix").forEach(x => x.classList.toggle("en-on", x === bt));
        choisi = billets.find(b => b.id === bt.dataset.id);
        $("en-faire-entrer").textContent = (choisi.entre_le ? "Vérifier " : "Faire entrer ") + choisi.prenom + " " + choisi.nom;
        $("en-bas").hidden = false;
      }));
    };
    let attente;
    q.addEventListener("input", () => {
      clearTimeout(attente);
      attente = setTimeout(async () => {
        const k = ++n, texte = q.value.trim();
        if (texte.length < 2) return dessiner([]);
        let r = null;
        if (!HL.deconnecte()) {
          try { r = await delai(bapi.entreesChercher(s.jeton, texte)); }
          catch (e) { if (!estReseau(e)) return erreurBenevole(e); HL.coupe = true; majBandeau(); }
        }
        if (!r) r = chercherDansLaListe(texte);
        if (k === n) dessiner(r);
      }, 250);
    });
    $("en-faire-entrer").addEventListener("click", () => { if (choisi) passer({ participant: choisi.id }); });
  }

  // Same search as billet_entrees_chercher, in the list kept in the phone
  function chercherDansLaListe(texte) {
    const q = plat(texte.trim()), chiffres = q.replace(/\D/g, "");
    return (HL.liste()?.billets || []).filter(b => b.etat !== "en_attente" && ([b.prenom + " " + b.nom, b.nom + " " + b.prenom, b.payeur].some(n => plat(n).includes(q)) || (chiffres && String(b.numero) === chiffres)))
      .sort((a, b) => (a.nom + " " + a.prenom).localeCompare(b.nom + " " + b.prenom)).slice(0, 30);
  }

  // What I let in (only mine); a touch cancels an entry
  async function entreesDuTelephone() {
    const s = await session();
    if (s === null) { location.hash = "rejoindre"; return; }
    if (s === false) return horsEquipe();
    if (!HL.deconnecte()) {
      try { mesEntrees = await delai(bapi.entreesMesEntrees(s.jeton)); HL.ecrire("mes", mesEntrees); }
      catch (e) { if (!estReseau(e)) return erreurBenevole(e); HL.coupe = true; }
    }
    // Waiting in the phone first, then what the server knows
    const f = HL.file(), base = mesEntrees || HL.lire("mes", { entrees: 0, passages: [] });
    const lignes = [...f.passages.map(x => ({ ...x, attente: true })).reverse(), ...base.passages.map(x => ({ ...x, annule: x.annule || f.annulations.includes(x.id) }))]
      .filter(x => ["vert", "laisse"].includes(x.resultat));
    const total = compte() || 0;
    ecran('<h1 class="en-h1">Mes entrées</h1><p><span class="en-kpi">' + total + "</span> " + (total > 1 ? "billets validés" : "billet validé") + " par vous</p>" +
      (lignes.length ? '<ul class="en-liste en-fil">' + lignes.map(x => "<li><button type=\"button\" class=\"en-ligne en-entree\" data-id=\"" + esc(x.id) + '"' + (x.annule ? " disabled" : "") + "><div><b>" + esc((x.prenom || "") + " " + (x.nom || "")) + "</b><small>" +
        esc([heureFmt.format(new Date(x.le)).replace(":", " h "), x.resultat === "laisse" ? "" : x.mode === "recherche" ? "à la main" : x.mode === "code" ? "code tapé" : "", x.resultat === "laisse" ? "laissé entrer (orange)" : "", x.attente ? "à envoyer" : "", ...x.options].filter(Boolean).join(" · ")) +
        "</small></div>" + (x.annule ? '<span class="en-tag n">Annulée</span>' : "") + "</button></li>").join("") + "</ul><p class=\"en-aide\">Touchez une entrée pour l'annuler en cas d'erreur.</p>"
        : '<p class="en-aide">Aucune entrée validée pour l\'instant.</p>') +
      '<p class="ba-actions"><a class="btn btn-primary" href="#scanner">Retour au scanner</a></p>', { sous: s.billetterie.nom, retour: "#scanner" });
    document.querySelectorAll(".en-entree:not([disabled])").forEach(bt => bt.addEventListener("click", async () => {
      const x = lignes.find(y => y.id === bt.dataset.id);
      if (!confirm("Annuler l'entrée de " + x.prenom + " " + x.nom + " ? Son billet pourra de nouveau être scanné.")) return;
      try { await annulerEntree(x.id, x.participant); info("Entrée annulée"); entreesDuTelephone(); } catch (e) { erreurBenevole(e); }
    }));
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
      if (h === "scanner") return await scanner();
      if (h === "chercher") return await chercher();
      if (h === "mes-entrees") return await entreesDuTelephone();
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
  // Installable app that opens without network (published site only, not from a file)
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(() => {});
  addEventListener("hashchange", route);
  bapi.onAuth(email => {
    if (email === moi) return;
    moi = email; evenements = null;
    if (email && !location.hash.startsWith("#e")) location.hash = "evenements";
  });
  route();
})();
