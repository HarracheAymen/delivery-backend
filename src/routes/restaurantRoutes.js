const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/restaurantController');
const { protect } = require('../middleware/authMiddleware');

// Public / guest routes (returns only approved restaurants)
router.get('/', ctrl.listRestaurants);

// Authenticated owner routes (MUST be placed before /:id)
router.get('/mine', protect, ctrl.getMine);
router.post('/', protect, ctrl.createRestaurant);

// Single restaurant & profile update
router.get('/:id', ctrl.getRestaurantById);
router.patch('/:id', protect, ctrl.updateRestaurant);

// Menu routes
router.get('/:id/menu', ctrl.getMenu);
router.post('/:id/menu', protect, ctrl.addMenuItem);
router.patch('/:id/menu/:itemId', protect, ctrl.updateMenuItem);

module.exports = router;