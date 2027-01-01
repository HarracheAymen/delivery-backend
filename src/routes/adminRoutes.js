const express = require('express');
const router = express.Router();
const {
  getOrdersOverview,
  listAllRestaurants,
  updateRestaurantApproval,
  listAllCouriers,
  updateCourierApproval,
  resetUserTempPassword,
} = require('../controllers/adminController');

const { protect, authorize } = require('../middleware/authMiddleware');

router.use(protect, authorize('admin'));

router.get('/orders', getOrdersOverview);
router.get('/restaurants', listAllRestaurants);
router.patch('/restaurants/:id', updateRestaurantApproval);
router.get('/couriers', listAllCouriers);
router.patch('/couriers/:id', updateCourierApproval);
router.post('/users/:userId/reset-password', resetUserTempPassword);

module.exports = router;