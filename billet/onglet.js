// [module billet] Onglet « Billetterie » de l'annuaire (#billet, droit billet_mon_droit) : le back-office
// (billet/admin.html) dans un cadre, qui reprend la session de l'annuaire (même site). Le cadre occupe la hauteur de la
// fenêtre sous le bandeau ; le back-office défile à l'intérieur, ses fenêtres (dialog) restent ainsi à l'écran.
// Appelé par route() (app.js) quand l'onglet s'affiche.
(() => {
  const cadre = document.getElementById("billet-cadre");
  const ajuster = () => {
    if (document.getElementById("billet-view").hidden) return;
    const haut = cadre.getBoundingClientRect().top + window.scrollY;
    cadre.style.height = Math.max(480, window.innerHeight - haut) + "px";
  };
  window.billetOnglet = () => {
    // Adresse avec la version du site (data-src) : le cadre ne garde pas une ancienne version en cache après une mise en prod
    if (!cadre.getAttribute("src")) cadre.src = cadre.dataset.src || "billet/admin.html";
    ajuster();
  };
  addEventListener("resize", ajuster);
  // Onglet déjà affiché avant le chargement de ce fichier (route() a pu passer avant lui)
  if (!document.getElementById("billet-view").hidden) window.billetOnglet();
})();
