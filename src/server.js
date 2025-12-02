const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const url = require('node:url');

const db = require('./db');
const { getDollarRateByDate } = require('./exchangeRate');

const PORT = process.env.PORT || 3000;

const actors = db.prepare('SELECT * FROM actors').all();
const accounts = db.prepare('SELECT * FROM accounts').all();

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(payload);
}

function serveStatic(res, filePath, contentType = 'text/html') {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        resolve({});
      }
    });
  });
}

function computeAccountBalances(transactions) {
  return accounts.map((account) => {
    let balance = 0;
    transactions.forEach((tx) => {
      const amount = Number(tx.amount) || 0;
      if (tx.type === 'income' && tx.account_id === account.id) balance += amount;
      if (tx.type === 'expense' && tx.account_id === account.id) balance -= amount;
      if (tx.type === 'transfer' && tx.account_from_id === account.id) balance -= amount;
      if (tx.type === 'transfer' && tx.account_to_id === account.id) balance += amount;
      if (tx.type === 'adjustment' && tx.account_to_id === account.id) balance += amount;
    });
    return { ...account, balance };
  });
}

function computeActorBalances(transactions) {
  const balances = actors.map((actor) => ({ actor, total_ars: 0, total_usd: 0 }));
  const deptExpenses = transactions
    .filter((tx) => tx.type === 'expense' && tx.category === 'departamento')
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

  transactions.forEach((tx) => {
    if (tx.type === 'income' && tx.actor_id) {
      const actorBalance = balances.find((b) => b.actor.id === tx.actor_id);
      if (actorBalance) {
        actorBalance.total_ars += Number(tx.amount || 0);
        if (tx.dollar_rate) {
          actorBalance.total_usd += Number(tx.amount || 0) / Number(tx.dollar_rate);
        }
      }
    }
  });

  balances.forEach((balance) => {
    if (balance.actor.name === 'Gerardo') {
      balance.total_ars -= deptExpenses;
      if (transactions.some((tx) => tx.type === 'expense' && tx.category === 'departamento' && tx.dollar_rate)) {
        const usdFromRate = transactions
          .filter((tx) => tx.type === 'expense' && tx.category === 'departamento' && tx.dollar_rate)
          .reduce((sum, tx) => sum + Number(tx.amount || 0) / Number(tx.dollar_rate), 0);
        balance.total_usd -= usdFromRate;
      }
    }
  });

  return balances;
}

function splitExpenses(transactions) {
  const emilse = [];
  const departamento = [];
  transactions
    .filter((tx) => tx.type === 'expense')
    .forEach((tx) => {
      if (tx.category === 'departamento') {
        departamento.push(tx);
      } else {
        emilse.push(tx);
      }
    });
  return { emilse, departamento };
}

function summarize(transactions) {
  const totals = transactions.reduce(
    (acc, tx) => {
      if (tx.type === 'income') acc.incomes += Number(tx.amount || 0);
      if (tx.type === 'expense') acc.expenses += Number(tx.amount || 0);
      return acc;
    },
    { incomes: 0, expenses: 0 }
  );
  const balances = computeActorBalances(transactions);
  const accountBalances = computeAccountBalances(transactions);
  const { emilse, departamento } = splitExpenses(transactions);

  const expenseByCategory = [
    { label: 'Emilse', total: emilse.reduce((s, tx) => s + Number(tx.amount || 0), 0) },
    { label: 'Departamento Arenales', total: departamento.reduce((s, tx) => s + Number(tx.amount || 0), 0) }
  ];

  return {
    totals,
    balances,
    accountBalances,
    expenseByCategory,
    expenses: { emilse, departamento }
  };
}

function formatTransaction(tx) {
  return {
    ...tx,
    actor_name: actors.find((a) => a.id === tx.actor_id)?.name || null,
    account_name: accounts.find((a) => a.id === tx.account_id)?.name || null,
    account_from_name: accounts.find((a) => a.id === tx.account_from_id)?.name || null,
    account_to_name: accounts.find((a) => a.id === tx.account_to_id)?.name || null
  };
}

async function handleApi(req, res, pathname, searchParams) {
  if (req.method === 'OPTIONS') {
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/rate' && req.method === 'GET') {
    const date = searchParams.get('date') || new Date().toISOString().slice(0, 10);
    const rate = await getDollarRateByDate(date);
    sendJson(res, 200, rate);
    return true;
  }

  if (pathname === '/api/summary' && req.method === 'GET') {
    const txs = db.prepare('SELECT * FROM transactions ORDER BY date DESC, id DESC').all();
    const formatted = txs.map(formatTransaction);
    const summary = summarize(txs);
    sendJson(res, 200, { transactions: formatted, summary, actors, accounts });
    return true;
  }

  if (pathname === '/api/transaction' && req.method === 'POST') {
    const body = await parseBody(req);
    const stmt = db.prepare(
      'INSERT INTO transactions (type, actor_id, account_id, amount, category, description, date, dollar_rate) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    stmt.run(
      body.type,
      body.actor_id || null,
      body.account_id || null,
      Number(body.amount || 0),
      body.category || null,
      body.description || '',
      body.date || new Date().toISOString().slice(0, 10),
      body.dollar_rate ? Number(body.dollar_rate) : null
    );
    sendJson(res, 201, { ok: true });
    return true;
  }

  if (pathname === '/api/transfer' && req.method === 'POST') {
    const body = await parseBody(req);
    const stmt = db.prepare(
      'INSERT INTO transactions (type, account_from_id, account_to_id, amount, description, date) VALUES (?, ?, ?, ?, ?, ?)'
    );
    stmt.run(
      'transfer',
      body.account_from_id || null,
      body.account_to_id || null,
      Number(body.amount || 0),
      body.description || '',
      body.date || new Date().toISOString().slice(0, 10)
    );
    sendJson(res, 201, { ok: true });
    return true;
  }

  if (pathname === '/api/adjustment' && req.method === 'POST') {
    const body = await parseBody(req);
    const stmt = db.prepare(
      'INSERT INTO transactions (type, account_to_id, amount, description, date) VALUES (?, ?, ?, ?, ?)'
    );
    stmt.run(
      'adjustment',
      body.account_id || null,
      Number(body.amount || 0),
      body.description || '',
      body.date || new Date().toISOString().slice(0, 10)
    );
    sendJson(res, 201, { ok: true });
    return true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url);
  const pathname = parsed.pathname;
  const searchParams = new URL(req.url, `http://${req.headers.host}`).searchParams;

  if (pathname.startsWith('/api/')) {
    const handled = await handleApi(req, res, pathname, searchParams);
    if (!handled) {
      sendJson(res, 404, { error: 'Not found' });
    }
    return;
  }

  if (pathname.startsWith('/public/')) {
    const filePath = path.join(__dirname, '..', pathname);
    const ext = path.extname(filePath);
    const typeMap = {
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.png': 'image/png',
      '.svg': 'image/svg+xml'
    };
    const contentType = typeMap[ext] || 'application/octet-stream';
    serveStatic(res, filePath, contentType);
    return;
  }

  if (pathname === '/admin') {
    serveStatic(res, path.join(__dirname, '..', 'public', 'admin.html'));
    return;
  }

  if (pathname === '/' || pathname === '') {
    serveStatic(res, path.join(__dirname, '..', 'public', 'index.html'));
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Servidor iniciado en http://localhost:${PORT}`);
  });
}

module.exports = server;
