const express = require('express');
const { protect } = require('../controllers/authController');

const bookingRouter = express.Router();

bookingRouter.get('/checkout-session/:tourID', protect);

module.exports = bookingRouter;
