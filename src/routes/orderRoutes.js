const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/authMiddleware');
const {
  getOrders,
  getOrderById,
  createOrder,
  acceptOrderByDriver,
  updateOrderStatus,
} = require('../controllers/orderController');

// Toutes les routes /api/orders nécessitent un JWT valide
router.use(protect);

router.get('/', getOrders);
router.get('/:id', getOrderById);
router.post('/', authorize('customer', 'admin'), createOrder);
router.patch('/:id/accept', authorize('courier', 'driver', 'admin'), acceptOrderByDriver);
router.patch(
  '/:id/status',
  authorize('restaurant_owner', 'courier', 'driver', 'customer', 'admin'),
  updateOrderStatus
);

module.exports = router;