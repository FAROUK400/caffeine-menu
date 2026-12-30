/* Patch Supabase: menu partagé, login admin, commandes. À charger APRÈS le script principal. */
(() => {
  const U = SUPABASE_URL, K = SUPABASE_PUBLISHABLE_KEY;
  let token = null;
  try { token = localStorage.getItem("sb_token"); } catch (e) {}

  const rest = (path, method = "GET", body, prefer, auth) => fetch(`${U}/rest/v1/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json", apikey: K,
      Authorization: "Bearer " + (auth && token ? token : K),
      ...(prefer ? { Prefer: prefer } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });

  const toRow = (i) => ({
    id: i.id, category: i.category, name: i.name, franco_label: i.francoLabel || "",
    descr: i.desc || "", price: Number(i.price), visual_type: i.visualType || "coffee",
    available: i.available !== false, photo_url: i.photoUrl || "", popular_score: i.popularScore || 0
  });
  const fromRow = (r) => ({
    id: r.id, category: r.category, name: r.name, francoLabel: r.franco_label, desc: r.descr,
    price: r.price, visualType: r.visual_type, available: r.available,
    photoUrl: r.photo_url || "", popularScore: r.popular_score || 0
  });

  // Prix en millimes -> "3,700 DT"
  window.formatPriceDT = (p) =>
    Number(p / 1000 || 0).toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " DT";

  async function guarded(r) {
    if (r.status === 401 || r.status === 403) { adminLogout(); showToast("Session expirée, reconnectez-vous."); return false; }
    if (!r.ok) { console.error(await r.text()); showToast("Erreur Supabase, réessayez."); return false; }
    return true;
  }

  async function loadMenu() {
    try {
      const r = await rest("menu_items?select=*&order=category,name");
      if (!r.ok) return;
      const rows = await r.json();
      if (rows.length) {
        state.items = rows.map(fromRow);
        renderMenuView();
        if (state.activeView === "admin") renderAdminDashboard();
      }
    } catch (e) { console.warn(e); }
  }

  async function loadOrders() {
    if (!token) return;
    const r = await rest("orders?select=*&order=created_at.desc&limit=50", "GET", null, null, true);
    if (!(await guarded(r))) return;
    state.orders = (await r.json()).map((o) => ({
      id: "CMD-" + String(o.id).slice(0, 4).toUpperCase(),
      dbId: o.id,
      table: o.table_number,
      items: Array.isArray(o.items) ? o.items : [],
      itemsCount: (o.items || []).reduce((s, i) => s + Number(i.quantity || i.qty || 1), 0),
      total: Math.round(o.total * 1000),
      note: o.note || "—",
      time: new Date(o.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
    }));
    if (state.activeView === "admin") { renderAdminKPIs(); renderRecentOrders(); }
  }

   window.renderRecentOrders = () => {
    const el = document.getElementById("recentOrdersList");
    if (!state.orders.length) { el.innerHTML = "<p>Aucune commande.</p>"; return; }
    el.innerHTML = state.orders.map((o) => {
      const details = (o.items || []).map((item) => {
        const qty = Number(item.quantity || item.qty || 1);
        const name = escapeHtml(item.name || "Article");
        const price = Number(item.unit_price_millimes ?? item.price ?? 0);
        return `<div>${qty} × ${name} — ${formatPriceDT(price * qty)}</div>`;
      }).join("");
      return `
      <div class="admin-item-row">
        <div style="flex:1;min-width:0">
          <strong>${escapeHtml(o.id)}</strong> • <strong>${escapeHtml(o.table)}</strong> (${escapeHtml(o.time)})
          <div style="margin-top:6px">${details || `${o.itemsCount} article(s) — détails indisponibles`}</div>
          <div>Note : ${escapeHtml(o.note)}</div>
        </div>
        <strong>${formatPriceDT(o.total)}</strong>
        <button class="btn-sm danger" onclick="fasakhCommande('${o.dbId}')">🗑 Fasakh</button>
      </div>`;
    }).join("");
  };

  window.fasakhCommande = async (id) => {
    if (!confirm("Tfasakh el commande?")) return;
    const r = await rest(`orders?id=eq.${encodeURIComponent(id)}`, "DELETE", null, "return=representation", true);
    if (!(await guarded(r))) return;
    if (!(await r.json()).length) { showToast("Ma tfaskhetch (thabbet fel policy)."); return; }
    loadOrders();
  }; // ---------- Login admin ----------
  function gate() {
    const v = document.getElementById("adminView");
    if (!v) return;
    let box = document.getElementById("adminLogin");
    if (!box) {
      box = document.createElement("div");
      box.id = "adminLogin"; box.className = "dash-panel"; box.style.cssText = "max-width:380px;margin:24px auto";
      box.innerHTML = `<div class="dash-panel-title">Connexion Admin</div>
        <div class="form-group"><label class="form-label">Email</label><input id="admEmail" class="form-input" type="email" autocomplete="username"></div>
        <div class="form-group"><label class="form-label">Mot de passe</label><input id="admPass" class="form-input" type="password" autocomplete="current-password"></div>
        <button class="btn-gold-solid" style="width:100%;justify-content:center;padding:10px" onclick="adminLogin()">Se connecter</button>`;
      v.prepend(box);
      const bar = document.createElement("div");
      bar.id = "adminBar"; bar.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px";
      bar.innerHTML = `<button class="btn-sm" onclick="importInitialMenu()">Importer le menu d'origine vers Supabase</button>
        <button class="btn-sm danger" onclick="adminLogout()">Déconnexion</button>`;
      box.after(bar);
    }
    box.classList.toggle("hidden", !!token);
    [...v.children].forEach((c) => { if (c !== box) c.classList.toggle("hidden", !token); });
  }

  window.adminLogin = async () => {
    const r = await fetch(`${U}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: K },
      body: JSON.stringify({ email: document.getElementById("admEmail").value.trim(), password: document.getElementById("admPass").value })
    });
    if (!r.ok) { showToast("Email ou mot de passe incorrect."); return; }
    token = (await r.json()).access_token;
    try { localStorage.setItem("sb_token", token); } catch (e) {}
    gate(); renderAdminDashboard(); loadOrders();
  };
  window.adminLogout = () => {
    token = null;
    try { localStorage.removeItem("sb_token"); } catch (e) {}
    gate();
  };
  window.importInitialMenu = async () => {
    const r = await rest("menu_items?on_conflict=id", "POST", INITIAL_MENU_ITEMS.map(toRow), "resolution=merge-duplicates,return=minimal", true);
    if (await guarded(r)) { showToast("Menu importé."); loadMenu(); }
  };

  const _switch = window.switchView;
  window.switchView = (v) => { _switch(v); if (v === "admin") { gate(); loadOrders(); } };

  // ---------- CRUD menu ----------
  async function saveItem(item) {
    const r = await rest("menu_items?on_conflict=id", "POST", [toRow(item)], "resolution=merge-duplicates,return=minimal", true);
    return guarded(r);
  }

  window.handleSaveItem = async (event) => {
    event.preventDefault();
    const $ = (id) => document.getElementById(id);
    const editId = $("editItemId").value;
    const base = editId ? state.items.find((i) => i.id === editId) || {} : { id: `item-${Date.now()}`, popularScore: 5 };
    const item = {
      ...base,
      name: $("itemNameInput").value.trim(), category: $("itemCategorySelect").value,
      price: Number($("itemPriceInput").value || 0), francoLabel: $("itemFrancoInput").value.trim(),
      desc: $("itemDescInput").value.trim(), visualType: $("itemVisualTypeSelect").value,
      available: $("itemAvailableSelect").value === "true",
      photoUrl: $("itemPhotoUrlInput").value.trim() || base.photoUrl || ""
    };
    if (!item.name || !(await saveItem(item))) return;
    const idx = state.items.findIndex((i) => i.id === item.id);
    if (idx >= 0) state.items[idx] = item; else state.items.unshift(item);
    persistItems(); cancelEditItem(); renderAdminDashboard();
    showToast(`Enregistré : ${item.name}`);
  };

  window.toggleItemAvailability = async (id) => {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const updated = { ...item, available: item.available === false };
    if (!(await saveItem(updated))) return;
    Object.assign(item, updated);
    persistItems(); renderAdminDashboard();
  };

  window.deleteItem = async (id) => {
    const item = state.items.find((i) => i.id === id);
    if (!item || !confirm(`Supprimer « ${item.name} » ?`)) return;
    if (!(await guarded(await rest(`menu_items?id=eq.${encodeURIComponent(id)}`, "DELETE", null, "return=minimal", true)))) return;
    state.items = state.items.filter((i) => i.id !== id);
    state.cart = state.cart.filter((c) => c.id !== id);
    persistItems(); persistCart(); updateCartUI(); renderAdminDashboard();
  };

  // ---------- Commande client (sans lecture, compatible RLS) ----------
  window.submitTableOrder = async () => {
    const { count, total } = getCartTotals();
    if (!count) { showToast("Ajoutez au moins un article avant de commander."); return; }
    const table = (document.getElementById("orderTableInput").value || state.settings.defaultTable || "Table").trim();
    const note = (document.getElementById("orderNoteInput").value || "").trim();
    try {
      const r = await rest("orders", "POST", {
        table_number: table, note, status: "new", total: Number((total / 1000).toFixed(3)),
        items: state.cart.map((i) => ({ id: i.id, name: i.name, quantity: i.qty, unit_price_millimes: Number(i.price) }))
      }, "return=minimal");
      if (!r.ok) { console.error(await r.text()); showToast("Échec de l'envoi. Réessayez."); return; }
      state.cart = []; persistCart(); updateCartUI(); renderCartDrawerItems();
      document.getElementById("orderNoteInput").value = "";
      closeCartDrawer();
      showToast(`Commande envoyée (${table}) • Total: ${formatPriceDT(total)}`);
    } catch (e) { showToast("Connexion impossible. Vérifiez Internet."); }
  };

  window.addEventListener("DOMContentLoaded", () => {
    state.orders = [];
    const lbl = document.querySelector('label[for="itemPriceInput"]');
    if (lbl) lbl.textContent = "Prix (millimes, ex: 3700)";
    const st = document.createElement("style");
    st.textContent = "@media(max-width:640px){.topbar-inner::after{display:none!important}.reference-header .mode-switch{display:flex!important}}";
    document.head.appendChild(st);
    gate();
    loadMenu();
    if (location.hash === "#admin") switchView("admin");
    setInterval(() => { if (token && state.activeView === "admin") loadOrders(); }, 15000);
  });

  // ================= DESIGN V3 (style maquette) =================
  const V3_CSS = `
body{background:radial-gradient(circle at 50% -10%,#3a2a1b 0,#17110c 55%)!important}
.featured-banner{border-radius:18px!important;border:1px solid rgba(231,196,119,.55)!important;background:linear-gradient(90deg,rgba(36,26,19,.97),rgba(36,26,19,.8)),#2a2019!important}
.featured-title{font-size:1.05rem!important}
.featured-cta-row .btn-gold-solid{display:none!important}
.featured-visual-stage{border:0!important;background:none!important}
.featured-visual-stage img{width:100%;height:100%;object-fit:cover;border-radius:14px}
.cat-pill.active{color:#e7c477!important;border-bottom:2px solid #e7c477!important}
.products-grid{gap:12px!important}
.product-card.v3{display:flex!important;flex-direction:column;padding:10px!important;gap:6px!important;background:linear-gradient(160deg,rgba(58,43,30,.95),rgba(32,24,18,.97))!important;border:1px solid rgba(212,175,55,.22)!important;border-radius:16px!important;box-shadow:0 8px 20px rgba(0,0,0,.35)!important}
.v3-img{position:relative;height:clamp(105px,30vw,150px);border-radius:12px;overflow:hidden;cursor:pointer;background:radial-gradient(circle at 50% 60%,rgba(212,175,55,.18),transparent 70%)}
.v3-img .product-photo-img{width:100%;height:100%;object-fit:cover;padding:0}
.v3-name{font-size:.9rem;font-weight:700;color:#f7f1e8;line-height:1.2;margin-top:4px}
.v3-price{font-size:.78rem;font-weight:700;color:#e7c477}
.v3-desc{font-size:.66rem;color:#bfae98;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
.v3-actions{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:auto;padding-top:6px}
.v3-add{color:#e7c477;font-size:.68rem;font-weight:700;padding:4px 0;background:none;border:0}
.v3-add:disabled{opacity:.4}
.v3-ar{display:inline-flex;align-items:center;gap:4px;font-size:.62rem;font-weight:700;color:#e7c477;border:1px solid rgba(212,175,55,.5);background:rgba(212,175,55,.08);border-radius:10px;padding:5px 8px;white-space:nowrap}
@media(max-width:700px){
.topbar .reference-header .reference-admin,.topbar .reference-header .reference-cart{display:none!important}
.reference-header{grid-template-columns:44px 1fr 44px!important}
.reference-icon-btn{font-size:26px!important}
.hero-heading-row>.search-row{display:none!important;position:static!important;transform:none!important;width:100%!important}
body.search-open .hero-heading-row{height:auto!important;margin-bottom:8px!important}
body.search-open .hero-heading-row>.search-row{display:block!important}
body.search-open .search-input{width:100%!important;height:40px!important;border-radius:20px!important;color:#f7f1e8!important;padding:0 36px 0 38px!important}
body.search-open .search-input::placeholder{color:#988671!important}
}`;
  const v3style = document.createElement("style");
  v3style.textContent = V3_CSS;
  document.head.appendChild(v3style);

  const CUBE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>';
  window.renderProductCard = (item) => {
    const ok = item.available !== false;
    return `<article class="product-card v3 ${ok ? "" : "unavailable"}">
      <div class="v3-img" onclick="open3DViewer('${item.id}','AR')">${ok ? "" : '<span class="soldout-pill">Épuisé</span>'}${getCulinaryMedia(item, false)}</div>
      <h3 class="v3-name">${escapeHtml(item.name)}</h3>
      <div class="v3-price">${formatPriceDT(item.price)}</div>
      <p class="v3-desc">${escapeHtml(item.desc || "")}</p>
      <div class="v3-actions">
        <button class="v3-add" ${ok ? "" : "disabled"} onclick="addToCart('${item.id}')">Ajouter au panier</button>
        <button class="v3-ar" onclick="open3DViewer('${item.id}','AR')">${CUBE} 3D / AR</button>
      </div></article>`;
  };

  window.addEventListener("DOMContentLoaded", () => {
    const sb = document.querySelector(".reference-icon-btn");
    if (sb) sb.onclick = () => {
      document.body.classList.toggle("search-open");
      const i = document.getElementById("searchInput");
      if (i && document.body.classList.contains("search-open")) i.focus();
    };
    const ar = document.querySelector(".featured-cta-row .btn-ar-outline span");
    if (ar) ar.textContent = "◈ Voir en 3D / AR";
  });
})();
