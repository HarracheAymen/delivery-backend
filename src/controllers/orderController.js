const Order = require('../models/Order');
const Restaurant = require('../models/Restaurant');
const User = require('../models/User');

const DEFAULT_DELIVERY_FEE = 200;
const SERVICE_FEE_RATE = 0.1;
const SERVICE_FEE_CAP = 250;
const DEFAULT_COORDS = [7.3928, 35.7964]; // Aïn Beïda [longitude, latitude]

const ORDER_POPULATE = [
  {
    path: 'restaurant',
    select: 'name owner phone addressDetails location prepTimeAverage orderMode isOpen',
    populate: { path: 'owner', select: 'fullName phone' },
  },
  { path: 'customer', select: 'fullName phone' },
  { path: 'driver', select: 'fullName phone' },
];

const isCourierRole = (role) => role === 'courier' || role === 'driver';

const VALID_TRANSITIONS = {
  PLACED: ['CANCELLED'], // PREPARING happens strictly via PATCH /:id/accept
  PREPARING: ['FOOD_READY', 'CANCELLED'],
  FOOD_READY: ['PICKED_UP', 'CANCELLED'],
  PICKED_UP: ['ARRIVED', 'CANCELLED'],
  ARRIVED: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

const ROLE_ALLOWED_STATUSES = {
  restaurant_owner: ['FOOD_READY', 'CANCELLED'],
  courier: ['PICKED_UP', 'ARRIVED', 'DELIVERED', 'CANCELLED'],
  driver: ['PICKED_UP', 'ARRIVED', 'DELIVERED', 'CANCELLED'],
  customer: ['CANCELLED'],
  admin: ['FOOD_READY', 'PICKED_UP', 'ARRIVED', 'DELIVERED', 'CANCELLED'],
};

const ensureApprovedCourier = async (req, res) => {
  if (!isCourierRole(req.user.role)) return true;

  const courier = await User.findById(req.user.id).select('isApproved');
  if (!courier || courier.isApproved !== true) {
    res.status(403).json({
      success: false,
      code: 'COURIER_NOT_APPROVED',
      message: 'Votre compte livreur est en attente de validation par l’administrateur.',
    });
    return false;
  }
  return true;
};

const normalizeDeliveryAddress = (raw) => {
  const landmark =
    typeof raw === 'string'
      ? raw.trim()
      : String(raw?.landmark || raw?.address || '').trim();

  const label =
    typeof raw === 'object' && raw?.label ? String(raw.label).trim() : 'Maison';

  const coords = raw?.location?.coordinates || raw?.coordinates;
  const lng = Array.isArray(coords) ? Number(coords[0]) : NaN;
  const lat = Array.isArray(coords) ? Number(coords[1]) : NaN;

  const hasValidCoords =
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    !(lng === 0 && lat === 0) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90;

  return {
    label,
    landmark,
    isExactGps:
      typeof raw?.isExactGps === 'boolean' ? raw.isExactGps && hasValidCoords : hasValidCoords,
    location: {
      type: 'Point',
      coordinates: hasValidCoords ? [lng, lat] : DEFAULT_COORDS,
    },
  };
};

const calculatePricing = (items = [], deliveryFee = DEFAULT_DELIVERY_FEE) => {
  const subtotal = items.reduce((sum, item) => {
    const unitPrice = Number(item.price) || 0;
    const quantity = Number(item.quantity) || 1;
    const optionsTotal = Array.isArray(item.selectedOptions)
      ? item.selectedOptions.reduce((optSum, opt) => optSum + (Number(opt.extraPrice) || 0), 0)
      : 0;
    return sum + (unitPrice + optionsTotal) * quantity;
  }, 0);

  const rawServiceFee = Math.round(subtotal * SERVICE_FEE_RATE);
  const serviceFee = Math.min(rawServiceFee, SERVICE_FEE_CAP);
  const safeDeliveryFee = Number.isFinite(Number(deliveryFee))
    ? Number(deliveryFee)
    : DEFAULT_DELIVERY_FEE;
  const totalAmount = subtotal + serviceFee + safeDeliveryFee;

  return {
    subtotal,
    serviceFee,
    deliveryFee: safeDeliveryFee,
    totalAmount,
  };
};

// 1. Lister les commandes selon le rôle connecté
const getOrders = async (req, res) => {
  try {
    if (!(await ensureApprovedCourier(req, res))) return;

    let filter = {};

    if (req.user.role === 'customer') {
      filter = { customer: req.user.id };
    } else if (isCourierRole(req.user.role)) {
      filter = { $or: [{ status: 'PLACED' }, { driver: req.user.id }] };
    } else if (req.user.role === 'restaurant_owner') {
      const owned = await Restaurant.find({ owner: req.user.id }).select('_id');
      filter = { restaurant: { $in: owned.map((r) => r._id) } };
    }

    const orders = await Order.find(filter)
      .populate(ORDER_POPULATE)
      .sort({ createdAt: -1 });

    res.json({ success: true, orders });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 2. Récupérer une commande par ID (avec vérification d'accès)
const getOrderById = async (req, res) => {
  try {
    if (!(await ensureApprovedCourier(req, res))) return;

    const order = await Order.findById(req.params.id).populate(ORDER_POPULATE);

    if (!order) {
      return res.status(404).json({ success: false, message: 'Commande introuvable' });
    }

    const uid = String(req.user.id);
    const isOwnerCustomer = String(order.customer?._id || order.customer) === uid;
    const isAssignedDriver = String(order.driver?._id || order.driver) === uid;
    const isRestaurantOwner =
      String(order.restaurant?.owner?._id || order.restaurant?.owner) === uid;

    const canView =
      req.user.role === 'admin' ||
      isOwnerCustomer ||
      (isCourierRole(req.user.role) && (order.status === 'PLACED' || isAssignedDriver)) ||
      (req.user.role === 'restaurant_owner' && isRestaurantOwner);

    if (!canView) {
      return res.status(403).json({ success: false, message: 'Accès refusé à cette commande.' });
    }

    res.json({ success: true, order });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// 3. Créer une nouvelle commande (Client identifié via JWT)
const createOrder = async (req, res) => {
  try {
    const { restaurant, items, deliveryAddress, pricing, payment, notes } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Le panier est vide.' });
    }

    const normalizedAddress = normalizeDeliveryAddress(deliveryAddress);
    if (!normalizedAddress.landmark) {
      return res.status(400).json({
        success: false,
        message: 'Veuillez indiquer votre adresse ou point de repère.',
      });
    }

    const restaurantDoc = await Restaurant.findById(restaurant);
    if (!restaurantDoc) {
      return res.status(404).json({ success: false, message: 'Restaurant introuvable' });
    }

    if (restaurantDoc.isOpen === false) {
      return res.status(400).json({
        success: false,
        message: 'Ce restaurant est actuellement fermé.',
      });
    }

    const computedPricing = calculatePricing(
      items,
      pricing?.deliveryFee ?? restaurantDoc.deliveryFee
    );
    const orderMode = restaurantDoc.orderMode || 'courier_direct';

    const newOrder = new Order({
      customer: req.user.id,
      restaurant: restaurantDoc._id,
      orderMode,
      items,
      deliveryAddress: normalizedAddress,
      pricing: computedPricing,
      payment: {
        method: payment?.method === 'BARIDIMOB' ? 'BARIDIMOB' : 'COD',
        isPaid: false,
      },
      notes: notes || '',
      status: 'PLACED',
    });

    const savedOrder = await newOrder.save();
    const io = req.app.get('io');

    if (io) {
      io.to('couriers_active').emit('order:new_available', {
        orderId: savedOrder._id,
        restaurant: savedOrder.restaurant,
        orderMode: savedOrder.orderMode,
        deliveryAddress: savedOrder.deliveryAddress,
        pricing: savedOrder.pricing,
      });

      io.to(`restaurant_${savedOrder.restaurant}`).emit('order:incoming', {
        orderId: savedOrder._id,
        items: savedOrder.items,
        status: 'AWAITING_DRIVER',
      });
    }

    res.status(201).json({ success: true, order: savedOrder });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 4. Un livreur accepte la commande -> Déclenche la cuisine (atomique)
const acceptOrderByDriver = async (req, res) => {
  try {
    if (!(await ensureApprovedCourier(req, res))) return;

    const { id } = req.params;
    const driverId = req.user.id;

    const order = await Order.findOneAndUpdate(
      { _id: id, status: 'PLACED' },
      { $set: { driver: driverId, status: 'PREPARING' } },
      { new: true }
    ).populate(ORDER_POPULATE);

    if (!order) {
      const exists = await Order.exists({ _id: id });
      if (!exists) {
        return res.status(404).json({ success: false, message: 'Commande introuvable' });
      }
      return res.status(400).json({
        success: false,
        message: 'Cette commande a déjà été prise par un autre livreur !',
      });
    }

    const io = req.app.get('io');
    const restaurantId = order.restaurant?._id || order.restaurant;

    if (io) {
      io.to(`restaurant_${restaurantId}`).emit('kitchen:start_cooking', {
        orderId: order._id,
        driverId,
        items: order.items,
      });

      io.to(`order_${order._id}`).emit('order:status_updated', {
        orderId: order._id,
        status: 'PREPARING',
        driverId,
      });

      io.to('couriers_active').emit('order:taken', { orderId: order._id });
    }

    res.json({ success: true, message: 'Course acceptée avec succès', order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// 5. Mettre à jour les étapes suivantes avec contrôle de rôle et de transition
const updateOrderStatus = async (req, res) => {
  try {
    if (!(await ensureApprovedCourier(req, res))) return;

    const { id } = req.params;
    const { status, cancellationReason, isNoShow } = req.body;

    const allowedForRole = ROLE_ALLOWED_STATUSES[req.user.role] || [];
    if (!allowedForRole.includes(status)) {
      return res.status(403).json({
        success: false,
        message: 'Vous n’êtes pas autorisé à appliquer ce statut.',
      });
    }

    const order = await Order.findById(id).populate(ORDER_POPULATE);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Commande introuvable' });
    }

    const uid = String(req.user.id);
    if (req.user.role === 'restaurant_owner') {
      const ownerId = order.restaurant?.owner?._id || order.restaurant?.owner;
      if (String(ownerId) !== uid) {
        return res.status(403).json({
          success: false,
          message: 'Action non autorisée pour ce restaurant.',
        });
      }
    }
    if (isCourierRole(req.user.role)) {
      const assignedDriverId = order.driver?._id || order.driver;
      if (String(assignedDriverId) !== uid) {
        return res.status(403).json({
          success: false,
          message: 'Cette course n’est pas assignée à votre compte.',
        });
      }
    }
    if (req.user.role === 'customer') {
      const customerId = order.customer?._id || order.customer;
      if (String(customerId) !== uid || order.status !== 'PLACED') {
        return res.status(403).json({
          success: false,
          message: 'Vous pouvez uniquement annuler vos commandes en attente d’un livreur.',
        });
      }
    }

    const nextAllowed = VALID_TRANSITIONS[order.status] || [];
    if (!nextAllowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Transition invalide : ${order.status} → ${status}`,
      });
    }

    order.status = status;

    if (status === 'DELIVERED') {
      if (!order.payment) order.payment = {};
      order.payment.isPaid = true;
    }

    if (status === 'CANCELLED') {
      order.cancellation = {
        reason: typeof cancellationReason === 'string' ? cancellationReason.trim() : '',
        isNoShow: Boolean(isNoShow),
      };
    }

    await order.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`order_${order._id}`).emit('order:status_updated', {
        orderId: order._id,
        status: order.status,
      });
    }

    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getOrders,
  getOrderById,
  createOrder,
  acceptOrderByDriver,
  updateOrderStatus,
};