const express = require('express');
const path = require('path');
const routes = require('./src/routes');
const db = require('./src/db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', routes);

// SPA fallback — serve index.html for all non-API, non-static routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

db.init();

app.listen(PORT, () => {
  console.log(`Slop-o-Meter running at http://localhost:${PORT}`);
});
