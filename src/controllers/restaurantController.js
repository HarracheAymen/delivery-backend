const Restaurant = require('../models/Restaurant');
const MenuItem = require('../models/MenuItem');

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
    res.json({ success: true, restaurant: { ...restaurant.toObject(), menu } });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// POST /api/restaurants (creates pending restaurant linked to req.user.id)
exports.createRestaurant = async (req, res) => {
  try {
    const existing = await Restaurant.findOne({ owner: req.user.id });
    if (existing) {
      return res.status(409).json({ success: false, message: 'Restaurant déjà existant', restaurant: existing });
    }

    const { name, category, address, coverImage, deliveryFee, isOpen } = req.body;
    const restaurant = await Restaurant.create({
      owner: req.user.id,
      name,
      category,
      address,
      coverImage,
      image: coverImage,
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

    const allowed = ['name', 'category', 'address', 'coverImage', 'image', 'deliveryFee', 'isOpen'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        restaurant[key] = req.body[key];
      }
    }
    if (req.body.coverImage !== undefined && !req.body.image) {
      restaurant.image = req.body.coverImage;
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

    const { name, description, price, category, isAvailable } = req.body;
    const item = await MenuItem.create({
      restaurant: restaurant._id,
      name,
      description: description || '',
      price: Number(price),
      category: category || restaurant.category || 'Menu',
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

    const item = await MenuItem.findOneAndUpdate(
      { _id: req.params.itemId, restaurant: restaurant._id },
      req.body,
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