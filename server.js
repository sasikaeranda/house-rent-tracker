require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('./db.js');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'house_rent_secret_key_2026_super_secure';

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// JWT Middleware for Protected Routes
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ success: false, message: 'Invalid or expired session. Please log in again.' });
    }
    req.user = user;
    next();
  });
}

// --- AUTH ROUTES ---

// Login API - Supports password only or username + password
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username = 'admin', password } = req.body;

    if (!password) {
      return res.status(400).json({ success: false, message: 'Password is required.' });
    }

    const user = await db.getUserByUsername(username);
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid username or password.' });
    }

    const isValidPassword = bcrypt.compareSync(password, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({ success: false, message: 'Incorrect password. Please try again.' });
    }

    // Generate JWT token (expires in 24 hours)
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      success: true,
      message: 'Login successful!',
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Login error: ' + err.message });
  }
});

// Verify token session
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const user = await db.getUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Change Password
app.post('/api/auth/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new password are required.' });
    }

    const user = await db.getUserByUsername(req.user.username);
    if (!bcrypt.compareSync(currentPassword, user.password_hash)) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    const newHash = bcrypt.hashSync(newPassword, 10);
    await db.updateUserPassword(user.id, newHash);
    res.json({ success: true, message: 'Password updated successfully!' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// --- TENANT DATA MANAGEMENT ROUTES ---

// Get all tenants (Protected)
app.get('/api/tenants', authenticateToken, async (req, res) => {
  try {
    const search = req.query.search || '';
    const tenants = await db.getAllTenants(search);
    res.json({ success: true, count: tenants.length, data: tenants });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to fetch tenants: ' + err.message });
  }
});

// Get single tenant (Protected)
app.get('/api/tenants/:id', authenticateToken, async (req, res) => {
  try {
    const tenant = await db.getTenantById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Tenant record not found.' });
    }
    res.json({ success: true, data: tenant });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to fetch tenant: ' + err.message });
  }
});

// Add new tenant (Protected)
app.post('/api/tenants', authenticateToken, async (req, res) => {
  try {
    const { person_name, division, current_address, installment_started_date } = req.body;

    if (!person_name || !division || !current_address || !installment_started_date) {
      return res.status(400).json({
        success: false,
        message: 'Person Name, Division, Current Address, and Installment Started Date are required.'
      });
    }

    const newId = await db.addTenant(req.body);
    const newTenant = await db.getTenantById(newId);

    res.status(201).json({
      success: true,
      message: 'New rent record added successfully!',
      data: newTenant
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to add tenant: ' + err.message });
  }
});

// Update tenant details (Protected)
app.put('/api/tenants/:id', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.params.id;
    const existing = await db.getTenantById(tenantId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Tenant record not found.' });
    }

    await db.updateTenant(tenantId, req.body);
    const updated = await db.getTenantById(tenantId);

    res.json({
      success: true,
      message: 'Rent record updated successfully!',
      data: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update tenant: ' + err.message });
  }
});

// Quick increment/decrement installments (Protected)
app.patch('/api/tenants/:id/installment', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.params.id;
    const delta = parseInt(req.body.delta, 10) || 1;

    const existing = await db.getTenantById(tenantId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Tenant record not found.' });
    }

    await db.updateInstallmentsPaid(tenantId, delta);
    const updated = await db.getTenantById(tenantId);

    res.json({
      success: true,
      message: `Installments updated for ${updated.person_name} (${updated.installments_paid} paid)!`,
      data: updated
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to update installments: ' + err.message });
  }
});

// Delete tenant record (Protected)
app.delete('/api/tenants/:id', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.params.id;
    const existing = await db.getTenantById(tenantId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Tenant record not found.' });
    }

    await db.deleteTenant(tenantId);
    res.json({
      success: true,
      message: `Rent record for ${existing.person_name} has been deleted.`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to delete record: ' + err.message });
  }
});

// Summary Statistics API (Protected)
app.get('/api/stats', authenticateToken, async (req, res) => {
  try {
    const stats = await db.getStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to calculate stats: ' + err.message });
  }
});

// Export Data API (Protected)
app.get('/api/export', authenticateToken, async (req, res) => {
  try {
    const tenants = await db.getAllTenants();
    const format = req.query.format || 'json';

    if (format === 'csv') {
      let csv = 'ID,Person Name,Division,Current Address,Installment Started Date,Installments Paid,Rent Amount,Total Collected\n';
      tenants.forEach(t => {
        const total = (t.installments_paid || 0) * (t.rent_amount || 0);
        csv += `"${t.id}","${t.person_name}","${t.division}","${t.current_address.replace(/"/g, '""')}","${t.installment_started_date}","${t.installments_paid}","${t.rent_amount}","${total}"\n`;
      });
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename=rent_records_export.csv');
      return res.send(csv);
    }

    res.json({ success: true, data: tenants });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Export failed: ' + err.message });
  }
});

// Fallback route for SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server if launched directly
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(`🏠 House Rent Tracking System Running!`);
    console.log(`👉 Access URL: http://localhost:${PORT}`);
    console.log(`🔑 Default Password: admin123`);
    console.log(`=======================================================`);
  });
}

module.exports = app;
