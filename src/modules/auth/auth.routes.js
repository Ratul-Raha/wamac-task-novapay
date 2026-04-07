const express = require('express');
const {
  createUser,
  getUserByEmail,
  generateToken,
  verifyPassword,
  generateOTP,
  verifyOTP
} = require('./auth.middleware');

const router = express.Router();

router.post('/register', async (req, res) => {
  try {
    const { email, password, role, accountId } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const existing = await getUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const user = await createUser({ email, password, role, accountId });
    const token = generateToken(user);

    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role
      },
      token
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const user = await getUserByEmail(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = generateToken(user);

    res.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        accountId: user.account_id
      },
      token
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/otp/generate', async (req, res) => {
  try {
    const { userId } = req.body;
    
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    
    const otp = await generateOTP(userId);
    
    res.json({
      message: 'OTP sent successfully',
      otp: otp,
      expiresIn: 300
    });
  } catch (err) {
    console.error('OTP generate error:', err);
    res.status(500).json({ error: 'Failed to generate OTP' });
  }
});

router.post('/otp/verify', async (req, res) => {
  try {
    const { userId, otp } = req.body;
    
    if (!userId || !otp) {
      return res.status(400).json({ error: 'userId and otp are required' });
    }
    
    const isValid = await verifyOTP(userId, otp);
    
    if (!isValid) {
      return res.status(401).json({ error: 'Invalid or expired OTP' });
    }
    
    res.json({
      message: 'OTP verified successfully',
      verified: true
    });
  } catch (err) {
    console.error('OTP verify error:', err);
    res.status(500).json({ error: 'Failed to verify OTP' });
  }
});

module.exports = router;
