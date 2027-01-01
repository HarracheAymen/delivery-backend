const mongoose = require('mongoose');

const restaurantSchema = new mongoose.Schema(
  {
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    image: {
      type: String,
      default: '', // URL ou chemin vers photo principale (16:9 / 4:3)
    },
    image: {
      type: String,
      default: '', // URL ou chemin vers photo principale (16:9 / 4:3)
    },
    coverImage: {
      type: String,
      default: '',
    },
    deliveryFee: {
      type: Number,
      default: 200,
      min: 0,
    },
    orderMode: {
      type: String,
      enum: ['app_partner', 'courier_direct'],
      default: 'courier_direct',
    },
    commissionRate: {
      type: Number,
      default: 10, // Pourcentage (ex: 0, 5, 10)
      min: 0,
      max: 100,
    },
    isOpen: {
      type: Boolean,
      default: true,
    },
    isApproved: {
      type: Boolean,
      default: false, // Validation admin avant affichage public
    },
    prepTimeAverage: {
      type: Number,
      default: 20, // Temps moyen de préparation en minutes
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    addressDetails: {
      city: { type: String, required: true }, // ex: "Aïn Beïda"
      streetOrLandmark: { type: String, required: true }, // ex: "Près de la poste centrale"
    },
    categories: [
      {
        type: String, // ex: ['Fast Food', 'Pizza', 'Plats Traditionnels', 'Tacos']
      },
    ],
  },
  { timestamps: true }
);

// Index géospatial pour chercher les restaurants ou livreurs à proximité
restaurantSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('Restaurant', restaurantSchema);