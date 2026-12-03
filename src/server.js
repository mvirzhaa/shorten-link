import express from 'express';
import { config } from './config.js';
import { migrate } from './db.js';
import { app } from './app.js';

await migrate();
const serverApp = config.basePath
  ? express().set('trust proxy', config.trustProxy).use(config.basePath, app)
  : app;
serverApp.listen(config.port, () => console.log(`Berjalan di ${config.baseUrl} (port ${config.port})`));
