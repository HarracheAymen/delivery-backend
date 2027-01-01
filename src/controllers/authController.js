const User = require('../models/User');
const jwt = require('jsonwebtoken');

const MAX_LOGIN_ATTEMPTS = 3;
const LOCK_DURATION_MS = 2 * 60 * 1000; // 2 minutes

const generateToken = (userId, role) => {
  return jwt.sign({ id: userId, role }, process.env.JWT_SECRET, {
    expiresIn: '30d',
  });
};

const normalizePhone = (phone) => String(phone || '').replace(/\s+/g, '').trim();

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
    const { fullName, name, phone, password, role } = req.body;
    const cleanName = String(fullName || name || '').trim();
    const cleanPhone = normalizePhone(phone);
    const allowedSignupRoles = ['customer', 'restaurant_owner', 'courier', 'driver'];
    const selectedRole = role || 'customer';

    if (!cleanName || !cleanPhone || !password) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_FIELDS',
        message: 'Veuillez renseigner le nom, le téléphone et le mot de passe.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        code: 'WEAK_PASSWORD',
        message: 'Le mot de passe doit contenir au moins 6 caractères.',
      });
    }

    if (!allowedSignupRoles.includes(selectedRole)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_ROLE',
        message: 'Rôle non autorisé lors de l’inscription.',
      });
    }

    const existingUser = await User.findOne({ phone: cleanPhone });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        code: 'PHONE_EXISTS',
        message: 'Ce numéro de téléphone est déjà inscrit.',
      });
    }

    const user = await User.create({
      fullName: cleanName,
      phone: cleanPhone,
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
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        code: 'PHONE_EXISTS',
        message: 'Ce numéro de téléphone est déjà inscrit.',
      });
    }
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: error.message,
      });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// 2. LOGIN: POST /api/auth/login
const login = async (req, res) => {
  try {
    const { phone, password } = req.body;
    const rawTrimmedPhone = String(phone || '').trim();
    const cleanPhone = normalizePhone(phone);

    if (!cleanPhone || !password) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_FIELDS',
        message: 'Veuillez renseigner le téléphone et le mot de passe.',
      });
    }

    let user = await User.findOne({ phone: cleanPhone });
    if (!user && rawTrimmedPhone && rawTrimmedPhone !== cleanPhone) {
      user = await User.findOne({ phone: rawTrimmedPhone });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Aucun compte trouvé avec ce numéro de téléphone.',
      });
    }

    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_DISABLED',
        message: 'Ce compte est désactivé. Contactez l’administration.',
      });
    }

    // Check if account is temporarily locked
    if (user.lockUntil && new Date(user.lockUntil).getTime() > Date.now()) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((new Date(user.lockUntil).getTime() - Date.now()) / 1000)
      );
      return res.status(429).json({
        success: false,
        code: 'ACCOUNT_LOCKED',
        retryAfterSeconds,
        message: `Trop de tentatives. Réessayez dans ${retryAfterSeconds}s ou réinitialisez votre mot de passe.`,
      });
    }

    const isMatch = await user.matchPassword(String(password));
    if (!isMatch) {
      const nextAttempts = (user.failedLoginAttempts || 0) + 1;

      if (nextAttempts >= MAX_LOGIN_ATTEMPTS) {
        const lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        await User.updateOne(
          { _id: user._id },
          { $set: { failedLoginAttempts: 0, lockUntil } }
        );

        const retryAfterSeconds = Math.ceil(LOCK_DURATION_MS / 1000);
        return res.status(429).json({
          success: false,
          code: 'ACCOUNT_LOCKED',
          retryAfterSeconds,
          remainingAttempts: 0,
          message:
            '3 tentatives échouées. Compte bloqué 2 minutes — utilisez « Mot de passe oublié » si besoin.',
        });
      }

      await User.updateOne(
        { _id: user._id },
        { $set: { failedLoginAttempts: nextAttempts, lockUntil: null } }
      );

      const remainingAttempts = MAX_LOGIN_ATTEMPTS - nextAttempts;
      return res.status(401).json({
        success: false,
        code: 'WRONG_PASSWORD',
        remainingAttempts,
        message: `Mot de passe incorrect. Il vous reste ${remainingAttempts} tentative(s).`,
      });
    }

    // Reset lock & failed attempts on successful login
    if ((user.failedLoginAttempts || 0) > 0 || user.lockUntil) {
      await User.updateOne(
        { _id: user._id },
        { $set: { failedLoginAttempts: 0, lockUntil: null } }
      );
    }

    const token = generateToken(user._id, user.role);

    res.json({
      success: true,
      token,
      user: formatUser(user),
    });
  } catch (error) {
    console.error('[LOGIN ERROR]', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// 3. ME: GET /api/auth/me (refreshes approval status / profile)
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Utilisateur introuvable.',
      });
    }
    res.json({ success: true, user: formatUser(user) });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 4. CHANGE PASSWORD: POST /api/auth/change-password
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        code: 'WEAK_PASSWORD',
        message: 'Le nouveau mot de passe doit contenir au moins 6 caractères.',
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Utilisateur introuvable.',
      });
    }

    // If not a forced reset from Admin, verify current password first
    if (!user.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({
          success: false,
          code: 'MISSING_FIELDS',
          message: 'Veuillez saisir votre mot de passe actuel.',
        });
      }
      const isMatch = await user.matchPassword(currentPassword);
      if (!isMatch) {
        return res.status(401).json({
          success: false,
          code: 'WRONG_PASSWORD',
          message: 'Mot de passe actuel incorrect.',
        });
      }
    }

    user.password = String(newPassword);
    user.mustChangePassword = false;
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();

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

module.exports = { register, login, getMe, changePassword };