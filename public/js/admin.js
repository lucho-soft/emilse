async function fetchSummary() {
  const res = await fetch('/api/summary');
  return res.json();
}

function numberFormat(value) {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value);
}

function populateSelect(select, items, valueKey = 'id', labelKey = 'name') {
  select.innerHTML = items.map((item) => `<option value="${item[valueKey]}">${item[labelKey]}</option>`).join('');
}

async function loadRate(dateInput, targetInput, sourceBadge) {
  const date = dateInput.value || new Date().toISOString().slice(0, 10);
  sourceBadge.textContent = 'Buscando cotización...';
  try {
    const res = await fetch(`/api/rate?date=${date}`);
    const data = await res.json();
    if (data.rate) {
      targetInput.value = data.rate;
      sourceBadge.textContent = `BNA venta (${data.source})`;
    } else {
      sourceBadge.textContent = 'Sin dato, complete manualmente';
    }
  } catch (error) {
    sourceBadge.textContent = 'Error obteniendo cotización';
  }
}

function renderTransactions(txs) {
  const tbody = document.getElementById('transactions-body');
  tbody.innerHTML = '';
  txs.forEach((tx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${tx.date}</td>
      <td><span class="badge ${tx.type}">${tx.type}</span></td>
      <td>${tx.description || '-'}</td>
      <td>${tx.actor_name || '-'}</td>
      <td>${tx.account_name || tx.account_from_name || '-'}</td>
      <td>${tx.account_to_name || '-'}</td>
      <td>${numberFormat(tx.amount)}</td>
    `;
    tbody.appendChild(tr);
  });
}

async function submitForm(form, endpoint, extras = {}) {
  const data = Object.fromEntries(new FormData(form).entries());
  Object.assign(data, extras);
  data.amount = Number(data.amount || 0);
  if (data.actor_id === '') data.actor_id = null;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error('No se pudo guardar');
}

async function refreshData() {
  const { actors, accounts, transactions } = await fetchSummary();
  populateSelect(document.getElementById('income-actor'), actors);
  populateSelect(document.getElementById('income-account'), accounts);
  populateSelect(document.getElementById('expense-account'), accounts);
  populateSelect(document.getElementById('transfer-from'), accounts);
  populateSelect(document.getElementById('transfer-to'), accounts);
  populateSelect(document.getElementById('adjust-account'), accounts);
  renderTransactions(transactions);
}

function bindForms() {
  const rateDate = document.getElementById('income-date');
  const rateInput = document.getElementById('income-rate');
  const rateLabel = document.getElementById('rate-label');
  loadRate(rateDate, rateInput, rateLabel);
  rateDate.addEventListener('change', () => loadRate(rateDate, rateInput, rateLabel));

  document.getElementById('income-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitForm(e.target, '/api/transaction', { type: 'income' });
    e.target.reset();
    await refreshData();
  });

  document.getElementById('expense-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitForm(e.target, '/api/transaction', { type: 'expense' });
    e.target.reset();
    await refreshData();
  });

  document.getElementById('transfer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitForm(e.target, '/api/transfer');
    e.target.reset();
    await refreshData();
  });

  document.getElementById('adjust-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await submitForm(e.target, '/api/adjustment');
    e.target.reset();
    await refreshData();
  });
}

async function init() {
  await refreshData();
  bindForms();
}

document.addEventListener('DOMContentLoaded', init);
