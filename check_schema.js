require('dotenv').config();
const { Client } = require('pg');
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.connect().then(async () => {
  const res = await client.query('SELECT column_name FROM information_schema.columns WHERE table_name = \'users\' AND table_schema = \'public\'');
  console.log(res.rows);
  client.end();
}).catch(console.error);
