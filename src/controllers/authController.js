const User = require('../models/User');
const jwt = require('jsonwebtoken');

const generateToken = (userId, role) => {
  return jwt.sign({ id: userId, role }, process.env.JWT_SECRET, {
    expiresIn: '30d',
  });
};

const formatUser = (user) => {
  const isCourier = ['courier', 'driver'].includes(user.role);
  const isApproved =
    typeof user.isApproved === 'boolean' ? user.isApproved : !isCourier;

  return {
    id: user._id,
    _id: user._id,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    isApproved,
    mustChangePassword: Boolean(user.mustChangePassword),
  };
};

// 1. REGISTER: POST /api/auth/register
const register = async (req, res) => {
  try {
    const { fullName, phone, password, role } = req.body;
    const allowedSignupRoles = ['customer', 'restaurant_owner', 'courier', 'driver'];
    const selectedRole = role || 'customer';

    if (!allowedSignupRoles.includes(selectedRole)) {
      return res.status(400).json({
        success: false,
        message: 'Rôle non autorisé lors de l’inscription.',
      });
    }

    const user = await User.create({
      fullName,
      phone,
      password,
      role: selectedRole,
      isApproved: !['courier', 'driver'].includes(selectedRole),
    });

    const token = generateToken(user._id, user.role);

    res.status(201).json({
      success: true,
      token,
      user: formatUser(user),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 2. LOGIN: POST /api/auth/login
const login = async (req, res) => {
  try {
    const { phone, password } = req.body;

    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        message: 'Veuillez renseigner le téléphone et le mot de passe.',
      });
    }

    const user = await User.findOne({ phone });
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Identifiants incorrects.',
      });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Identifiants incorrects.',
      });
    }

    const token = generateToken(user._id, user.role);

    res.json({
      success: true,
      token,
      user: formatUser(user),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 3. ME: GET /api/auth/me (refreshes approval status / profile)
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Utilisateur introuvable.' });
    }
    res.json({ success: true, user: formatUser(user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = { register, login, getMe };