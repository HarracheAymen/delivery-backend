const express = require('express');
const router = express.Router();
const {
  getOrders,
  getOrderById,
  createOrder,
  acceptOrderByDriver,
  updateOrderStatus,
} = require('../controllers/orderController');

router.get('/', getOrders);
router.get('/:id', getOrderById);
router.post('/', createOrder);
router.patch('/:id/accept', acceptOrderByDriver);
router.patch('/:id/status', updateOrderStatus);

module.exports = router;