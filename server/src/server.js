import 'dotenv/config';
import app from './app.js';
import logger from './logger.js';

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  logger.info(`API server listening on port ${PORT}`);
});
