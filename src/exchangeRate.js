const https = require('node:https');

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, data: parsed });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => {
      req.destroy(new Error('Timeout fetching rate'));
    });
  });
}

async function getDollarRateByDate(dateStr) {
  const date = dateStr || new Date().toISOString().slice(0, 10);
  const candidates = [
    `https://api.argentinadatos.com/v1/cotizaciones/dolares/nacion/venta/${date}`,
    `https://api.bluelytics.com.ar/v2/historical?date=${date}`
  ];

  for (const url of candidates) {
    try {
      const response = await fetchJson(url);
      if (response.status && response.status >= 400) continue;
      const body = response.data;
      if (body) {
        if (typeof body === 'object' && body.casa && body.casa.venta) {
          return { rate: Number(body.casa.venta), source: 'Banco Nacion (argentinadatos)' };
        }
        if (Array.isArray(body) && body.length > 0 && body[0].v) {
          return { rate: Number(body[0].v), source: 'Banco Nacion (histórico)' };
        }
        if (body && body.oficial && body.oficial.value_sell) {
          return { rate: Number(body.oficial.value_sell), source: 'Bluelytics oficial' };
        }
      }
    } catch (error) {
      // ignore and move to next
    }
  }

  return { rate: null, source: 'No disponible' };
}

module.exports = { getDollarRateByDate };
