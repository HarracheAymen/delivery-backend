require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const Restaurant = require('./src/models/Restaurant');
const MenuItem = require('./src/models/MenuItem');

const runSeed = async () => {
  try {
    await connectDB();

    const existingCount = await Restaurant.countDocuments();
    if (existingCount > 0) {
      console.log(`ℹ️ ${existingCount} restaurant(s) already exist. Seed skipped.`);
      process.exit(0);
    }

    const owner = await User.findOne();
    if (!owner) {
      console.log('❌ No user found in DB. Register an account in the app first.');
      process.exit(1);
    }

    const [pizzeria, tacos] = await Restaurant.insertMany([
      {
        owner: owner._id,
        name: 'Pizzeria El Bahdja (Test)',
        phone: '0550000001',
        isOpen: true,
        prepTimeAverage: 20,
        location: { type: 'Point', coordinates: [7.3928, 35.7964] }, // ~Aïn Beïda [lng, lat]
        addressDetails: {
          city: 'Aïn Beïda',
          streetOrLandmark: 'Près de la poste centrale',
        },
        categories: ['Pizza', 'Fast Food'],
      },
      {
        owner: owner._id,
        name: 'Tacos du Centre (Test)',
        phone: '0550000002',
        isOpen: true,
        prepTimeAverage: 15,
        location: { type: 'Point', coordinates: [7.395, 35.798] }, // ~Aïn Beïda [lng, lat]
        addressDetails: {
          city: 'Aïn Beïda',
          streetOrLandmark: 'Centre-ville',
        },
        categories: ['Tacos', 'Sandwich'],
      },
    ]);

    await MenuItem.insertMany([
      {
        restaurant: pizzeria._id,
        name: 'Pizza Margherita',
        description: 'Sauce tomate, mozzarella, olives',
        price: 650,
        category: 'Pizza',
        prepTimeMinutes: 15,
      },
      {
        restaurant: pizzeria._id,
        name: 'Pizza Poulet',
        description: 'Poulet grillé, fromage, champignons',
        price: 800,
        category: 'Pizza',
        prepTimeMinutes: 20,
      },
      {
        restaurant: pizzeria._id,
        name: 'Boisson Gazeuse 1L',
        description: 'Bouteille fraîche',
        price: 150,
        category: 'Boissons',
        prepTimeMinutes: 2,
      },
      {
        restaurant: tacos._id,
        name: 'Tacos Viande Hachée L',
        description: 'Frites, sauce fromagère, viande hachée',
        price: 600,
        category: 'Tacos',
        prepTimeMinutes: 15,
      },
      {
        restaurant: tacos._id,
        name: 'Tacos Poulet M',
        description: 'Poulet mariné, frites, sauce algérienne',
        price: 450,
        category: 'Tacos',
        prepTimeMinutes: 12,
      },
    ]);

    console.log('✅ Sample restaurants and menu items seeded.');
    await mongoose.connection.close();
    process.exit(0);
  } catch (err) {
    console.error('❌ Seed error:', err.message);
    process.exit(1);
  }
};

runSeed();