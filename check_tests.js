// Temporary helper: creates a separate test database, loads the schema and runs the tests.
require('dotenv').config();
const fs = require('fs');
const { spawnSync } = require('child_process');
const { Client } = require('pg');

(async () => {
  const url = new URL(process.env.DATABASE_URL);
  const testName = 'wms_check_test';
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const test = new URL(url);
  test.pathname = '/' + testName;

  let client = new Client({ connectionString: admin.href });
  await client.connect();
  console.log((await client.query('SELECT version()')).rows[0].version);
  await client.query(`DROP DATABASE IF EXISTS ${testName}`);
  await client.query(`CREATE DATABASE ${testName}`);
  await client.end();

  client = new Client({ connectionString: test.href });
  await client.connect();
  await client.query(fs.readFileSync('db/schema.sql', 'utf8'));
  await client.end();
  console.log('Schema loaded into ' + testName);

  const run = spawnSync('npx jest --runInBand --coverage --forceExit', {
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, TEST_DATABASE_URL: test.href },
  });
  console.log('jest exit code: ' + run.status);
})().catch((err) => {
  console.log('DATABASE ERROR: ' + err.message);
  process.exit(1);
});
