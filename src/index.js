require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const connectDB = require('./config/db');

const authRoutes = require('./routes/authRoutes');
const orderRoutes = require('./routes/orderRoutes');
const restaurantRoutes = require('./routes/restaurantRoutes');
const Order = require('./models/Order');
const Restaurant = require('./models/Restaurant');
const User = require('./models/User');

const app = express();
const server = http.createServer(app);

// Initialisation Socket.io
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PATCH'],
  },
});

// Connexion MongoDB
connectDB();

// Middlewares
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Injecter `io` à la fois dans `app` et dans `req.io` (AVANT les routes)
app.set('io', io);
app.use((req, res, next) => {
  req.io = io;
  next();
});

const adminRoutes = require('./routes/adminRoutes');

// ... existing app.use(express.json()) and other routes
app.use('/api/admin', adminRoutes);
// Routes API
app.use('/api/auth', authRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/restaurants', restaurantRoutes);

// Authentification JWT pour Socket.IO
io.use(async (socket, next) => {
  try {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');

    if (!token) {
      return next(new Error('Authentification requise'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select('role');
    if (!user) {
      return next(new Error('Utilisateur introuvable'));
    }

    socket.user = { id: user._id.toString(), role: user.role };
    next();
  } catch (err) {
    next(new Error('Token invalide ou expiré'));
  }
});

// Événements WebSocket sécurisés
io.on('connection', async (socket) => {
  console.log(`⚡ Socket connecté: ${socket.id} (${socket.user.role})`);

  try {
    const { id, role } = socket.user;

    if (role === 'courier' || role === 'driver' || role === 'admin') {
      socket.join('couriers_active');
    }

    if (role === 'restaurant_owner') {
      const owned = await Restaurant.find({ owner: id }).select('_id');
      owned.forEach((r) => socket.join(`restaurant_${r._id}`));
    }
  } catch (err) {
    console.error('Socket auto-join error:', err.message);
  }

  socket.on('order:join', async (orderId) => {
    try {
      if (!orderId) return;
      const order = await Order.findById(orderId)
        .select('customer driver restaurant status')
        .populate('restaurant', 'owner');
      if (!order) return;

      const { id, role } = socket.user;
      const isCourier = role === 'courier' || role === 'driver';
      const canJoin =
        role === 'admin' ||
        String(order.customer) === id ||
        (isCourier && (order.status === 'PLACED' || String(order.driver) === id)) ||
        (role === 'restaurant_owner' && String(order.restaurant?.owner) === id);

      if (canJoin) {
        socket.join(`order_${orderId}`);
      }
    } catch (err) {
      console.error('order:join error:', err.message);
    }
  });

  socket.on('order:leave', (orderId) => {
    if (orderId) socket.leave(`order_${orderId}`);
  });

  socket.on('restaurant:join', async (restaurantId) => {
    try {
      if (!restaurantId) return;
      const restaurant = await Restaurant.findById(restaurantId).select('owner');
      if (!restaurant) return;

      if (socket.user.role === 'admin' || String(restaurant.owner) === socket.user.id) {
        socket.join(`restaurant_${restaurantId}`);
      }
    } catch (err) {
      console.error('restaurant:join error:', err.message);
    }
  });

  socket.on('restaurant:leave', (restaurantId) => {
    if (restaurantId) socket.leave(`restaurant_${restaurantId}`);
  });

  socket.on('disconnect', () => {
    console.log('❌ Client déconnecté:', socket.id);
  });
});

const PORT = process.env.PORT || 5050;
server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});