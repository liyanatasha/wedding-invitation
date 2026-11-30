const express = require('express');
const db = require('./db');
const path = require('path');
const app = express();

app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

const ADMIN_PASSWORD = "weddingadmin123";

// Helper: Get Settings
function getSettings() {
  const deadline = db.prepare("SELECT value FROM settings WHERE key = 'deadline'").get()?.value || '2025-12-01';
  const rsvp_active = db.prepare("SELECT value FROM settings WHERE key = 'rsvp_active'").get()?.value === '1';
  return { deadline, rsvp_active };
}

// Helper to format 2026-12-18 -> 18 Disember 2026
function formatMalayDate(dateStr) {
  if (!dateStr) return '';
  const months = [
    'Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun',
    'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'
  ];
  const [year, month, day] = dateStr.split('-');
  return `${parseInt(day, 10)} ${months[parseInt(month, 10) - 1]} ${year}`;
}

// Update getSettings() to include the formatted date
function getSettings() {
  const deadline = db.prepare("SELECT value FROM settings WHERE key = 'deadline'").get()?.value || '2026-12-18';
  const rsvp_active = db.prepare("SELECT value FROM settings WHERE key = 'rsvp_active'").get()?.value === '1';
  return { 
    deadline, 
    formatted_deadline: formatMalayDate(deadline), 
    rsvp_active 
  };
}

// 1. Guest Landing Page
app.get('/to/:slug', (req, res) => {
  const guest = db.prepare('SELECT * FROM guests WHERE slug = ?').get(req.params.slug);
  if (!guest) return res.status(404).send('Jemputan tidak dijumpai.');

  const settings = getSettings();
  res.render('invite', { guest, settings, success: req.query.success === 'true' });
});

// 2. Guest RSVP Submission
app.post('/rsvp', (req, res) => {
  const { slug, attendance, pax, notes } = req.body;
  const guest = db.prepare('SELECT * FROM guests WHERE slug = ?').get(slug);
  if (!guest) return res.status(404).send('Guest not found');

  // LOCK: If already submitted (not pending), do not allow editing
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

  // Redirect and scroll directly to the confirmation section
  res.redirect(`/to/${slug}?success=true#content-section`);
});

// 3. Admin Dashboard
app.get('/admin', (req, res) => {
  if (req.query.pw !== ADMIN_PASSWORD) {
    return res.status(401).send('Unauthorized. Tambah ?pw=weddingadmin123 pada link.');
  }

  const guests = db.prepare('SELECT * FROM guests ORDER BY id DESC').all();
  const settings = getSettings();

  const stats = {
    totalResponses: guests.filter(g => g.status !== 'pending').length,
    attendingPax: guests.filter(g => g.status === 'attending').reduce((sum, g) => sum + g.attending_pax, 0),
    attendingCount: guests.filter(g => g.status === 'attending').length,
    declinedCount: guests.filter(g => g.status === 'declined').length,
    pendingCount: guests.filter(g => g.status === 'pending').length
  };

  res.render('admin', { guests, stats, settings, pw: req.query.pw, host: req.get('host') });
});

// 4. Admin Action: Add New Guest
app.post('/admin/add-guest', (req, res) => {
  const { pw, name, max_pax } = req.body;
  if (pw !== ADMIN_PASSWORD) return res.status(401).send('Unauthorized');

  // Generate URL slug from name
  let slug = name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const exists = db.prepare('SELECT id FROM guests WHERE slug = ?').get(slug);
  if (exists) slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;

  db.prepare('INSERT INTO guests (slug, name, max_pax) VALUES (?, ?, ?)').run(slug, name, parseInt(max_pax));
  res.redirect(`/admin?pw=${pw}`);
});

// 5. Admin Action: Update Settings
app.post('/admin/settings', (req, res) => {
  const { pw, deadline, rsvp_active } = req.body;
  if (pw !== ADMIN_PASSWORD) return res.status(401).send('Unauthorized');

  db.prepare("UPDATE settings SET value = ? WHERE key = 'deadline'").run(deadline);
  db.prepare("UPDATE settings SET value = ? WHERE key = 'rsvp_active'").run(rsvp_active ? '1' : '0');

  res.redirect(`/admin?pw=${pw}`);
});

// 6. Admin Action: Delete Guest
app.post('/admin/delete-guest', (req, res) => {
  const { pw, id } = req.body;
  if (pw !== ADMIN_PASSWORD) return res.status(401).send('Unauthorized');

  db.prepare('DELETE FROM guests WHERE id = ?').run(id);
  res.redirect(`/admin?pw=${pw}`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`));