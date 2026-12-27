require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const connectDB = require('./config/db');

const authRoutes = require('./routes/authRoutes');
const orderRoutes = require('./routes/orderRoutes');
const restaurantRoutes = require('./routes/restaurantRoutes');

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
app.use(express.json());

// Injecter `io` à la fois dans `app` et dans `req.io` (AVANT les routes)
app.set('io', io);
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Routes API
app.use('/api/auth', authRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/restaurants', restaurantRoutes);

// Événements WebSocket
io.on('connection', (socket) => {
  console.log('⚡ Client connecté via Socket:', socket.id);

  socket.on('order:join', (orderId) => {
    if (orderId) {
      socket.join(`order_${orderId}`);
      console.log(`📦 Socket ${socket.id} joined room order_${orderId}`);
    }
  });

  socket.on('order:leave', (orderId) => {
    if (orderId) {
      socket.leave(`order_${orderId}`);
    }
  });

  socket.on('restaurant:join', (restaurantId) => {
    if (restaurantId) {
      socket.join(`restaurant_${restaurantId}`);
      console.log(`🍽️ Socket ${socket.id} joined room restaurant_${restaurantId}`);
    }
  });

  socket.on('restaurant:leave', (restaurantId) => {
    if (restaurantId) {
      socket.leave(`restaurant_${restaurantId}`);
    }
  });

  socket.on('disconnect', () => {
    console.log('❌ Client déconnecté:', socket.id);
  });
});

const PORT = process.env.PORT || 5050;
server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});