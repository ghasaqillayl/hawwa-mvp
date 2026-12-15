/* Create or reset a user.  node scripts/create-user.js --email a@b.qa --name "Muhsina" --role "Super Admin" --password '…' [--vendor VN-01 | --affiliate AF-1 | --lead LD-101] */
'use strict';
const db = require('../src/db'), auth = require('../src/auth'), access = require('../src/access');
const migrate = require('./migrate');
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > -1 ? process.argv[i + 1] : undefined; };
(async () => {
  await migrate();
  const email = arg('email'), role = arg('role') || 'Super Admin', name = arg('name') || email, pw = arg('password');
  if (!email || !pw) { console.error('usage: --email --password [--name] [--role] [--vendor|--affiliate|--lead]'); process.exit(2); }
  if (!access.ROLES[role]) { console.error('role must be one of: ' + Object.keys(access.ROLES).join(', ')); process.exit(2); }
  const links = {}; if (arg('vendor')) links.vendorId = arg('vendor'); if (arg('affiliate')) links.affiliateId = arg('affiliate'); if (arg('lead')) links.leadId = arg('lead');
  const h = await auth.hash(pw);
  await db.query(`INSERT INTO users (email,name,role,password_hash,links) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT ((lower(email))) DO UPDATE SET name=EXCLUDED.name, role=EXCLUDED.role, password_hash=EXCLUDED.password_hash, links=EXCLUDED.links, active=true, token_version=users.token_version+1`,
  [email, name, role, h, JSON.stringify(links)]);
  console.log('user ready:', email, '(' + role + ')', Object.keys(links).length ? JSON.stringify(links) : '');
  await db.pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
