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
      table: o.table_number,
      itemsCount: (o.items || []).reduce((s, i) => s + (i.quantity || 0), 0),
      total: Math.round(o.total * 1000),
      note: o.note || "—",
      time: new Date(o.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
    }));
    if (state.activeView === "admin") { renderAdminKPIs(); renderRecentOrders(); }
  }

  // ---------- Login admin ----------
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
})();
