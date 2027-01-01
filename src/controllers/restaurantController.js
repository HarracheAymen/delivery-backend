const Restaurant = require('../models/Restaurant');
const MenuItem = require('../models/MenuItem');

const DEFAULT_COORDS = [7.3928, 35.7964]; // Aïn Beïda [longitude, latitude]

function normalizeAddressDetails(body, fallback = {}) {
  const raw = body.addressDetails;
  const streetOrLandmark =
    typeof raw === 'string'
      ? raw.trim()
      : raw?.streetOrLandmark?.trim() ||
        body.address?.trim() ||
        fallback.streetOrLandmark ||
        '';

  const city =
    (typeof raw === 'object' && raw?.city?.trim()) ||
    body.city?.trim() ||
    fallback.city ||
    'Aïn Beïda';

  return { streetOrLandmark, city };
}

function normalizeCategories(body, fallback = []) {
  if (Array.isArray(body.categories) && body.categories.length > 0) {
    return body.categories.map((c) => String(c).trim()).filter(Boolean);
  }
  if (body.category && String(body.category).trim()) {
    return [String(body.category).trim()];
  }
  return fallback.length > 0 ? fallback : ['Autre'];
}

function normalizeLocation(body, fallback) {
  const coords = body.location?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    Number.isFinite(Number(coords[0])) &&
    Number.isFinite(Number(coords[1]))
  ) {
    return {
      type: 'Point',
      coordinates: [Number(coords[0]), Number(coords[1])],
    };
  }
  if (fallback?.coordinates?.length === 2) {
    return fallback;
  }
  return { type: 'Point', coordinates: DEFAULT_COORDS };
}

// GET /api/restaurants (public/guest: only approved restaurants)
exports.listRestaurants = async (req, res) => {
  try {
    const restaurants = await Restaurant.find({ isApproved: true }).sort({ name: 1 });
    res.json({ success: true, restaurants });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// GET /api/restaurants/mine (owner's own restaurant, even if pending approval)
exports.getMine = async (req, res) => {
  try {
    const restaurant = await Restaurant.findOne({ owner: req.user.id });
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Aucun restaurant trouvé' });
    }
    const menu = await MenuItem.find({ restaurant: restaurant._id }).sort({ category: 1, name: 1 });
    res.json({ success: true, restaurant: { ...restaurant.toObject(), menu }, menu });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/restaurants (creates pending restaurant linked to req.user.id)
exports.createRestaurant = async (req, res) => {
  try {
    const existing = await Restaurant.findOne({ owner: req.user.id });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: 'Restaurant déjà existant',
        restaurant: existing,
      });
    }

    const { name, phone, coverImage, deliveryFee, prepTimeAverage, isOpen } = req.body;
    const categories = normalizeCategories(req.body);
    const addressDetails = normalizeAddressDetails(req.body);
    const location = normalizeLocation(req.body);

    const restaurant = await Restaurant.create({
      owner: req.user.id,
      name: name?.trim(),
      phone: phone?.trim() || req.user.phone || '',
      categories,
      addressDetails,
      location,
      coverImage: coverImage || '',
      image: coverImage || '',
      prepTimeAverage: Number.isFinite(Number(prepTimeAverage)) ? Number(prepTimeAverage) : 20,
      deliveryFee: Number.isFinite(Number(deliveryFee)) ? Number(deliveryFee) : 200,
      isOpen: isOpen !== false,
      isApproved: false, // Requires Admin approval before showing on HomeScreen
    });

    res.status(201).json({ success: true, restaurant });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// PATCH /api/restaurants/:id (owner edits their own profile; cannot self-approve)
exports.updateRestaurant = async (req, res) => {
  try {
    const restaurant = await Restaurant.findById(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant introuvable' });
    }
    const isOwner = String(restaurant.owner) === String(req.user.id);
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Accès refusé' });
    }

    if (req.body.name !== undefined) restaurant.name = String(req.body.name).trim();
    if (req.body.phone !== undefined) restaurant.phone = String(req.body.phone).trim();
    if (req.body.categories !== undefined || req.body.category !== undefined) {
      restaurant.categories = normalizeCategories(req.body, restaurant.categories);
    }
    if (req.body.addressDetails !== undefined || req.body.address !== undefined) {
      restaurant.addressDetails = normalizeAddressDetails(req.body, restaurant.addressDetails);
    }
    if (req.body.location !== undefined) {
      restaurant.location = normalizeLocation(req.body, restaurant.location);
    }
    if (req.body.prepTimeAverage !== undefined && Number.isFinite(Number(req.body.prepTimeAverage))) {
      restaurant.prepTimeAverage = Number(req.body.prepTimeAverage);
    }
    if (req.body.deliveryFee !== undefined && Number.isFinite(Number(req.body.deliveryFee))) {
      restaurant.deliveryFee = Number(req.body.deliveryFee);
    }
    if (req.body.isOpen !== undefined) {
      restaurant.isOpen = Boolean(req.body.isOpen);
    }
    if (req.body.coverImage !== undefined) {
      restaurant.coverImage = req.body.coverImage;
      if (!req.body.image) restaurant.image = req.body.coverImage;
    }
    if (req.body.image !== undefined) {
      restaurant.image = req.body.image;
    }

    await restaurant.save();
    res.json({ success: true, restaurant });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// GET /api/restaurants/:id
exports.getRestaurantById = async (req, res) => {
  try {
    const restaurant = await Restaurant.findById(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant introuvable' });
    }
    res.json({ success: true, restaurant });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// GET /api/restaurants/:id/menu
exports.getMenu = async (req, res) => {
  try {
    const items = await MenuItem.find({ restaurant: req.params.id }).sort({ category: 1, name: 1 });
    res.json({ success: true, items });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// POST /api/restaurants/:id/menu
exports.addMenuItem = async (req, res) => {
  try {
    const restaurant = await Restaurant.findById(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant introuvable' });
    }
    if (String(restaurant.owner) !== String(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Accès refusé' });
    }

    const { name, description, price, category, image, isAvailable } = req.body;
    const defaultCategory =
      (Array.isArray(restaurant.categories) && restaurant.categories[0]) || 'Menu';

    const item = await MenuItem.create({
      restaurant: restaurant._id,
      name: name?.trim(),
      description: description || '',
      price: Number(price),
      category: category || defaultCategory,
      image: image || '',
      isAvailable: isAvailable !== false,
    });

    res.status(201).json({ success: true, item });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};

// PATCH /api/restaurants/:id/menu/:itemId
exports.updateMenuItem = async (req, res) => {
  try {
    const restaurant = await Restaurant.findById(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant introuvable' });
    }
    if (String(restaurant.owner) !== String(req.user.id) && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Accès refusé' });
    }

    const allowed = ['name', 'description', 'price', 'category', 'image', 'isAvailable'];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updates[key] = key === 'price' ? Number(req.body[key]) : req.body[key];
      }
    }

    const item = await MenuItem.findOneAndUpdate(
      { _id: req.params.itemId, restaurant: restaurant._id },
      updates,
      { new: true }
    );
    if (!item) {
      return res.status(404).json({ success: false, message: 'Plat introuvable' });
    }

    res.json({ success: true, item });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
};