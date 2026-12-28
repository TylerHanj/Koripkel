import express from 'express';
import handler from '../api/closures.js';

const app = express();
app.get('/api/closures', handler);
app.listen(3001, () => console.log('API: http://localhost:3001'));
