// Rebuilds the database from scratch: runs schema.sql (drops and recreates every table),
// then seed.sql. Safe to run any number of times.
const fs = require('fs');
const path = require('path');
const { pool } = require('./pool');

async function main() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const seed = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');

  const client = await pool.connect();
  try {
    console.log('Applying schema.sql ...');
    await client.query(schema);
    console.log('Applying seed.sql ...');
    await client.query(seed);

    const { rows } = await client.query(`
      SELECT
        (SELECT COUNT(*) FROM users)::int          AS users,
        (SELECT COUNT(*) FROM tickets)::int        AS tickets,
        (SELECT COUNT(*) FROM ticket_replies)::int AS replies,
        (SELECT COUNT(*) FROM ticket_events)::int  AS events
    `);
    const c = rows[0];
    console.log(`Done: ${c.users} users, ${c.tickets} tickets, ${c.replies} replies, ${c.events} events.`);
    console.log('Log in with maya@supportqueue.local (supervisor) or liam@/sofia@/noah@supportqueue.local (agents), password Password123!');
  } finally {
    client.release();
  }
}

main()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('Seeding failed:', err.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
