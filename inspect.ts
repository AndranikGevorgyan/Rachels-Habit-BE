import { pool } from './src/db/connection';
async function run() {
  const res = await pool.query('SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = \'order_users\'');
  console.log(res.rows);
  process.exit(0);
}
run();
