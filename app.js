// pf_users
[
  { id: "u1", name: "Esteban", email: "a@a.com", passHash: "..." }
]

// pf_session
{ userId: "u1" }

// pf_categories
[
  { id: "c1", userId: "u1", name: "Salario" },
  { id: "c2", userId: "u1", name: "Transporte" }
]

// pf_transactions
[
  {
    id: "t1",
    userId: "u1",
    type: "income",          // income | expense
    amount: 2500000,
    categoryId: "c1",
    date: "2026-02-10",
    note: "Pago nómina"
  }
]

/* =========================
   Utils Storage
========================= */
const KEYS = {
  users: "pf_users",
  session: "pf_session",
  categories: "pf_categories",
  transactions: "pf_transactions",
};

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}
function uid(prefix="id") {
  return `${prefix}_${crypto.randomUUID()}`;
}
function money(n) {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(n || 0);
}
async function sha256(text) {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2,"0")).join("");
}

/* =========================
   Estado
========================= */
let currentUserId = null;
let filters = { from: "", to: "", categoryId: "", type: "" };

/* =========================
   DOM
========================= */
const authView = document.querySelector("#authView");
const appView = document.querySelector("#appView");
const btnLogout = document.querySelector("#btnLogout");

const loginForm = document.querySelector("#loginForm");
const loginEmail = document.querySelector("#loginEmail");
const loginPass = document.querySelector("#loginPass");
const loginMsg = document.querySelector("#loginMsg");

const registerForm = document.querySelector("#registerForm");
const regName = document.querySelector("#regName");
const regEmail = document.querySelector("#regEmail");
const regPass = document.querySelector("#regPass");
const regMsg = document.querySelector("#regMsg");

const sumIncome = document.querySelector("#sumIncome");
const sumExpense = document.querySelector("#sumExpense");
const sumBalance = document.querySelector("#sumBalance");

const catForm = document.querySelector("#catForm");
const catName = document.querySelector("#catName");
const catList = document.querySelector("#catList");

const filterForm = document.querySelector("#filterForm");
const fFrom = document.querySelector("#fFrom");
const fTo = document.querySelector("#fTo");
const fCategory = document.querySelector("#fCategory");
const fType = document.querySelector("#fType");

const txForm = document.querySelector("#txForm");
const txId = document.querySelector("#txId");
const txType = document.querySelector("#txType");
const txAmount = document.querySelector("#txAmount");
const txCategory = document.querySelector("#txCategory");
const txDate = document.querySelector("#txDate");
const txNote = document.querySelector("#txNote");
const txMsg = document.querySelector("#txMsg");
const btnResetForm = document.querySelector("#btnResetForm");

const txTable = document.querySelector("#txTable");

/* =========================
   Auth
========================= */
function getUsers() { return load(KEYS.users, []); }
function setUsers(users) { save(KEYS.users, users); }

function getSession() { return load(KEYS.session, null); }
function setSession(sess) { save(KEYS.session, sess); }
function clearSession() { localStorage.removeItem(KEYS.session); }

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginMsg.textContent = "";

  const email = loginEmail.value.trim().toLowerCase();
  const pass = loginPass.value;
  const users = getUsers();
  const user = users.find(u => u.email === email);
  if (!user) return (loginMsg.textContent = "Usuario no existe");

  const hash = await sha256(pass);
  if (hash !== user.passHash) return (loginMsg.textContent = "Contraseña incorrecta");

  setSession({ userId: user.id });
  boot();
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  regMsg.textContent = "";

  const name = regName.value.trim();
  const email = regEmail.value.trim().toLowerCase();
  const pass = regPass.value;

  const users = getUsers();
  if (users.some(u => u.email === email)) return (regMsg.textContent = "Ese email ya está registrado");

  const user = { id: uid("u"), name, email, passHash: await sha256(pass) };
  users.push(user);
  setUsers(users);

  // Defaults: categorías base
  ensureDefaultCategories(user.id);

  setSession({ userId: user.id });
  boot();
});

btnLogout.addEventListener("click", () => {
  clearSession();
  currentUserId = null;
  render();
});

/* =========================
   Categorías
========================= */
function getCategories() { return load(KEYS.categories, []); }
function setCategories(cats) { save(KEYS.categories, cats); }

function ensureDefaultCategories(userId) {
  const cats = getCategories();
  const hasAny = cats.some(c => c.userId === userId);
  if (hasAny) return;

  const defaults = ["Salario", "Mercado", "Transporte", "Servicios", "Entretenimiento"].map(name => ({
    id: uid("c"),
    userId,
    name
  }));
  setCategories([...cats, ...defaults]);
}

catForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = catName.value.trim();
  if (!name) return;

  const cats = getCategories();
  const exists = cats.some(c => c.userId === currentUserId && c.name.toLowerCase() === name.toLowerCase());
  if (exists) return;

  cats.push({ id: uid("c"), userId: currentUserId, name });
  setCategories(cats);
  catName.value = "";
  render();
});

function deleteCategory(catId) {
  // OJO: si hay movimientos con esa categoría, los dejamos en "Sin categoría"
  const cats = getCategories().filter(c => c.id !== catId);
  setCategories(cats);

  const txs = getTransactions().map(t => (t.categoryId === catId ? { ...t, categoryId: "" } : t));
  setTransactions(txs);

  render();
}

/* =========================
   Movimientos (CRUD)
========================= */
function getTransactions() { return load(KEYS.transactions, []); }
function setTransactions(txs) { save(KEYS.transactions, txs); }

txForm.addEventListener("submit", (e) => {
  e.preventDefault();
  txMsg.textContent = "";

  const id = txId.value || uid("t");
  const type = txType.value;
  const amount = Number(txAmount.value);
  const categoryId = txCategory.value;
  const date = txDate.value;
  const note = txNote.value.trim();

  if (!date) return (txMsg.textContent = "Fecha requerida");
  if (!(amount > 0)) return (txMsg.textContent = "Monto debe ser mayor a 0");

  const txs = getTransactions();
  const payload = { id, userId: currentUserId, type, amount, categoryId, date, note };

  const idx = txs.findIndex(t => t.id === id);
  if (idx >= 0) txs[idx] = payload;
  else txs.push(payload);

  setTransactions(txs);
  resetTxForm();
  render();
});

function editTx(id) {
  const tx = getTransactions().find(t => t.id === id && t.userId === currentUserId);
  if (!tx) return;
  txId.value = tx.id;
  txType.value = tx.type;
  txAmount.value = tx.amount;
  txCategory.value = tx.categoryId;
  txDate.value = tx.date;
  txNote.value = tx.note || "";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteTx(id) {
  const txs = getTransactions().filter(t => !(t.id === id && t.userId === currentUserId));
  setTransactions(txs);
  render();
}

function resetTxForm() {
  txId.value = "";
  txType.value = "income";
  txAmount.value = "";
  txDate.value = new Date().toISOString().slice(0,10);
  txNote.value = "";
}
btnResetForm.addEventListener("click", resetTxForm);

/* =========================
   Filtros
========================= */
filterForm.addEventListener("submit", (e) => {
  e.preventDefault();
  filters = {
    from: fFrom.value,
    to: fTo.value,
    categoryId: fCategory.value,
    type: fType.value
  };
  render();
});

/* =========================
   Render / Cálculos
========================= */
function applyFilters(txs) {
  return txs.filter(t => {
    if (t.userId !== currentUserId) return false;
    if (filters.type && t.type !== filters.type) return false;
    if (filters.categoryId && t.categoryId !== filters.categoryId) return false;
    if (filters.from && t.date < filters.from) return false;
    if (filters.to && t.date > filters.to) return false;
    return true;
  });
}

function renderSummary(txs) {
  const income = txs.filter(t => t.type === "income").reduce((a,t) => a + t.amount, 0);
  const expense = txs.filter(t => t.type === "expense").reduce((a,t) => a + t.amount, 0);
  sumIncome.textContent = money(income);
  sumExpense.textContent = money(expense);
  sumBalance.textContent = money(income - expense);
}

function renderCategories() {
  const cats = getCategories().filter(c => c.userId === currentUserId);

  // Chips
  catList.innerHTML = "";
  cats.forEach(c => {
    const el = document.createElement("span");
    el.className = "badge rounded-pill text-bg-primary d-inline-flex align-items-center gap-2";
    el.innerHTML = `${c.name} <button class="btn btn-sm btn-light py-0 px-2">x</button>`;
    el.querySelector("button").addEventListener("click", () => deleteCategory(c.id));
    catList.appendChild(el);
  });

  // Selects
  const options = [
    `<option value="">Sin categoría</option>`,
    ...cats.map(c => `<option value="${c.id}">${c.name}</option>`)
  ].join("");

  txCategory.innerHTML = options;
  fCategory.innerHTML = `<option value="">Todas</option>` + cats.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
}

function catNameById(catId) {
  const cats = getCategories();
  return cats.find(c => c.id === catId)?.name ?? "Sin categoría";
}

function renderTable(txs) {
  // orden desc por fecha
  const sorted = [...txs].sort((a,b) => (a.date < b.date ? 1 : -1));

  txTable.innerHTML = "";
  sorted.forEach(t => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${t.date}</td>
      <td>${t.type === "income" ? "Ingreso" : "Gasto"}</td>
      <td>${catNameById(t.categoryId)}</td>
      <td class="text-end">${money(t.amount)}</td>
      <td>${t.note || ""}</td>
      <td class="text-end">
        <button class="btn btn-sm btn-outline-primary me-1">Editar</button>
        <button class="btn btn-sm btn-outline-danger">Eliminar</button>
      </td>
    `;
    tr.querySelector(".btn-outline-primary").addEventListener("click", () => editTx(t.id));
    tr.querySelector(".btn-outline-danger").addEventListener("click", () => deleteTx(t.id));
    txTable.appendChild(tr);
  });
}

function render() {
  const sess = getSession();
  const logged = Boolean(sess?.userId);

  authView.classList.toggle("d-none", logged);
  appView.classList.toggle("d-none", !logged);
  btnLogout.classList.toggle("d-none", !logged);

  if (!logged) return;

  currentUserId = sess.userId;
  ensureDefaultCategories(currentUserId);
  renderCategories();

  const all = getTransactions();
  const filtered = applyFilters(all);

  renderSummary(filtered);
  renderTable(filtered);

  // Defaults
  if (!txDate.value) resetTxForm();
}

function boot() {
  const sess = getSession();
  currentUserId = sess?.userId ?? null;
  resetTxForm();
  render();
}

boot();
