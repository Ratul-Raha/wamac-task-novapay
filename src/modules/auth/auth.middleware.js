require('dotenv').config();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../../db');

const JWT_SECRET = process.env.JWT_SECRET || 'novapay-secret-key-change-in-production';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '24h';
const OTP_EXPIRY_SECONDS = 300;

const ROLES = {
  ADMIN: 'admin',
  USER: 'user',
  AGENT: 'agent',
  SYSTEM: 'system'
};

const otpStore = new Map();

async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function generateToken(user) {
  const payload = {
    id: user.id,
    email: user.email,
    role: user.role
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

function generateOTP(userId) {
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_SECONDS * 1000);
  
  otpStore.set(userId, {
    otp,
    expiresAt
  });
  
  setTimeout(() => {
    otpStore.delete(userId);
  }, OTP_EXPIRY_SECONDS * 1000);
  
  return otp;
}

async function verifyOTP(userId, otp) {
  const stored = otpStore.get(userId);
  
  if (!stored) {
    return false;
  }
  
  if (new Date() > stored.expiresAt) {
    otpStore.delete(userId);
    return false;
  }
  
  if (stored.otp !== otp) {
    return false;
  }
  
  otpStore.delete(userId);
  return true;
}

async function createUser(userData) {
  const { email, password, role, accountId } = userData;
  const passwordHash = await hashPassword(password);

  const result = await pool.query(
    `INSERT INTO users (email, password_hash, role, account_id)
     VALUES ($1, $2, $3, $4)
     RETURNING id, email, role, account_id, created_at`,
    [email, passwordHash, role || ROLES.USER, accountId]
  );

  return result.rows[0];
}

async function getUserByEmail(email) {
  const result = await pool.query(
    'SELECT * FROM users WHERE email = $1',
    [email]
  );
  return result.rows[0];
}

async function getUserById(id) {
  const result = await pool.query(
    'SELECT id, email, role, account_id, created_at FROM users WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

function authMiddleware(requiredRoles = []) {
  return async (req, res, next) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.substring(7);

    try {
      const decoded = verifyToken(token);
      const user = await getUserById(decoded.id);

      if (!user) {
        return res.status(401).json({ error: 'User not found' });
      }

      if (requiredRoles.length > 0 && !requiredRoles.includes(user.role)) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }

      req.user = user;
      next();
    } catch (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expired' });
      }
      return res.status(401).json({ error: 'Invalid token' });
    }
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateToken,
  verifyToken,
  generateOTP,
  verifyOTP,
  createUser,
  getUserByEmail,
  getUserById,
  authMiddleware,
  ROLES,
  JWT_SECRET
};
