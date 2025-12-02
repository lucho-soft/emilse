async function fetchSummary() {
  const res = await fetch('/api/summary');
  return res.json();
}

function numberFormat(value) {
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value);
}

function fillCards(summary) {
  document.getElementById('total-ingresos').textContent = numberFormat(summary.totals.incomes);
  document.getElementById('total-egresos').textContent = numberFormat(summary.totals.expenses);
  document.getElementById('balance-general').textContent = numberFormat(summary.totals.incomes - summary.totals.expenses);
}

function renderBalances(balances) {
  const container = document.getElementById('actor-balances');
  container.innerHTML = '';
  balances.forEach((bal) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <h3>${bal.actor.name}</h3>
      <div class="value">${numberFormat(bal.total_ars)}</div>
      <small>${bal.total_usd ? bal.total_usd.toFixed(2) + ' USD' : 'Sin tipo de cambio'}</small>
    `;
    container.appendChild(card);
  });
}

function renderAccountBalances(accounts) {
  const container = document.getElementById('account-balances');
  container.innerHTML = '';
  accounts.forEach((acc) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <h3>${acc.name}</h3>
      <div class="value">${numberFormat(acc.balance)}</div>
      <small>Saldo en caja</small>
    `;
    container.appendChild(card);
  });
}

function renderTable(tbodyId, rows) {
  const tbody = document.getElementById(tbodyId);
  tbody.innerHTML = '';
  rows.forEach((tx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${tx.date}</td>
      <td>${tx.description || '-'}</td>
      <td>${tx.account_name || '-'}</td>
      <td>${tx.actor_name || '-'}</td>
      <td>${numberFormat(tx.amount)}</td>
    `;
    tbody.appendChild(tr);
  });
}

function renderCategoryChart(expenseByCategory) {
  const ctx = document.getElementById('expense-chart');
  if (!ctx || typeof Chart === 'undefined') return;
  new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: expenseByCategory.map((i) => i.label),
      datasets: [
        {
          data: expenseByCategory.map((i) => i.total),
          backgroundColor: ['#3949ab', '#ff7043']
        }
      ]
    },
    options: {
      plugins: {
        legend: { position: 'bottom' }
      }
    }
  });
}

async function init() {
  const data = await fetchSummary();
  const { summary } = data;
  fillCards(summary);
  renderBalances(summary.balances);
  renderAccountBalances(summary.accountBalances);
  renderTable('table-emilse-body', summary.expenses.emilse.map((t) => data.transactions.find((x) => x.id === t.id)));
  renderTable('table-depto-body', summary.expenses.departamento.map((t) => data.transactions.find((x) => x.id === t.id)));
  renderCategoryChart(summary.expenseByCategory);
}

document.addEventListener('DOMContentLoaded', init);
