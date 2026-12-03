import { config } from './config.js';
import { migrate } from './db.js';
import { app } from './app.js';

await migrate();
app.listen(config.port, () => console.log(`Berjalan di ${config.baseUrl} (port ${config.port})`));
