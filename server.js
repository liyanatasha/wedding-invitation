const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');
const app = express();

app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// 1. Session Setup (Encrypted 24-hour login)
app.use(session({
  secret: 'lidyana-azizol-wedding-secret-key-2026',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Admin Credentials (You or your sister can change this anytime!)
const ADMIN_USERNAME = "weddingadmin";
const ADMIN_PASSWORD = "BulatCool2026";

// Auth Guard Middleware
function requireAuth(req, res, next) {
  if (req.session && req.session.isAdmin) {
    return next();
  }
  res.redirect('/login');
}

// Date Formatter Helper (2026-12-19 -> 19 Disember 2026)
function formatMalayDate(dateStr) {
  if (!dateStr || !dateStr.includes('-')) return '19 Disember 2026';
  const months = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1] || ''} ${parts[0]}` : '19 Disember 2026';
}

function getSettings() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'deadline'").get();
  const deadline = (row && row.value) ? row.value : '2026-12-01';
  const rsvpRow = db.prepare("SELECT value FROM settings WHERE key = 'rsvp_active'").get();
  const rsvp_active = rsvpRow ? rsvpRow.value === '1' : true;
  return { deadline, formatted_deadline: formatMalayDate(deadline), rsvp_active };
}

// ==================== ROUTES ====================

// 1. General Homepage (Visitors without a personal slug)
app.get('/', (req, res) => {
  res.render('home');
});

// 2. Guest Invitation Page (/to/:slug)
app.get('/to/:slug', (req, res) => {
  const guest = db.prepare('SELECT * FROM guests WHERE slug = ?').get(req.params.slug);
  if (!guest) return res.status(404).send('Jemputan tidak dijumpai. Sila pastikan pautan anda betul.');

  const settings = getSettings();
  res.render('invite', { guest, settings, success: req.query.success === 'true' });
});

// 3. Guest RSVP Submission (Locked after 1 submission)
app.post('/rsvp', (req, res) => {
  const { slug, attendance, pax, notes } = req.body;
  const guest = db.prepare('SELECT * FROM guests WHERE slug = ?').get(slug);
  if (!guest) return res.status(404).send('Guest not found');

  // Lock: Reject if already answered
  if (guest.status !== 'pending') {
    return res.redirect(`/to/${slug}`);
  }

  const status = attendance === 'yes' ? 'attending' : 'declined';
  const attendingPax = attendance === 'yes' ? Math.min(parseInt(pax), guest.max_pax) : 0;

  db.prepare(`
    UPDATE guests 
    SET status = ?, attending_pax = ?, notes = ?, updated_at = datetime('now')
    WHERE slug = ?
  `).run(status, attendingPax, notes, slug);

  res.redirect(`/to/${slug}?success=true#rsvp-section`);
});

// 4. Admin Login Page
app.get('/login', (req, res) => {
  if (req.session && req.session.isAdmin) return res.redirect('/admin');
  res.render('login', { error: null });
});

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    return res.redirect('/admin');
  }
  res.render('login', { error: 'Nama pengguna atau kata laluan salah.' });
});

// 5. Admin Logout
app.get('/logout', (req, res) => {
  req.session.destroy();
  res.redirect('/login');
});

// 6. Admin Dashboard (Protected)
app.get('/admin', requireAuth, (req, res) => {
  const guests = db.prepare('SELECT * FROM guests ORDER BY id DESC').all();
  const settings = getSettings();

  const stats = {
    totalResponses: guests.filter(g => g.status !== 'pending').length,
    attendingPax: guests.filter(g => g.status === 'attending').reduce((sum, g) => sum + g.attending_pax, 0),
    attendingCount: guests.filter(g => g.status === 'attending').length,
    declinedCount: guests.filter(g => g.status === 'declined').length,
    pendingCount: guests.filter(g => g.status === 'pending').length
  };

  res.render('admin', { guests, stats, settings, host: req.get('host'), protocol: req.protocol });
});

// 7. Admin Action: Add New Guest with HYBRID SLUG
app.post('/admin/add-guest', requireAuth, (req, res) => {
  const { name, max_pax } = req.body;
  
  // Format name: "Uncle Bob & Family" -> "uncle-bob"
  let cleanName = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!cleanName) cleanName = 'tetamu';

  // 3-character random hex code (e.g. "8a3") for privacy
  const randomSuffix = crypto.randomBytes(2).toString('hex').slice(0, 3);
  const hybridSlug = `${cleanName}-${randomSuffix}`;

  db.prepare('INSERT INTO guests (slug, name, max_pax) VALUES (?, ?, ?)').run(hybridSlug, name, parseInt(max_pax));
  res.redirect('/admin');
});

// 8. Admin Action: Update Settings
app.post('/admin/settings', requireAuth, (req, res) => {
  const { deadline, rsvp_active } = req.body;
  db.prepare("UPDATE settings SET value = ? WHERE key = 'deadline'").run(deadline);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'rsvp_active'").run(rsvp_active ? '1' : '0');
  res.redirect('/admin');
});

// 9. Admin Action: Delete Guest
app.post('/admin/delete-guest', requireAuth, (req, res) => {
  const { id } = req.body;
  db.prepare('DELETE FROM guests WHERE id = ?').run(id);
  res.redirect('/admin');
});

// 10. Admin Action: Export CSV to Excel
app.get('/admin/export', requireAuth, (req, res) => {
  const guests = db.prepare('SELECT * FROM guests').all();
  let csv = 'Nama Tetamu,Pautan,Status,Pax Disahkan,Had Pax,Ucapan,Tarikh Respon\n';
  guests.forEach(g => {
    csv += `"${g.name}","/to/${g.slug}",${g.status},${g.attending_pax},${g.max_pax},"${(g.notes || '').replace(/"/g, '""')}",${g.updated_at || ''}\n`;
  });
  res.header('Content-Type', 'text/csv');
  res.attachment('senarai_tetamu_lidyana_azizol.csv');
  res.send(csv);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`));