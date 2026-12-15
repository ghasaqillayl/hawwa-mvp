/* Who may open which page, read which records and change what.
   Mirrors the Configuration rights matrix (A9): F full · E edit · V view · N none. */
'use strict';
const ROLES = {
  'Super Admin': { home: 'index.html', rights: { '*': 'F' } },
  'Operations':  { home: 'HAWWA_Operations_Portal.html', rights: { '*': 'V', ops: 'F', calendar: 'F', services: 'E', careplan: 'E', crm: 'V', finance: 'N', config: 'V', users: 'N' } },
  'Sales & CRM': { home: 'HAWWA_CRM.html', rights: { '*': 'V', crm: 'F', careplan: 'F', booking: 'F', finance: 'N', config: 'N', users: 'N' } },
  'Finance':     { home: 'HAWWA_Finance.html', rights: { '*': 'V', finance: 'F', config: 'V', users: 'N' } },
  'Vendor':      { home: 'HAWWA_Vendor_Portal.html', rights: { '*': 'N', vendor: 'F', form: 'F' }, portal: true },
  'Client':      { home: 'HAWWA_Client_Portal.html', rights: { '*': 'N', client: 'F', booking: 'F', gift: 'F' }, portal: true },
  'Affiliate':   { home: 'HAWWA_Affiliate_Portal.html', rights: { '*': 'N', affiliate: 'F', booking: 'V' }, portal: true },
  'Partner':     { home: 'HAWWA_Partner_Portal.html', rights: { '*': 'N', partner: 'F', booking: 'V' }, portal: true }
};
const RANK = { N: 0, V: 1, E: 2, F: 3 };
function right(role, area) { const r = ROLES[role]; if (!r) return 'N'; return r.rights[area] || r.rights['*'] || 'N'; }
function can(role, area, need) { return RANK[right(role, area)] >= RANK[need || 'V']; }

/* page → area; pages not listed are public */
const PAGES = {
  'index.html': 'home', 'HAWWA_Admin_Landing.html': 'home', 'HAWWA_CRM.html': 'crm', 'HAWWA_Care_Plan.html': 'careplan', 'HAWWA_Master_Calendar.html': 'calendar',
  'HAWWA_Operations_Portal.html': 'ops', 'HAWWA_Services_Management.html': 'services', 'HAWWA_Vendor_Portal.html': 'vendor', 'HAWWA_Affiliate_Portal.html': 'affiliate',
  'HAWWA_Partner_Portal.html': 'partner', 'HAWWA_Finance.html': 'finance', 'HAWWA_Configuration.html': 'config', 'HAWWA_Executive_Dashboard.html': 'exec',
  'HAWWA_Client_Portal.html': 'client', 'HAWWA_Users.html': 'users',
  'HAWWA_Doc_Integration_Note.html': 'doc', 'HAWWA_Doc_Client_Journey.html': 'doc', 'HAWWA_Doc_Vendor_Management.html': 'doc', 'HAWWA_Doc_Internal_Operations.html': 'doc'
};
const PUBLIC_PAGES = new Set(['login.html', 'offline.html', '404.html', 'HAWWA_Consultation_Booking.html', 'HAWWA_Push_Gift.html',
  'HAWWA_Register_Caregiving.html', 'HAWWA_Register_Massage.html', 'HAWWA_Register_Lactation.html', 'HAWWA_Register_Meals.html', 'HAWWA_Register_Household.html',
  'HAWWA_Register_Movement.html', 'HAWWA_Register_Emotional.html', 'HAWWA_Register_Breathwork.html']);

/* commands: who may run them */
const STAFF = ['Super Admin', 'Operations', 'Sales & CRM', 'Finance'];
const COMMANDS = {
  carePlan: ['Super Admin', 'Sales & CRM', 'Operations'],
  recordPayment: ['Super Admin', 'Finance'], collectPlan: ['Super Admin', 'Finance'], settleLine: ['Super Admin', 'Finance'], markVoucherPaid: ['Super Admin', 'Finance'],
  decideFiling: ['Super Admin', 'Operations'], cancelPlan: ['Super Admin', 'Operations'],
  sessionStatus: ['Super Admin', 'Operations', 'Vendor'], confirmBirth: ['Super Admin', 'Operations', 'Sales & CRM'],
  clientChange: STAFF.concat(['Client']), raise: STAFF, resolve: STAFF, book: STAFF.concat(['Client']), gift: STAFF.concat(['Client'])
};
const PUBLIC_COMMANDS = new Set(['book', 'gift', 'fileVendor']);

/* direct record edits made in a module's own screens (owner modules only); money is never edited this way */
const WRITE = {
  leads: ['Super Admin', 'Sales & CRM'], consults: ['Super Admin', 'Sales & CRM'], referrals: ['Super Admin', 'Sales & CRM'], tickets: ['Super Admin', 'Sales & CRM', 'Operations'],
  feedback: ['Super Admin', 'Sales & CRM'], partners: ['Super Admin', 'Sales & CRM'], affiliates: ['Super Admin', 'Sales & CRM'], payouts: ['Super Admin', 'Finance'],
  nodes: ['Super Admin', 'Sales & CRM'], influencers: ['Super Admin', 'Sales & CRM'], profiles: ['Super Admin', 'Sales & CRM'],
  vendors: ['Super Admin', 'Operations'], offers: ['Super Admin', 'Operations'], staff: ['Super Admin', 'Operations'],
  sessions: ['Super Admin', 'Operations', 'Vendor'], plans: ['Super Admin', 'Operations', 'Vendor'], promos: ['Super Admin'],
  expenses: ['Super Admin', 'Finance'], employees: ['Super Admin', 'Finance']
};
/* collections that change only through commands (server-side rules) */
const COMMAND_ONLY = new Set(['payments', 'vendorPays', 'vouchers', 'filings', 'actionItems']);
/* fields a direct edit may change, per collection (everything else is protected) */
const EDITABLE = {
  plans: ['lines'],                   // staff assignment & reservation windows only — checked line by line
  sessions: ['staffId', 'date']        // status changes go through the sessionStatus command
};
const PLAN_LINE_EDITABLE = ['staffId', 'assign'];

module.exports = { ROLES, right, can, PAGES, PUBLIC_PAGES, COMMANDS, PUBLIC_COMMANDS, WRITE, COMMAND_ONLY, EDITABLE, PLAN_LINE_EDITABLE, STAFF };
