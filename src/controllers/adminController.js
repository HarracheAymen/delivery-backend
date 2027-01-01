const crypto = require('crypto');
const Order = require('../models/Order');
const User = require('../models/User');
const Restaurant = require('../models/Restaurant');

const getStartOfRange = (range = 'today') => {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (range === '7d' || range === '7days') {
    start.setDate(start.getDate() - 6);
  }
  return start;
};

// GET /api/admin/orders?range=today|7d
const getOrdersOverview = async (req, res) => {
  try {
    const range = req.query.range === '7d' ? '7d' : 'today';
    const startDate = getStartOfRange(range);

    const filter = { createdAt: { $gte: startDate } };
    if (req.query.status) {
      filter.status = req.query.status;
    }

    const orders = await Order.find(filter)
      .populate('restaurant', 'name orderMode isOpen')
      .populate('customer', 'fullName phone')
      .populate('driver', 'fullName phone')
      .sort({ createdAt: -1 });

    let totalOrders = orders.length;
    let deliveredCount = 0;
    let cancelledCount = 0;
    let noShowCount = 0;
    let codCollected = 0;
    let subtotalSum = 0;
    let serviceFeeSum = 0;
    let deliveryFeeSum = 0;

    for (const order of orders) {
      const subtotal = Number(order.pricing?.subtotal) || 0;
      const serviceFee = Number(order.pricing?.serviceFee) || 0;
      const deliveryFee = Number(order.pricing?.deliveryFee) || 0;

      if (order.status === 'DELIVERED') {
        deliveredCount += 1;
        subtotalSum += subtotal;
        serviceFeeSum += serviceFee;
        deliveryFeeSum += deliveryFee;
        if (order.payment?.method === 'COD' || order.payment?.isPaid) {
          codCollected += Number(order.pricing?.totalAmount) || 0;
        }
      } else if (order.status === 'CANCELLED') {
        cancelledCount += 1;
        if (order.cancellation?.isNoShow) {
          noShowCount += 1;
        }
      }
    }

    res.json({
      success: true,
      range,
      from: startDate,
      summary: {
        totalOrders,
        deliveredCount,
        cancelledCount,
        noShowCount,
        codCollected,
        subtotalSum,
        serviceFeeSum,
        deliveryFeeSum,
      },
      orders,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/admin/restaurants (returns ALL restaurants: pending + approved)
const listAllRestaurants = async (req, res) => {
  try {
    const restaurants = await Restaurant.find()
      .populate('owner', 'fullName phone email')
      .sort({ isApproved: 1, createdAt: -1 });
    res.json({ success: true, restaurants });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/admin/restaurants/:id
const updateRestaurantApproval = async (req, res) => {
  try {
    const { isApproved, isOpen, orderMode, commissionRate } = req.body;
    const updates = {};

    if (typeof isApproved === 'boolean') updates.isApproved = isApproved;
    if (typeof isOpen === 'boolean') updates.isOpen = isOpen;
    if (orderMode === 'app_partner' || orderMode === 'courier_direct') {
      updates.orderMode = orderMode;
    }
    if (typeof commissionRate === 'number' && commissionRate >= 0 && commissionRate <= 100) {
      updates.commissionRate = commissionRate;
    }

    const restaurant = await Restaurant.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true }
    );

    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found.' });
    }

    res.json({ success: true, restaurant });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/admin/couriers (returns ALL couriers/drivers: pending first)
const listAllCouriers = async (req, res) => {
  try {
    const couriers = await User.find({ role: { $in: ['courier', 'driver'] } })
      .select('-password')
      .sort({ isApproved: 1, createdAt: -1 });

    res.json({ success: true, couriers });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// PATCH /api/admin/couriers/:id
const updateCourierApproval = async (req, res) => {
  try {
    const { isApproved } = req.body;
    if (typeof isApproved !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'isApproved (boolean) est requis.',
      });
    }

    const courier = await User.findOneAndUpdate(
      { _id: req.params.id, role: { $in: ['courier', 'driver'] } },
      { $set: { isApproved } },
      { new: true }
    ).select('-password');

    if (!courier) {
      return res.status(404).json({ success: false, message: 'Livreur introuvable.' });
    }

    res.json({ success: true, courier });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/admin/users/:userId/reset-password
const resetUserTempPassword = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const tempPassword = crypto.randomBytes(4).toString('hex');
    user.password = tempPassword;
    user.mustChangePassword = true;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;

    await user.save();

    res.json({
      success: true,
      message: 'Temporary password generated. Share it with the user and require a change on login.',
      user: {
        id: user._id,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        mustChangePassword: user.mustChangePassword,
      },
      tempPassword,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getOrdersOverview,
  listAllRestaurants,
  updateRestaurantApproval,
  listAllCouriers,
  updateCourierApproval,
  resetUserTempPassword,
};