import 'dotenv/config';

// Ensure we use a test database or the same DB for now.
// In CI you'd point DATABASE_URL at a test-db instance.
process.env.NODE_ENV = 'test';
