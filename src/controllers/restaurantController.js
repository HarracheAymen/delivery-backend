const Restaurant = require('../models/Restaurant');
const MenuItem = require('../models/MenuItem');

const FLAT_DELIVERY_FEE = 200;
const DEFAULT_RADIUS_KM = 10;

function haversineKm(coordsA, coordsB) {
  if (!Array.isArray(coordsA) || !Array.isArray(coordsB)) return null;
  if (coordsA.length !== 2 || coordsB.length !== 2) return null;

  const [lng1, lat1] = coordsA.map(Number);
  const [lng2, lat2] = coordsB.map(Number);
  if (![lng1, lat1, lng2, lat2].every(Number.isFinite)) return null;
  if ((lng1 === 0 && lat1 === 0) || (lng2 === 0 && lat2 === 0)) return null;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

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
    '';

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

function normalizeLocation(body, fallback = null) {
  const coords = body.location?.coordinates;
  if (Array.isArray(coords) && coords.length === 2) {
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    const valid =
      Number.isFinite(lng) &&
      Number.isFinite(lat) &&
      !(lng === 0 && lat === 0) &&
      lng >= -180 &&
      lng <= 180 &&
      lat >= -90 &&
      lat <= 90;

    if (valid) {
      return {
        type: 'Point',
        coordinates: [lng, lat],
      };
    }
  }
  if (fallback?.coordinates?.length === 2) {
    return fallback;
  }
  return null;
}

// GET /api/restaurants (public/guest: approved restaurants, optional GPS radius filter)
exports.listRestaurants = async (req, res) => {
  try {
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : NaN;
    const rawRadius =
      req.query.radiusKm !== undefined ? Number(req.query.radiusKm) : DEFAULT_RADIUS_KM;
    const radiusKm =
      Number.isFinite(rawRadius) && rawRadius > 0
        ? Math.min(rawRadius, 100)
        : DEFAULT_RADIUS_KM;

    const hasUserGps =
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180;

    const allApproved = await Restaurant.find({ isApproved: true }).lean();

    let restaurants;
    if (hasUserGps) {
      const userCoords = [lng, lat];
      restaurants = allApproved
        .map((r) => {
          const dist = haversineKm(userCoords, r.location?.coordinates);
          return {
            ...r,
            deliveryFee: FLAT_DELIVERY_FEE,
            distanceKm: dist !== null ? Number(dist.toFixed(2)) : null,
          };
        })
        .filter((r) => r.distanceKm !== null && r.distanceKm <= radiusKm)
        .sort((a, b) => {
          const aOpen = a.isOpen !== false ? 1 : 0;
          const bOpen = b.isOpen !== false ? 1 : 0;
          if (aOpen !== bOpen) return bOpen - aOpen;
          if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
    } else {
      restaurants = allApproved
        .map((r) => ({ ...r, deliveryFee: FLAT_DELIVERY_FEE }))
        .sort((a, b) => {
          const aOpen = a.isOpen !== false ? 1 : 0;
          const bOpen = b.isOpen !== false ? 1 : 0;
          if (aOpen !== bOpen) return bOpen - aOpen;
          return String(a.name || '').localeCompare(String(b.name || ''));
        });
    }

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

    const { name, phone, coverImage, prepTimeAverage, isOpen } = req.body;
    const categories = normalizeCategories(req.body);
    const addressDetails = normalizeAddressDetails(req.body);
    const location = normalizeLocation(req.body);

    if (!location) {
      return res.status(400).json({
        success: false,
        message: 'Position GPS requise pour créer votre boutique.',
      });
    }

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
      deliveryFee: FLAT_DELIVERY_FEE,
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
      const nextLoc = normalizeLocation(req.body, restaurant.location);
      if (nextLoc) restaurant.location = nextLoc;
    }
    if (req.body.prepTimeAverage !== undefined && Number.isFinite(Number(req.body.prepTimeAverage))) {
      restaurant.prepTimeAverage = Number(req.body.prepTimeAverage);
    }
    restaurant.deliveryFee = FLAT_DELIVERY_FEE;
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